// Operator tool. Write access is restricted to the pilot prefix by construction.
// Use a separately approved, prefix-scoped role and a clean temporary directory.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { rejectWithdrawn, uploadImmutable } from './upload-immutable.mjs';
import { dump, load } from 'js-yaml';

const feeds = ['.yml', '-mac.yml'];
const prefix = 'open-motion/desktop/';
const pilotPath = readFileSync(new URL('../pilot-path.txt', import.meta.url), 'utf8').trim();
if (!/^pilot-[a-f0-9]{32}$/.test(pilotPath)) throw new Error('Invalid pilot directory');
const versionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

export function payloads(version) {
  if (!versionPattern.test(version)) throw new Error('Expected a release version');
  return [
    ...['arm64', 'x64'].flatMap(arch => ['zip', 'dmg'].map(ext => `OpenDesign-${version}-mac-${arch}.${ext}`)),
    `OpenDesign-Setup-${version}-win-x64.exe`,
  ];
}

export function validateFeed(text, suffix, version) {
  const manifest = load(text);
  const expected = payloads(version).filter(name => name.endsWith('.exe') === (suffix === '.yml'));
  if (manifest.version !== version || !feeds.includes(suffix) || !Array.isArray(manifest.files)) {
    throw new Error('Unexpected stable manifest');
  }
  const remaining = new Set(expected);
  for (const file of manifest.files) {
    if (!remaining.delete(file.url) || !file.sha512 || !(file.size > 0)) throw new Error('Unexpected payload');
  }
  if (remaining.size || !expected.includes(manifest.path)) throw new Error('Incomplete manifest');
  if (manifest.sha512 && manifest.sha512 !== manifest.files.find(file => file.url === manifest.path).sha512) {
    throw new Error('Inconsistent manifest digest');
  }
  return manifest.files;
}

// Stable can advertise another Windows distribution. Keep the pilot
// installer as the sole download and align the legacy top-level fields.
function setupOnly(text, version) {
  const feed = load(text);
  const setup = payloads(version).find(name => name.endsWith('.exe'));
  const secondary = 'OpenDesign-Portable-' + version + '-win-x64.exe';
  const files = feed.files.filter(file => file.url !== secondary);
  if (files.length !== 1 || files[0].url !== setup || ![setup, secondary].includes(feed.path)) {
    throw new Error('Unexpected Windows stable feed');
  }
  return dump({ ...feed, files, path: setup, sha512: files[0].sha512 });
}

function newer(a, b) {
  payloads(a);
  payloads(b);
  const parts = b.split('.');
  for (const [index, part] of a.split('.').entries()) {
    const diff = BigInt(part) - BigInt(parts[index]);
    if (diff) return diff > 0n;
  }
  return false;
}

function storage() {
  const { RELEASE_BUCKET: bucket, RELEASE_S3_ENDPOINT: endpoint } = process.env;
  if (!/^[a-z0-9][a-z0-9.-]+$/.test(bucket ?? '') || !endpoint?.startsWith('https://')) {
    throw new Error('Set RELEASE_BUCKET and RELEASE_S3_ENDPOINT');
  }
  const base = prefix + pilotPath + '/';
  const root = 's3://' + bucket + '/';
  const aws = (...args) => execFileSync('aws', ['--region', 'auto', '--endpoint-url', endpoint, ...args], { encoding: 'utf8' });
  const keys = JSON.parse(aws('s3api', 'list-objects-v2', '--bucket', bucket, '--prefix', base, '--output', 'json'))
    .Contents?.map(item => item.Key.slice(base.length)) ?? [];
  const history = keys.filter(key => key.startsWith('versions/')).map(key => key.slice('versions/'.length));
  for (const version of history) payloads(version);
  return {
    keys, history,
    check: version => rejectWithdrawn(base, version),
    fetchPilot: (name, path) => aws('s3', 'cp', root + base + name, path, '--only-show-errors'),
    read: name => aws('s3', 'cp', root + base + name, '-'),
    remove: name => aws('s3', 'rm', root + base + name),
    download: (name, path) => aws('s3', 'cp', root + prefix + 'stable/' + name, path),
    upload: (name, path) => aws('s3', 'cp', path, root + base + name, '--cache-control', 'no-cache, max-age=0', '--content-type', 'text/yaml'),
    create: (name, path) => uploadImmutable(base + name, path),
  };
}

function checkVersion(store, version) {
  payloads(version);
  store.check(version);
  if (store.history.some(previous => newer(previous, version)) || store.keys.some(key => key.startsWith('paused/' + version + '/'))) {
    throw new Error('Use a higher unused pilot version');
  }
}

function reserve(store, version) {
  checkVersion(store, version);
  // Retain this marker even if a later upload fails or the version is withdrawn.
  return store.create('versions/' + version, fileURLToPath(new URL('../pilot-path.txt', import.meta.url)));
}

