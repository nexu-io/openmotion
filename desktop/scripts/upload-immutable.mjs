// A release retry may reuse existing bytes, but must never replace them.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

async function sha256(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

function objectClient(key) {
  const { RELEASE_BUCKET: bucket, RELEASE_S3_ENDPOINT: endpoint } = process.env;
  if (!bucket || !key?.startsWith('open-motion/desktop/')) throw new Error('Missing release destination or file');
  const options = ['--region', 'auto'];
  if (endpoint) options.push('--endpoint-url', endpoint);
  return (op, ...args) => execFileSync('aws', [
    ...options, 's3api', op, '--bucket', bucket, '--key', key, ...args,
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
}

function exists(key) {
  try {
    objectClient(key)('head-object');
    return true;
  } catch (error) {
    // Never treat permissions, throttling or transport errors as absence.
    if (/\((404|NoSuchKey|NotFound)\)/.test(String(error.stderr))) return false;
    throw error;
  }
}

export function rejectWithdrawn(base, version) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('Expected a pilot release version');
  if (exists(base + 'withdrawn/' + version)) throw new Error('Withdrawn pilot version ' + version);
}

export async function uploadImmutable(key, file, cache = 'no-store') {
  if (!file) throw new Error('Missing release file');
  const aws = objectClient(key);
  const pilot = key.match(/^(open-motion\/desktop\/pilot-[a-f0-9]{32}\/)(.*)$/);
  if (pilot && !/^(withdrawn|paused)\//.test(pilot[2])) {
    const version = pilot[2].match(/^(?:versions\/|OpenDesign-(?:Setup-)?)(\d+\.\d+\.\d+)(?:-|$)/)?.[1];
    rejectWithdrawn(pilot[1], version);
  }
  if (!exists(key)) {
    // If another writer wins the race, fail safely and recheck on retry.
    aws('put-object', '--body', file, '--if-none-match', '*', '--cache-control', cache);
    return;
  }
  const dir = mkdtempSync(join(tmpdir(), 'desktop-existing-'));
  try {
    const existing = join(dir, 'existing');
    aws('get-object', existing);
    if (await sha256(existing) !== await sha256(file)) throw new Error('Refusing different bytes at ' + key);
    console.log('Reusing verified object', key);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await uploadImmutable(...process.argv.slice(2));
}
