import { randomBytes } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { integer, jsonb, pgTable, primaryKey, text, uuid } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { sha256Hex } from '../studio/etag.ts';
import { timingSafeStringEqual, type AuthStore } from '../auth/store.ts';
import { PAT_SCOPES, type AuthContext } from '../contracts/auth.ts';
import { CloudError } from '../contracts/errors.ts';
import type { Database, DbTransaction } from '../db/client.ts';
import { asUpdate } from '../db/helpers.ts';
import { authSessions } from '../db/schema/auth.ts';
import type { ProjectArchiveService, ArchiveImportedProjectEntry } from './project-archive-service.ts';
import type { WorkspaceService } from './workspace-service.ts';
import { MIGRATION_DEMO_MAX_BYTES, MIGRATION_PREFLIGHT_VERSION, preflightMigrationArchive, type MigrationPreflightReason } from './migration-demo-preflight.ts';

export { MIGRATION_DEMO_MAX_BYTES } from './migration-demo-preflight.ts';
const JOB_TTL_MS = 30 * 60 * 1000;
const TICKET_TTL_MS = 120_000;
const hex = z.string().regex(/^[a-f0-9]{64}$/);
export const migrationProjectId = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);
export const migrationJobId = z.string().uuid();
export const migrationVerifier = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const projectSpec = z.object({
  sourceProjectId: migrationProjectId,
  // Hash the exact consent fields, not a schema-transformed title. The archive
  // service normalizes the display title only after the manifest is verified.
  title: z.string().min(1).max(100).refine(title => title.trim().length > 0 && !/[\x00-\x1f]/.test(title)),
  archiveSha256: hex,
  bytes: z.number().int().min(1).max(MIGRATION_DEMO_MAX_BYTES),
}).strict();
export const migrationBegin = z.object({
  jobId: migrationJobId,
  sourceInstallation: migrationJobId,
  pairingChallenge: hex,
  manifestHash: hex,
  projects: z.array(projectSpec).max(20),
}).strict();
type Begin = z.infer<typeof migrationBegin>;
type ImportedCopy = ArchiveImportedProjectEntry & { preflightVersion?: number };
type Item = z.infer<typeof projectSpec> & {
  ticketHash?: string;
  ticketExpires?: number;
  imported?: ImportedCopy;
  rejection?: MigrationPreflightReason;
  owned?: boolean;
  revoked?: boolean;
};
type Job = Omit<Begin, 'projects'> & {
  projects: Item[];
  state: 'pairing' | 'confirmed' | 'ready' | 'canceled';
  expiresAt: number;
  userId?: string;
  workspaceId?: string;
  sessionId?: string;
};

// These tables exist only in explicitly enabled disposable demo databases. No
// production schema migration or startup DDL is introduced by this branch.
const jobs = pgTable('migration_demo_jobs', {
  id: uuid('id').primaryKey(),
  data: jsonb('data').$type<Job>().notNull(),
});
const ledger = pgTable('migration_demo_ledger', {
  workspaceId: uuid('workspace_id').notNull(),
  sourceInstallation: uuid('source_installation').notNull(),
  sourceProjectId: text('source_project_id').notNull(),
  manifestHash: text('manifest_hash').notNull(),
  ownerJob: uuid('owner_job').notNull(),
  result: jsonb('result').$type<ImportedCopy>(),
  revoked: integer('revoked').notNull().default(0),
  reused: integer('reused').notNull().default(0),
}, t => [primaryKey({ columns: [t.workspaceId, t.sourceInstallation, t.sourceProjectId, t.manifestHash] })]);

function fail(message: string, status = 409): never {
  throw new CloudError(status === 403 ? 'FORBIDDEN' : status === 404 ? 'NOT_FOUND' : status === 400 ? 'INVALID_ARGUMENT' : 'REQUEST_ID_CONFLICT',
    message, { status, applied: false });
}

