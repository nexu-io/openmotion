import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { Redis } from 'ioredis';
import { applyIdentityAdoption, prepareIdentityAdoption, type IdentityAdoptionRecord } from '../src/auth/dev-identity-adoption.ts';

const { values } = parseArgs({ options: {
  record: { type: 'string' }, identity: { type: 'string' }, 'user-id': { type: 'string' },
  'workspace-id': { type: 'string' }, apply: { type: 'boolean', default: false }, rollback: { type: 'boolean', default: false },
} });
if (!values.record || !path.isAbsolute(values.record)) throw new Error('--record must be an absolute private file path');
if (!process.env.DATABASE_URL || !process.env.REDIS_URL) throw new Error('DATABASE_URL and REDIS_URL are required');
const root = fileURLToPath(new URL('../', import.meta.url));
await mkdir(path.dirname(values.record), { recursive: true, mode: 0o700 });
const recordParent = await realpath(path.dirname(values.record));
if (!path.relative(root, recordParent).startsWith('..')) throw new Error('Keep the recovery record outside the checkout');
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
const client = await pool.connect();
const cache = new Redis(process.env.REDIS_URL, { maxRetriesPerRequest: 1 });
try {
  let record: IdentityAdoptionRecord;
  try {
    record = JSON.parse(await readFile(values.record, 'utf8')) as IdentityAdoptionRecord;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    if (values.rollback || !values.identity || !values['user-id'] || !values['workspace-id']) {
      throw new Error('A new dry run requires --identity, --user-id and --workspace-id');
    }
    const identity = JSON.parse(await readFile(values.identity, 'utf8')) as Pick<IdentityAdoptionRecord, 'issuer' | 'target'>;
    record = await prepareIdentityAdoption(client, { ...identity, userId: values['user-id'], workspaceId: values['workspace-id'] });
    await writeFile(values.record, JSON.stringify(record, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  }
  console.log(JSON.stringify({ mode: values.rollback ? 'rollback' : 'adopt', apply: values.apply,
    userId: record.userId, workspaceId: record.workspaceId, credentialsToRevoke: record.credentials,
    inventoryDigest: record.inventoryDigest, counts: Object.fromEntries(Object.entries(record.inventory).map(([key, value]) => [key, value.count])) }));
  if (values.apply) {
    const result = await applyIdentityAdoption(client, record, { rollback: values.rollback, cache });
    await writeFile(values.record + '.result.json', JSON.stringify({ ...result, rollback: values.rollback, checkedAt: new Date().toISOString() }, null, 2) + '\n', { mode: 0o600 });
    console.log(JSON.stringify(result));
  }
} finally {
  cache.disconnect();
  client.release();
  await pool.end();
}