function snapshot(store, expected) {
  if (expected === 'none') {
    if (feeds.some(suffix => store.keys.includes('pilot' + suffix)) || store.keys.some(key => key.startsWith('paused/'))) {
      throw new Error('Expected a first upload with no active or archived feed');
    }
    const dir = mkdtempSync(join(process.cwd(), 'pilot-snapshot-none-'));
    writeFileSync(join(dir, 'absent.json'), JSON.stringify({ active: [], history: store.history }), { mode: 0o600 });
    console.log('Saved manifests to', dir);
    return { paused: true, current: null, dir, manifests: new Map() };
  }
  const paused = expected.startsWith('paused:');
  const current = expected.replace(/^paused:/, '');
  payloads(current);
  const manifests = new Map();
  for (const suffix of feeds) {
    const name = 'pilot' + suffix;
    if (store.keys.includes(name) === paused) throw new Error('Unexpected pilot feed state');
    const text = store.read((paused ? 'paused/' + current + '/' : '') + name);
    validateFeed(text, suffix, current);
    manifests.set(name, text);
  }
  const dir = mkdtempSync(join(process.cwd(), 'pilot-snapshot-' + current + '-'));
  for (const [name, text] of manifests) writeFileSync(join(dir, name), text, { mode: 0o600 });
  console.log('Saved manifests to', dir);
  return { paused, current, dir, manifests };
}

async function verifyFile(path, file) {
  const hash = createHash('sha512');
  let size = 0;
  for await (const chunk of createReadStream(path)) {
    hash.update(chunk);
    size += chunk.length;
  }
  if (size !== file.size || hash.digest('base64') !== file.sha512) throw new Error('Invalid payload: ' + file.url);
}

// Verify both sets of remote bytes before writing either feed. This also
// runs on a retry of the final job, independent of the original builders.
async function activate(store, version, paths) {
  checkVersion(store, version);
  if (!store.history.includes(version)) throw new Error('Missing pilot reservation');
  const dir = mkdtempSync(join(tmpdir(), 'desktop-activate-'));
  try {
    const manifests = feeds.map((suffix, index) => {
      const text = readFileSync(paths[index], 'utf8');
      const path = join(dir, 'pilot' + suffix);
      writeFileSync(path, text);
      return { name: 'pilot' + suffix, path, files: validateFeed(text, suffix, version) };
    });
    for (const { files } of manifests) {
      for (const file of files) {
        const path = join(dir, file.url);
        store.fetchPilot(file.url, path);
        await verifyFile(path, file);
      }
    }
    for (const { name, path } of manifests) {
      store.check(version);
      store.upload(name, path);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function main(args) {
  if (args[0] === 'activate' && args.length === 5 && args[4] === '--apply') {
    return activate(storage(), args[1], args.slice(2, 4));
  }
  if (args[0] === 'check' && args.length === 2) return checkVersion(storage(), args[1]);
  const [operation, expected, target] = args;
  if (args.at(-1) !== '--apply' || !['pause', 'withdraw', 'promote', 'reserve'].includes(operation)
      || args.length !== (['pause', 'reserve'].includes(operation) ? 3 : 4)) {
    throw new Error('Usage: pause CURRENT | withdraw CURRENT TARGET | promote CURRENT NEW | reserve NEW, followed by --apply');
  }
  const store = storage();
  if (operation === 'reserve') return reserve(store, expected);
  if (expected === 'none' && (operation !== 'withdraw' || !store.history.includes(target))) {
    throw new Error('Only a reserved failed first upload may be withdrawn without feeds');
  }
  const { paused, current, dir: snapshotDir, manifests } = snapshot(store, expected);
  if (operation === 'pause') {
    if (paused) throw new Error('Already paused');
    for (const name of manifests.keys()) await store.create('paused/' + current + '/' + name, join(snapshotDir, name));
    for (const name of manifests.keys()) store.remove(name);
    return;
  }
  const names = payloads(target);
  if (operation === 'withdraw') {
    if (!paused && current === target) throw new Error('Pause before withdrawing the active version');
    // Keep the reservation. A retry reuses this immutable marker even if a
    // previous deletion failed halfway through the payloads.
    await store.create('withdrawn/' + target, fileURLToPath(new URL('../pilot-path.txt', import.meta.url)));
    for (const name of names) {
      store.remove(name);
      store.remove(name + '.blockmap');
    }
    return;
  }
  if (!newer(target, current)) throw new Error('Promotion must advance the pilot version');
  checkVersion(store, target);
  const dir = mkdtempSync(join(tmpdir(), 'desktop-promote-'));
  try {
    const download = name => store.download(name, join(dir, name));
    for (const suffix of feeds) {
      const feed = 'stable' + suffix;
      download(feed);
      const path = join(dir, feed);
      if (suffix === '.yml') writeFileSync(path, setupOnly(readFileSync(path, 'utf8'), target));
      for (const file of validateFeed(readFileSync(path, 'utf8'), suffix, target)) {
        download(file.url);
        await verifyFile(join(dir, file.url), file);
      }
    }
    await reserve(store, target);
    for (const name of names) await store.create(name, join(dir, name));
    await activate(storage(), target, feeds.map(suffix => join(dir, 'stable' + suffix)));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main(process.argv.slice(2));
}