function stayOnOld(reason: MigrationPreflightReason, status = 400): never {
  throw new CloudError(status === 409 ? 'REQUEST_ID_CONFLICT' : 'INVALID_ARGUMENT',
    'This project cannot be migrated. Continue using the old client.',
    { status, applied: false, details: { outcome: 'stay_on_old', reason } });
}

function verified(copy: ImportedCopy | undefined): copy is ImportedCopy {
  return copy?.preflightVersion === MIGRATION_PREFLIGHT_VERSION;
}

function view(job: Job) {
  return {
    jobId: job.jobId, state: job.state, manifestHash: job.manifestHash,
    workspaceId: job.workspaceId, userId: job.userId,
    projects: job.projects.map(p => ({
      sourceProjectId: p.sourceProjectId, title: p.title,
      state: p.revoked ? 'revoked' : p.rejection || (p.imported && !verified(p.imported)) ? 'stay_on_old' : p.imported ? 'imported' : 'pending',
      ...(p.rejection ? { reason: p.rejection } : p.imported && !verified(p.imported) ? { reason: 'PREFLIGHT_UNAVAILABLE' } : {}),
      projectId: p.imported?.projectId,
    })),
  };
}

export class MigrationDemoService {
  private readonly deps: {
    db: Database; authStore: AuthStore; archives: ProjectArchiveService; workspace: WorkspaceService;
  };
  constructor(deps: MigrationDemoService['deps']) { this.deps = deps; }
  // The disposable API is one process. Serialize its demo transactions so
  // requests waiting for a job lock cannot starve the nested archive receipt
  // transaction of a pool connection. Database locks still fence the ledger.
  private queue: Promise<void> = Promise.resolve();
  private preflightQueue: Promise<void> = Promise.resolve();

  async initialize() {
    await this.deps.db.execute(sql`CREATE TABLE IF NOT EXISTS migration_demo_jobs (
      id uuid PRIMARY KEY, data jsonb NOT NULL
    )`);
    await this.deps.db.execute(sql`CREATE TABLE IF NOT EXISTS migration_demo_ledger (
      workspace_id uuid NOT NULL, source_installation uuid NOT NULL,
      source_project_id text NOT NULL, manifest_hash text NOT NULL,
      owner_job uuid NOT NULL, result jsonb, revoked integer NOT NULL DEFAULT 0, reused integer NOT NULL DEFAULT 0,
      PRIMARY KEY (workspace_id, source_installation, source_project_id, manifest_hash)
    )`);
  }

  async begin(input: Begin) {
    if (sha256Hex(JSON.stringify(input.projects)) !== input.manifestHash ||
      new Set(input.projects.map(p => p.sourceProjectId)).size !== input.projects.length) fail('Manifest mismatch.', 400);
    const job: Job = { ...input, state: 'pairing', expiresAt: Date.now() + JOB_TTL_MS };
    await this.deps.db.insert(jobs).values({ id: input.jobId, data: job }).onConflictDoNothing();
    return this.withJob(input.jobId, async current => {
      if (current.pairingChallenge !== input.pairingChallenge || current.sourceInstallation !== input.sourceInstallation ||
        current.manifestHash !== input.manifestHash) fail('Job already exists.');
      if (current.state === 'ready') await this.assertReadyCopies(current, await this.boundAuth(current));
      return { jobId: current.jobId, state: current.state };
    });
  }

  private async withJob<T>(id: string, fn: (job: Job, tx: DbTransaction) => Promise<T>): Promise<T> {
    const run = this.queue.then(() => this.deps.db.transaction(async tx => {
      const [row] = await tx.select().from(jobs).where(eq(jobs.id, id)).for('update');
      if (!row) fail('Unknown migration job.', 404);
      const result = await fn(row.data, tx);
      await tx.update(jobs).set({ data: row.data }).where(eq(jobs.id, id));
      return result;
    }));
    this.queue = run.then(() => undefined, () => undefined);
    return run;
  }

  private proof(job: Job, verifier: string) {
    if (!timingSafeStringEqual(sha256Hex(verifier), job.pairingChallenge)) fail('Pairing proof rejected.', 403);
  }

