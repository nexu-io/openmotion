import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { it } from 'node:test';
import pg from 'pg';
import { createDb } from '../../src/db/client.ts';
import { createPgAuthStore } from '../../src/auth/store.ts';
import { applyIdentityAdoption, captureWorkspaceInventory, prepareIdentityAdoption, type AdoptionCache } from '../../src/auth/dev-identity-adoption.ts';

const connectionString = process.env.OPENMOTION_TEST_DATABASE_URL;

it('adopts and recovers a real PostgreSQL identity without changing content or reviving credentials', { skip: !connectionString }, async () => {
  const pool = new pg.Pool({ connectionString });
  const client = await pool.connect();
  const schema = `oidc_adoption_${randomUUID().replaceAll('-', '')}`;
  const uid = randomUUID(), wid = randomUUID(), subject = randomUUID();
  const cacheValues = new Map<string, string>();
  const cache: AdoptionCache = {
    async scan(_cursor, _match, pattern) { return ['0', [...cacheValues.keys()].filter(key => key.startsWith(pattern.slice(0, -1)))]; },
    async get(key) { return cacheValues.get(key) ?? null; },
    async del(...keys) { let n = 0; for (const key of keys) n += Number(cacheValues.delete(key)); return n; },
  };
  try {
    await client.query(`CREATE SCHEMA ${schema}`);
    for (const table of ['users', 'workspaces', 'workspace_members', 'auth_sessions', 'personal_access_tokens', 'oauth_tokens', 'oauth_authorization_codes']) {
      await client.query(`CREATE TABLE ${schema}.${table} (LIKE public.${table} INCLUDING ALL)`);
    }
    await client.query(`SET search_path TO ${schema}, public`);
    await client.query('CREATE TABLE projects (id uuid PRIMARY KEY, workspace_id uuid NOT NULL, title text, revision integer)');
    await client.query("INSERT INTO users(id,oidc_sub,email,display_name,plan_tier) VALUES($1,'dev:local','dev@localhost','Local Developer','dev')", [uid]);
    await client.query("INSERT INTO workspaces(id,slug,name,owner_user_id) VALUES($1,$2,'Original workspace',$3)", [wid, randomUUID(), uid]);
    await client.query("INSERT INTO workspace_members(workspace_id,user_id,role) VALUES($1,$2,'owner')", [wid, uid]);
    await client.query('INSERT INTO projects VALUES($1,$2,$3,1)', [randomUUID(), wid, 'Original project']);
    const hash = 'a'.repeat(64);
    await client.query("INSERT INTO auth_sessions(user_id,workspace_id,token_hash,csrf_token_hash,expires_at) VALUES($1,$2,$3,$4,now()+interval '1 day')", [uid, wid, hash, 'b'.repeat(64)]);
    await client.query("INSERT INTO personal_access_tokens(user_id,workspace_id,name,token_prefix,token_hash) VALUES($1,$2,'old','prefix',$3)", [uid, wid, 'c'.repeat(64)]);
    await client.query("INSERT INTO oauth_tokens(client_id,user_id,workspace_id,access_token_hash,refresh_token_hash,scope,access_expires_at) VALUES('fixture',$1,$2,$3,$4,'projects:read',now()+interval '1 day')", [uid, wid, 'd'.repeat(64), 'e'.repeat(64)]);
    await client.query("INSERT INTO oauth_authorization_codes(code_hash,client_id,user_id,workspace_id,redirect_uri,scope,code_challenge,expires_at) VALUES($1,'fixture',$2,$3,'http://127.0.0.1:45000/callback','projects:read','challenge',now()+interval '1 day')", ['f'.repeat(64), uid, wid]);
    cacheValues.set(`om:auth:session:${hash}`, '{}');
    cacheValues.set(`oidc:id_token:${hash}`, 'private-fixture');
    cacheValues.set('om:oauth:consent:selected', JSON.stringify({ userId: uid }));
    cacheValues.set('om:oauth:consent:other', JSON.stringify({ userId: randomUUID() }));
    const record = await prepareIdentityAdoption(client, { userId: uid, workspaceId: wid, issuer: 'https://idp.example.test',
      target: { oidcSub: subject, email: 'operator@example.test', displayName: 'Operator', avatarUrl: null } });
    assert.equal((await client.query('SELECT oidc_sub FROM users WHERE id=$1', [uid])).rows[0].oidc_sub, 'dev:local');
    const before = await captureWorkspaceInventory(client, wid);
    await assert.rejects(applyIdentityAdoption(client, record, { cache, beforeCommit: async () => { throw new Error('injected failure'); } }), /injected failure/);
    assert.equal((await client.query('SELECT oidc_sub FROM users WHERE id=$1', [uid])).rows[0].oidc_sub, 'dev:local');
    assert.equal((await client.query('SELECT revoked_at FROM auth_sessions')).rows[0].revoked_at, null);
    await client.query('UPDATE projects SET revision=2');
    await assert.rejects(applyIdentityAdoption(client, record, { cache }), /content changed/);
    await client.query('UPDATE projects SET revision=1');
    const other = randomUUID();
    await client.query("INSERT INTO users(id,oidc_sub,display_name) VALUES($1,$2,'Other')", [other, subject]);
    await assert.rejects(applyIdentityAdoption(client, record, { cache }), /already bound/);
    await client.query('DELETE FROM users WHERE id=$1', [other]);
    await client.query("UPDATE workspace_members SET role='editor'");
    await assert.rejects(applyIdentityAdoption(client, record, { cache }), /owner and workspace membership/);
    await client.query("UPDATE workspace_members SET role='owner'");
    const applied = await applyIdentityAdoption(client, record, { cache });
    assert.equal(applied.changed, true);
    assert.deepEqual(applied.revoked, { auth_sessions: 1, personal_access_tokens: 1, oauth_tokens: 1, oauth_authorization_codes: 1 });
    assert.deepEqual(await captureWorkspaceInventory(client, wid), before);
    assert.equal((await client.query('SELECT plan_tier FROM users WHERE id=$1', [uid])).rows[0].plan_tier, null);
    assert.equal((await client.query('SELECT refresh_token_hash FROM oauth_tokens')).rows[0].refresh_token_hash, null);
    assert.ok((await client.query('SELECT consumed_at FROM oauth_authorization_codes')).rows[0].consumed_at);
    assert.equal(cacheValues.has('om:oauth:consent:selected'), false);
    assert.equal(cacheValues.has('om:oauth:consent:other'), true);
    assert.equal(cacheValues.has(`om:auth:session:${hash}`), false);
    assert.equal((await applyIdentityAdoption(client, record, { cache })).changed, false);
    const authStore = createPgAuthStore(createDb(client as unknown as pg.Pool));
    await assert.rejects(authStore.ensureDevTenant({ userId: uid, workspaceId: wid }), { code: 'FORBIDDEN' });
    assert.equal((await client.query('SELECT display_name FROM users WHERE id=$1', [uid])).rows[0].display_name, 'Operator');
    await client.query('INSERT INTO projects VALUES($1,$2,$3,1)', [randomUUID(), wid, 'New post-cutover content']);
    const withNewContent = await captureWorkspaceInventory(client, wid);
    await client.query('UPDATE users SET oidc_sub=$2 WHERE id=$1', [uid, randomUUID()]);
    await assert.rejects(applyIdentityAdoption(client, record, { cache, rollback: true }), /precondition failed/);
    await client.query('UPDATE users SET oidc_sub=$2 WHERE id=$1', [uid, subject]);
    await applyIdentityAdoption(client, record, { cache, rollback: true });
    assert.deepEqual(await captureWorkspaceInventory(client, wid), withNewContent);
    assert.equal((await client.query('SELECT oidc_sub FROM users WHERE id=$1', [uid])).rows[0].oidc_sub, 'dev:local');
    assert.ok((await client.query('SELECT revoked_at FROM auth_sessions')).rows[0].revoked_at);
  } finally {
    await client.query('ROLLBACK');
    await client.query('SET search_path TO public');
    await client.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    client.release();
    await pool.end();
  }
});
