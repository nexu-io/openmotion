// Operator tool. Write access is restricted to the pilot prefix by construction.
// Use a separately approved, prefix-scoped role and a clean temporary directory.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { load } from 'js-yaml';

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
  return manifest.files;
}

async function main([operation, version, confirmation]) {
  if (confirmation !== '--apply' || !['pause', 'withdraw', 'promote'].includes(operation)) {
    throw new Error('Usage: pilot-control.mjs pause|withdraw|promote VERSION --apply');
  }
  const names = payloads(version);
  const { RELEASE_BUCKET: bucket, RELEASE_S3_ENDPOINT: endpoint } = process.env;
  if (!/^[a-z0-9][a-z0-9.-]+$/.test(bucket ?? '') || !endpoint?.startsWith('https://')) {
    throw new Error('Set RELEASE_BUCKET and RELEASE_S3_ENDPOINT');
  }
  const root = `s3://${bucket}/${prefix}`;
  const pilot = root + pilotPath + '/';
  const aws = (...args) => execFileSync('aws', ['--region', 'auto', '--endpoint-url', endpoint, 's3', ...args], { stdio: 'inherit' });
  if (operation !== 'promote') {
    for (const suffix of feeds) aws('rm', pilot + 'pilot' + suffix);
    if (operation === 'withdraw') {
      names.push(`OpenDesign-Portable-${version}-win-x64.exe`);
      for (const name of names) {
        aws('rm', pilot + name);
        aws('rm', pilot + name + '.blockmap');
      }
      for (const arch of ['win-x64', 'mac-arm64', 'mac-x64']) aws('rm', pilot + 'pilot-' + arch + '.yml');
    }
    return;
  }
  const dir = mkdtempSync(join(tmpdir(), 'desktop-promote-'));
  try {
    const download = (name) => aws('cp', root + 'stable/' + name, join(dir, name));
    for (const suffix of feeds) {
      const feed = 'stable' + suffix;
      download(feed);
      for (const file of validateFeed(readFileSync(join(dir, feed), 'utf8'), suffix, version)) {
        download(file.url);
        const hash = createHash('sha512');
        let size = 0;
        for await (const chunk of createReadStream(join(dir, file.url))) {
          hash.update(chunk);
          size += chunk.length;
        }
        if (size !== file.size || hash.digest('base64') !== file.sha512) throw new Error('Invalid stable payload');
      }
    }
    for (const name of names) aws('cp', join(dir, name), pilot + name, '--cache-control', 'no-store');
    for (const suffix of feeds) {
      aws('cp', join(dir, 'stable' + suffix), pilot + 'pilot' + suffix, '--cache-control', 'no-cache, max-age=0', '--content-type', 'text/yaml');
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main(process.argv.slice(2));
}