  private active(job: Job) {
    if (job.expiresAt <= Date.now() || job.state !== 'confirmed') fail('Migration is not active.');
  }

  private owner(job: Job, auth: AuthContext) {
    if (job.userId !== auth.userId || job.workspaceId !== auth.workspaceId) fail('Wrong migration account.', 403);
  }

  private async boundAuth(job: Job): Promise<AuthContext> {
    const membership = job.workspaceId && job.userId
      ? await this.deps.authStore.findMembership(job.workspaceId, job.userId) : null;
    if (!membership || membership.role !== 'owner') fail('Migration account no longer eligible.', 403);
    if (!job.sessionId) fail('Next session missing.', 403);
    {
      const [session] = await this.deps.db.select().from(authSessions).where(eq(authSessions.id, job.sessionId));
      if (!session || session.revokedAt || session.expiresAt.getTime() <= Date.now() ||
        session.userId !== job.userId || session.workspaceId !== job.workspaceId) {
        fail('Next session changed or expired; migration paused.', 403);
      }
    }
    return { userId: job.userId!, workspaceId: job.workspaceId!, role: membership.role,
      authMode: 'dev', authMethod: 'session_cookie', sessionId: job.sessionId, scopes: PAT_SCOPES };
  }

  async confirm(id: string, auth: AuthContext) {
    return this.withJob(id, async job => {
      if (job.state !== 'pairing') {
        this.owner(job, auth);
        if (job.state === 'ready') await this.assertReadyCopies(job, auth);
        return view(job);
      }
      if (job.expiresAt <= Date.now() || auth.role !== 'owner' || auth.authMethod !== 'session_cookie' || !auth.sessionId) fail('Migration is not eligible.');
      job.userId = auth.userId;
      job.workspaceId = auth.workspaceId;
      job.sessionId = auth.sessionId;
      job.state = 'confirmed';
      return view(job);
    });
  }

  async result(id: string, auth: AuthContext) {
    return this.withJob(id, async job => {
      if (job.state !== 'pairing') this.owner(job, auth);
      if (job.state === 'ready') await this.assertReadyCopies(job, auth);
      return view(job);
    });
  }

  async status(id: string, verifier: string) {
    return this.withJob(id, async job => {
      this.proof(job, verifier);
      if (job.state === 'ready') await this.assertReadyCopies(job, await this.boundAuth(job));
      return view(job);
    });
  }

  private key(job: Job, item: Item) {
    return { workspaceId: job.workspaceId!, sourceInstallation: job.sourceInstallation,
      sourceProjectId: item.sourceProjectId, manifestHash: job.manifestHash };
  }

  private ledgerFilter(job: Job, item: Item) {
    const key = this.key(job, item);
    return and(eq(ledger.workspaceId, key.workspaceId), eq(ledger.sourceInstallation, key.sourceInstallation),
      eq(ledger.sourceProjectId, key.sourceProjectId), eq(ledger.manifestHash, key.manifestHash));
  }

  private async getLedger(job: Job, item: Item, tx: DbTransaction) {
    const [row] = await tx.select().from(ledger).where(this.ledgerFilter(job, item)).for('update');
    if (row?.revoked) fail('This migrated copy was revoked. Start with a changed manifest.');
    return row;
  }

  private async claim(job: Job, item: Item, tx: DbTransaction) {
    await tx.insert(ledger).values({ ...this.key(job, item), ownerJob: job.jobId }).onConflictDoNothing();
    return (await this.getLedger(job, item, tx))!;
  }

  private async recordReuse(job: Job, item: Item, tx: DbTransaction, row: typeof ledger.$inferSelect) {
    // A legacy receipt predates the compatibility gate. Neither a retry nor
    // a new job may turn that unchecked copy into a readiness receipt.
    if (!verified(row.result ?? undefined)) stayOnOld('PREFLIGHT_UNAVAILABLE', 409);
    if (row.ownerJob !== job.jobId) {
      await tx.update(ledger).set(asUpdate(ledger, { reused: 1 })).where(this.ledgerFilter(job, item));
    }
    item.imported = row.result!;
    item.owned = row.ownerJob === job.jobId;
  }

