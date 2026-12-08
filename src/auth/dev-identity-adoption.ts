import { createHash } from 'node:crypto';
import type pg from 'pg';
import { isUuid } from '../../shared/project-validation.ts';

type Client = Pick<pg.PoolClient, 'query'>;
type Row = Record<string, unknown>;
const CONTENT_TABLES = [
  'workspace_members', 'sessions', 'session_messages', 'projects', 'work_rounds',
  'project_files', 'project_versions', 'project_version_files', 'project_history_entries',
  'project_text_revisions', 'assets', 'asset_versions', 'workspace_blobs', 'upload_tickets',
];

function digest(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

export interface IdentityAdoptionRecord {
  version: 1;
  userId: string;
  workspaceId: string;
  issuer: string;
  target: { oidcSub: string; email: string | null; displayName: string; avatarUrl: string | null };
  previous: Row;
  memberships: Row[];
  inventory: Record<string, { count: number; rowDigests: string[] }>;
  inventoryDigest: string;
  credentials: Record<string, number>;
}

/** Private recovery evidence contains hashes, never project source or credential values. */
export async function captureWorkspaceInventory(client: Client, workspaceId: string): Promise<IdentityAdoptionRecord['inventory']> {
  const existing = await client.query<{ tablename: string }>(
    'SELECT tablename FROM pg_tables WHERE schemaname = current_schema() AND tablename = ANY($1)', [CONTENT_TABLES],
  );
  const inventory: IdentityAdoptionRecord['inventory'] = {};
  for (const table of existing.rows.map(row => row.tablename).sort()) {
    const result = await client.query<{ row: Row }>(
      `SELECT to_jsonb(t) - '{opened_at,updated_at,last_seen_at}'::text[] AS row FROM "${table}" t WHERE workspace_id = $1`,
      [workspaceId],
    );
    const rowDigests = result.rows.map(row => digest(row.row)).sort();
    inventory[table] = { count: rowDigests.length, rowDigests };
  }
  return inventory;
}

async function memberships(client: Client, userId: string, workspaceId: string): Promise<Row[]> {
  return (await client.query<Row>(
    'SELECT workspace_id, user_id, role FROM workspace_members WHERE user_id = $1 OR workspace_id = $2 ORDER BY workspace_id, user_id',
    [userId, workspaceId],
  )).rows;
}

async function assertOwnership(client: Client, userId: string, workspaceId: string): Promise<void> {
  const result = await client.query(
    `SELECT 1 FROM workspaces w JOIN workspace_members m ON m.workspace_id = w.id
     WHERE w.id = $1 AND w.owner_user_id = $2 AND m.user_id = $2 AND m.role = 'owner'`,
    [workspaceId, userId],
  );
  if (result.rowCount !== 1) throw new Error('Identity adoption requires the expected owner and workspace membership');
}

export async function prepareIdentityAdoption(
  client: Client,
  input: Pick<IdentityAdoptionRecord, 'userId' | 'workspaceId' | 'issuer' | 'target'>,
): Promise<IdentityAdoptionRecord> {
  if (!isUuid(input.userId) || !isUuid(input.workspaceId) || !input.target.oidcSub ||
    input.target.oidcSub === 'dev:local' || !input.target.displayName || !['http:', 'https:'].includes(new URL(input.issuer).protocol)) {
    throw new Error('Invalid identity adoption input');
  }
  await assertOwnership(client, input.userId, input.workspaceId);
  const previous = (await client.query<Row>('SELECT * FROM users WHERE id = $1', [input.userId])).rows[0];
  if (!previous || previous.oidc_sub !== 'dev:local') throw new Error('Expected an unadopted dev:local identity');
  const collision = await client.query('SELECT id FROM users WHERE oidc_sub = $1 AND id <> $2', [input.target.oidcSub, input.userId]);
  if (collision.rowCount) throw new Error('The target subject is already bound to another user');
  const inventory = await captureWorkspaceInventory(client, input.workspaceId);
  const credentials: Record<string, number> = {};
  for (const table of ['auth_sessions', 'personal_access_tokens', 'oauth_tokens', 'oauth_authorization_codes']) {
    const predicate = table === 'oauth_authorization_codes' ? 'consumed_at IS NULL' :
      table === 'oauth_tokens' ? '(revoked_at IS NULL OR refresh_token_hash IS NOT NULL)' : 'revoked_at IS NULL';
    credentials[table] = Number((await client.query<{ count: string }>(
      `SELECT count(*) FROM ${table} WHERE user_id=$1 AND ${predicate}`, [input.userId],
    )).rows[0].count);
  }
  return {
    version: 1, ...input, previous,
    memberships: await memberships(client, input.userId, input.workspaceId),
    inventory, inventoryDigest: digest(inventory), credentials,
  };
}

export interface AdoptionCache {
  scan(cursor: string, match: 'MATCH', pattern: string, count: 'COUNT', amount: string): Promise<[string, string[]]>;
  get(key: string): Promise<string | null>;
  del(...keys: string[]): Promise<number>;
}

/** Remove only the selected user's cached sessions, grants and temporary credentials. */
async function invalidateIdentityCache(cache: AdoptionCache, userId: string, subjects: string[], hashes: string[]): Promise<void> {
  const direct = hashes.flatMap(hash => [
    `om:auth:session:${hash}`, `oidc:id_token:${hash}`, `oidc:end_session_on_logout:${hash}`,
    `om:amr:session-proof:${hash}`, `om:onetap:session-binding:${hash}`,
  ]);
  for (let i = 0; i < direct.length; i += 100) await cache.del(...direct.slice(i, i + 100));
  for (const pattern of ['om:oauth:consent:*', 'om:pat:ephemeral:*', 'om:amr:id:*']) {
    let cursor = '0';
    do {
      const page = await cache.scan(cursor, 'MATCH', pattern, 'COUNT', '100');
      cursor = page[0];
      for (const key of page[1]) {
        const raw = await cache.get(key);
        if (!raw) continue;
        try {
          const value = JSON.parse(raw) as { userId?: string; authUserId?: string };
          if (value.userId === userId || (value.authUserId && subjects.includes(value.authUserId))) await cache.del(key);
        } catch { /* Ignore unrelated or already expired cache values. */ }
      }
    } while (cursor !== '0');
  }
}

/** Call with local writes paused. Cache failure aborts the database transaction. */
export async function applyIdentityAdoption(
  client: Client,
  record: IdentityAdoptionRecord,
  options: { rollback?: boolean; cache: AdoptionCache; beforeCommit?: () => Promise<void> },
): Promise<{ changed: boolean; revoked: Record<string, number> }> {
  if (record.version !== 1 || digest(record.inventory) !== record.inventoryDigest || record.previous.oidc_sub !== 'dev:local') {
    throw new Error('Invalid identity recovery record');
  }
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
  try {
    const current = (await client.query<Row>('SELECT * FROM users WHERE id = $1 FOR UPDATE', [record.userId])).rows[0];
    await client.query('SELECT id FROM workspaces WHERE id = $1 FOR UPDATE', [record.workspaceId]);
    await client.query('SELECT workspace_id FROM workspace_members WHERE user_id = $1 OR workspace_id = $2 FOR UPDATE', [record.userId, record.workspaceId]);
    await assertOwnership(client, record.userId, record.workspaceId);
    const desiredSubject = options.rollback ? 'dev:local' : record.target.oidcSub;
    const expectedSubject = options.rollback ? record.target.oidcSub : 'dev:local';
    if (current?.oidc_sub === desiredSubject) {
      await client.query('COMMIT');
      return { changed: false, revoked: {} };
    }
    if (!current || current.oidc_sub !== expectedSubject) throw new Error('Identity binding changed; recovery precondition failed');
    if (digest(await memberships(client, record.userId, record.workspaceId)) !== digest(record.memberships)) {
      throw new Error('Workspace memberships changed; review a new migration inventory');
    }
    const before = await captureWorkspaceInventory(client, record.workspaceId);
    if (!options.rollback && digest(before) !== record.inventoryDigest) throw new Error('Workspace content changed since the dry run');
    if (!options.rollback && ['email', 'display_name', 'avatar_url', 'plan_tier', 'app_user_id'].some(key => current[key] !== record.previous[key])) {
      throw new Error('Development profile changed since the dry run');
    }
    const target = options.rollback ? {
      oidcSub: record.previous.oidc_sub, email: record.previous.email,
      displayName: record.previous.display_name, avatarUrl: record.previous.avatar_url,
    } : record.target;
    const collision = await client.query('SELECT id FROM users WHERE oidc_sub = $1 AND id <> $2', [desiredSubject, record.userId]);
    if (collision.rowCount) throw new Error('The target subject is already bound to another user');
    await client.query(
      'UPDATE users SET oidc_sub=$2, email=$3, display_name=$4, avatar_url=$5, plan_tier=$6, updated_at=now() WHERE id=$1',
      [record.userId, target.oidcSub, target.email, target.displayName, target.avatarUrl, options.rollback ? record.previous.plan_tier : null],
    );
    const sessionHashes = (await client.query<{ token_hash: string }>('SELECT token_hash FROM auth_sessions WHERE user_id=$1', [record.userId])).rows.map(row => row.token_hash);
    const revoked: Record<string, number> = {};
    for (const table of ['auth_sessions', 'personal_access_tokens', 'oauth_tokens']) {
      const oauth = table === 'oauth_tokens';
      const result = await client.query(
        `UPDATE ${table} SET revoked_at=COALESCE(revoked_at,now())${oauth ? ', refresh_token_hash=NULL' : ''} WHERE user_id=$1 AND (revoked_at IS NULL${oauth ? ' OR refresh_token_hash IS NOT NULL' : ''})`, [record.userId],
      );
      revoked[table] = result.rowCount ?? 0;
    }
    revoked.oauth_authorization_codes = (await client.query(
      'UPDATE oauth_authorization_codes SET consumed_at=now() WHERE user_id=$1 AND consumed_at IS NULL', [record.userId],
    )).rowCount ?? 0;
    await invalidateIdentityCache(options.cache, record.userId, [expectedSubject, desiredSubject], sessionHashes);
    await options.beforeCommit?.();
    if (digest(await captureWorkspaceInventory(client, record.workspaceId)) !== digest(before)) throw new Error('Identity operation changed workspace content');
    await client.query('COMMIT');
    return { changed: true, revoked };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}
