import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { payloads, validateFeed } from '../scripts/pilot-control.mjs';
import { resolveDesktopReleaseVersion } from '../scripts/resolve-release-version.mjs';
import { resolveUpdateFeedConfig } from '../src/updater.ts';

const desktop = fileURLToPath(new URL('../', import.meta.url));
const version = '0.2.2';

test('pilot is isolated from test and stable and retains release version semantics', () => {
  assert.equal(resolveDesktopReleaseVersion({ baseVersion: version, channel: 'pilot', runNumber: 7 }).version, version);
  const pilotPath = readFileSync(join(desktop, 'pilot-path.txt'), 'utf8').trim();
  assert.match(pilotPath, /^pilot-[a-f0-9]{32}$/);
  const guide = readFileSync(join(desktop, '../docs/desktop-pilot.md'), 'utf8');
  assert.ok(guide.includes('currently open-motion/desktop/' + pilotPath + '/'));
  assert.ok(!guide.includes('open-motion/desktop/pilot/'));
  globalThis.__OPENMOTION_PILOT__ = pilotPath;
  try {
    assert.deepEqual(resolveUpdateFeedConfig({ channel: 'stable' }), {
      provider: 'generic', channel: 'pilot', url: 'https://releases.open-design.ai/open-motion/desktop/' + pilotPath,
    });
    assert.equal(resolveUpdateFeedConfig({ channel: 'test' }).channel, 'test');
  } finally {
    delete globalThis.__OPENMOTION_PILOT__;
  }
  assert.equal(resolveUpdateFeedConfig({ channel: 'stable' }).channel, 'stable');
});

test('coexistence builds never inherit credentials or enter the publishing jobs', () => {
  const workflow = name => readFileSync(join(desktop, '../.github/workflows/desktop-' + name + '.yml'), 'utf8');
  assert.doesNotMatch(workflow('coinstall'), /secrets\.|aws s3|gh release|contents: write/);
  assert.match(workflow('release'), /inputs.channel == 'coinstall' && !inputs.publish/);
  assert.match(workflow('release'), /prepare:\s+if: inputs.channel != 'coinstall'/);
  assert.match(workflow('release'), /Generate structured changelog[^\n]+\n +if: needs.prepare.outputs.channel != 'pilot'/);
});

test('promotion requires both Mac architectures and rejects unexpected paths and versions', () => {
  const files = payloads(version).filter(url => !url.endsWith('.exe')).map(url => ({ url, sha512: 'checksum', size: 1 }));
  const check = (entries, expected = version) => validateFeed(JSON.stringify({ version, path: files[0].url, files: entries }), '-mac.yml', expected);
  assert.deepEqual(check(files), files);
  assert.throws(() => check(files.slice(1)));
  assert.throws(() => check([...files, files[0]]));
  assert.throws(() => check(files, '0.2.3'));
  assert.throws(() => check([{ ...files[0], url: '../outside' }, ...files.slice(1)]));
  assert.throws(() => payloads('../stable'));
});

test('explicit Windows signing fails closed without credentials and auto labels unsigned', { skip: process.platform === 'win32' }, t => {
  const dir = mkdtempSync(join(tmpdir(), 'signing-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const mode of ['unsigned', 'auto', 'pfx', 'azure', 'sslcom']) {
    const result = spawnSync('bash', ['-eu', 'scripts/windows-signing.sh'], {
      cwd: desktop, encoding: 'utf8', env: { PATH: process.env.PATH, WINDOWS_SIGNING: mode,
        GITHUB_STEP_SUMMARY: join(dir, 'summary'), GITHUB_OUTPUT: join(dir, 'output') },
    });
    assert.equal(result.status, ['unsigned', 'auto'].includes(mode) ? 0 : 1);
    assert.match(result.stdout, /UNSIGNED/);
  }
});

test('loopback updater selects N+1, rejects downgrades and detects payload corruption', t => {
  const dir = mkdtempSync(join(tmpdir(), 'upgrade-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'evidence'));
  const url = process.platform === 'darwin' ? 'OpenDesign-arm64.zip' : 'OpenDesign-Setup.exe';
  const suffix = { darwin: '-mac', win32: '', linux: process.arch === 'x64' ? '-linux' : '-linux-' + process.arch }[process.platform];
  for (const [folder, release] of [['candidate', version], ['upgrade', '0.2.3']]) {
    mkdirSync(join(dir, folder));
    writeFileSync(join(dir, folder, url), release);
    const sha512 = createHash('sha512').update(release).digest('base64');
    writeFileSync(join(dir, folder, 'pilot' + suffix + '.yml'), JSON.stringify({
      version: release, files: [{ url, size: release.length, sha512 }],
    }));
  }
  const run = () => spawnSync(process.execPath, [join(desktop, 'scripts/local-upgrade.mjs'), version, '0.2.3'],
    { cwd: dir, encoding: 'utf8', timeout: 30000 });
  const valid = run();
  assert.equal(valid.status, 0, valid.stderr);
  writeFileSync(join(dir, 'upgrade', url), 'wrong');
  const invalid = run();
  assert.notEqual(invalid.status, 0);
  assert.match(invalid.stderr, /AssertionError/);
});

test('operator commands require explicit apply and confine deletions to the pilot prefix', { skip: process.platform === 'win32' }, t => {
  const dir = mkdtempSync(join(tmpdir(), 'pilot-control-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'aws'), '#!/bin/sh\necho "$@" >> "$LOG"\n', { mode: 0o755 });
  const log = join(dir, 'calls');
  const run = (...args) => spawnSync(process.execPath, [join(desktop, 'scripts/pilot-control.mjs'), ...args], {
    cwd: dir, encoding: 'utf8', env: {
      PATH: dir, LOG: log, RELEASE_BUCKET: 'fixture', RELEASE_S3_ENDPOINT: 'https://example.invalid',
    },
  });
  assert.notEqual(run('withdraw', version).status, 0);
  assert.notEqual(run('withdraw', '../stable', '--apply').status, 0);
  assert.equal(run('pause', version, '--apply').status, 0);
  assert.equal(readFileSync(log, 'utf8').trim().split('\n').length, 2);
  assert.equal(run('withdraw', version, '--apply').status, 0);
  const calls = readFileSync(log, 'utf8').trim().split('\n');
  assert.equal(calls.length, 19);
  for (const line of calls) assert.match(line, /s3 rm s3:\/\/fixture\/open-motion\/desktop\/pilot-[a-f0-9]{32}\/[\w.-]+$/);
});

test('Windows packaging applies the bounded known-folder lookup to a private template copy', async () => {
  const { prepareTemplate } = await import('../scripts/pack-windows.cjs');
  const path = join(desktop, 'node_modules/app-builder-lib/templates/nsis/multiUser.nsh');
  const original = readFileSync(path, 'utf8');
  const result = prepareTemplate(original);
  assert.match(result, /lstrcpynW/);
  assert.doesNotMatch(result, /\*\$2\(&w/);
  assert.match(result, /CoTaskMemFree/);
  assert.throws(() => prepareTemplate(result));
  assert.equal(readFileSync(path, 'utf8'), original);
});