  async ticket(id: string, verifier: string, projectId: string) {
    return this.withJob(id, async (job, tx) => {
      this.proof(job, verifier); this.active(job); await this.boundAuth(job);
      const item = job.projects.find(p => p.sourceProjectId === projectId);
      if (!item) fail('Project is not in consent manifest.', 403);
      if (item.rejection) stayOnOld(item.rejection, 409);
      const row = await this.getLedger(job, item, tx);
      if (row?.result) {
        await this.recordReuse(job, item, tx, row);
        return { state: 'imported', projectId: row.result.projectId };
      }
      if (row && row.ownerJob !== id) fail('Another migration owns the pending import.');
      const ticket = randomBytes(32).toString('base64url');
      item.ticketHash = sha256Hex(ticket);
      item.ticketExpires = Math.min(Date.now() + TICKET_TTL_MS, job.expiresAt);
      return { ticket, expiresAt: new Date(item.ticketExpires).toISOString() };
    });
  }

  async upload(id: string, projectId: string, ticket: string, bytes: Buffer) {
    // Consume the credential in a committed transaction before parsing/importing.
    const spec = await this.withJob(id, async job => {
      this.active(job);
      const item = job.projects.find(p => p.sourceProjectId === projectId);
      if (!item || (!item.ticketHash || !timingSafeStringEqual(item.ticketHash, sha256Hex(ticket))) || (item.ticketExpires ?? 0) <= Date.now()) fail('Upload ticket expired or invalid.', 403);
      delete item.ticketHash; delete item.ticketExpires;
      return { title: item.title, archiveSha256: item.archiveSha256, bytes: item.bytes };
    });
    // Byte mismatch may be retried with the original frozen bytes. A
    // deterministic preflight rejection of those exact bytes is persisted
    // before returning the per-project stay-on-old outcome.
    if (bytes.length !== spec.bytes || sha256Hex(bytes) !== spec.archiveSha256) fail('Archive does not match consent manifest.', 400);
    const run = this.preflightQueue.then(async () => {
      // Recheck authorization before potentially expensive local decoding;
      // the import transaction independently checks it again after decoding.
      await this.withJob(id, async job => {
        this.active(job);
        await this.boundAuth(job);
        const item = job.projects.find(p => p.sourceProjectId === projectId)!;
        if (item.rejection) stayOnOld(item.rejection, 409);
      });
      return preflightMigrationArchive({ ...spec, archive: bytes });
    });
    this.preflightQueue = run.then(() => undefined, () => undefined);
    const preflight = await run;
    if (preflight.outcome === 'stay_on_old') {
      await this.withJob(id, async job => {
        this.active(job);
        await this.boundAuth(job);
        const item = job.projects.find(p => p.sourceProjectId === projectId)!;
        item.rejection = preflight.reason;
      });
      stayOnOld(preflight.reason);
    }
    // Persist the ledger owner *before* the independent archive/create
    // receipts commit. After a crash, a different job cannot take ownership
    // of a copy already created by this job but not yet attached to the ledger.
    await this.withJob(id, async (job, tx) => {
      this.active(job);
      await this.boundAuth(job);
      const item = job.projects.find(p => p.sourceProjectId === projectId)!;
      if (item.rejection) stayOnOld(item.rejection, 409);
      const row = await this.claim(job, item, tx);
      if (!row.result && row.ownerJob !== id) fail('Another migration owns the pending import.');
      if (row.result && !verified(row.result)) stayOnOld('PREFLIGHT_UNAVAILABLE', 409);
    });
    return this.withJob(id, async (job, tx) => {
      this.active(job);
      const auth = await this.boundAuth(job);
      const item = job.projects.find(p => p.sourceProjectId === projectId)!;
      if (item.rejection) stayOnOld(item.rejection, 409);
      const row = (await this.getLedger(job, item, tx))!;
      if (!row.result && row.ownerJob !== id) fail('Another migration owns the pending import.');
      if (!row.result) {
        const key = this.key(job, item);
        const requestId = 'migration-' + sha256Hex(JSON.stringify(key));
        const imported = await this.deps.archives.importProjects(auth, {
          requestId, zipBytes: bytes, migrationTitle: item.title,
        });
        const result: ImportedCopy = { ...imported.imported[0], preflightVersion: MIGRATION_PREFLIGHT_VERSION };
        await tx.update(ledger).set(asUpdate(ledger, { result })).where(and(
          eq(ledger.workspaceId, key.workspaceId), eq(ledger.sourceInstallation, key.sourceInstallation),
          eq(ledger.sourceProjectId, key.sourceProjectId), eq(ledger.manifestHash, key.manifestHash),
        ));
        row.result = result;
      }
      await this.recordReuse(job, item, tx, row);
      return { state: 'imported', projectId: row.result.projectId };
    });
  }

  async finalize(id: string, verifier: string) {
    return this.withJob(id, async job => {
      this.proof(job, verifier);
      if (job.state !== 'ready') this.active(job);
      const auth = await this.boundAuth(job);
      await this.assertReadyCopies(job, auth);
      job.state = 'ready';
      return view(job);
    });
  }

  private async assertReadyCopies(job: Job, auth: AuthContext) {
    const rejected = job.projects.find(p => p.rejection);
    if (rejected?.rejection) stayOnOld(rejected.rejection, 409);
    if (job.projects.some(p => !p.imported || p.revoked)) fail('Selected projects are not ready.');
    for (const item of job.projects) {
      if (!verified(item.imported)) stayOnOld('PREFLIGHT_UNAVAILABLE', 409);
      const current = await this.deps.workspace.getProject(auth, item.imported.projectId, { allowTrashed: false });
      if (current.revision !== item.imported.revision) stayOnOld('PREFLIGHT_UNAVAILABLE', 409);
    }
  }

  async cancel(id: string, verifier: string) {
    return this.withJob(id, async job => {
      this.proof(job, verifier);
      job.state = 'canceled';
      for (const item of job.projects) { delete item.ticketHash; delete item.ticketExpires; }
      return view(job);
    });
  }

  async revoke(id: string, auth: AuthContext) {
    const candidates = await this.withJob(id, async job => {
      this.owner(job, auth);
      if (job.state !== 'canceled' || auth.role !== 'owner') fail('Cancel before revoking migrated copies.');
      return job.projects.filter(p => p.imported && p.owned && !p.revoked).map(p => p.sourceProjectId);
    });
    // Commit each ledger result separately. A later failed item must not
    // roll back the ledger marker for an earlier committed trash operation.
    for (const sourceProjectId of candidates) {
      await this.withJob(id, async (job, tx) => {
        this.owner(job, auth);
        if (job.state !== 'canceled') fail('Migration must be canceled.');
        const item = job.projects.find(p => p.sourceProjectId === sourceProjectId)!;
        if (!item.imported || !item.owned || item.revoked) return;
        const row = await this.claim(job, item, tx);
        if (row.ownerJob !== job.jobId || row.reused) return;
        try {
          await this.deps.workspace.trashProject(auth, item.imported.projectId, {
            allowLastActive: true, migrationBaseline: item.imported,
            requestId: 'migration-revoke-' + item.imported.projectId,
          });
        } catch (err) {
          if (!(err instanceof CloudError)) throw err;
          if (err.status === 409) return; // Changed or shared; preserve it.
          if (err.status !== 404) throw err; // Already permanently absent is also safe.
        }
        await tx.update(ledger).set(asUpdate(ledger, { revoked: 1 })).where(this.ledgerFilter(job, item));
        item.revoked = true;
      });
    }
    return this.result(id, auth);
  }
}
