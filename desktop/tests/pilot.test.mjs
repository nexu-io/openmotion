import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { load } from 'js-yaml';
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
  assert.match(workflow('release'), /prepare:\s+if: inputs.channel != 'coinstall' \|\| inputs.publish/);
  assert.match(workflow('release'), /Coexistence verification requires publish=false[.]"\s+exit 1/);
  assert.match(workflow('release'), /pilot-control\.mjs check "\$EXPECTED_VERSION"/);
  assert.match(workflow('release'), /pilot-control\.mjs activate "\$EXPECTED_VERSION" \/tmp\/win-x64\.yml \/tmp\/mac-final\.yml --apply/);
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

test('explicit Windows signing fails closed without credentials including auto', { skip: process.platform === 'win32' }, t => {
  const dir = mkdtempSync(join(tmpdir(), 'signing-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const mode of ['unsigned', 'auto', 'pfx', 'azure', 'sslcom']) {
    const result = spawnSync('bash', ['-eu', 'scripts/windows-signing.sh'], {
      cwd: desktop, encoding: 'utf8', env: { PATH: process.env.PATH, WINDOWS_SIGNING: mode,
        GITHUB_STEP_SUMMARY: join(dir, 'summary'), GITHUB_OUTPUT: join(dir, 'output') },
    });
    assert.equal(result.status, mode === 'unsigned' ? 0 : 1);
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

test('pilot lifecycle checks both feeds and history before writes, preserving snapshots', { skip: process.platform === 'win32' }, t => {
  const dir = mkdtempSync(join(tmpdir(), 'pilot-control-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const prefix = 'open-motion/desktop/' + readFileSync(join(desktop, 'pilot-path.txt'), 'utf8').trim() + '/';
  const log = join(dir, 'writes');
  writeFileSync(log, '');
  writeFileSync(join(dir, 'aws'), '#!' + process.execPath + '\n' + String.raw`
    const fs = require('node:fs');
    const args = process.argv.slice(6);
    const [service, op, from, to] = args;
    const local = key => key.replace('s3://fixture/', '').replace(process.env.PREFIX, '').replaceAll('/', '_');
    const object = local(args[args.indexOf('--key') + 1]);
    if (op === 'head-object') {
      if (object.startsWith('withdrawn_') && fs.existsSync('read-error')) {
        console.error(fs.readFileSync('read-error', 'utf8')); process.exit(1);
      }
      if (!fs.existsSync(object)) { console.error('(404)'); process.exit(1); }
    } else if (op === 'get-object') {
      fs.copyFileSync(object, args.at(-1));
    } else if (op === 'list-objects-v2') {
      const keys = fs.readdirSync('.').filter(n => /^(pilot.*yml|versions_.*|paused_.*)$/.test(n));
      console.log(JSON.stringify({Contents:keys.map(n => ({Key:process.env.PREFIX + n.replaceAll('_','/')}))}));
    } else if (op === 'cp' && from.startsWith('s3://')) {
      if (to === '-') process.stdout.write(fs.readFileSync(local(from)));
      else fs.copyFileSync(local(from), to);
    } else {
      if (op === 'rm' && fs.existsSync('interrupt') && local(from).endsWith('.blockmap')) process.exit(3);
      if (op === 'put-object' && object.startsWith('withdrawn_') && fs.existsSync('write-error')) process.exit(4);
      fs.appendFileSync('writes', args.join(' ') + '\n');
      if (op === 'rm') fs.rmSync(local(from), {force:true});
      else if (op === 'put-object') {
        if (!args.includes('--if-none-match')) process.exit(2);
        fs.copyFileSync(args[args.indexOf('--body')+1], local(args[args.indexOf('--key')+1]), fs.constants.COPYFILE_EXCL);
      } else if (op === 'cp') fs.copyFileSync(from, local(to));
      else process.exit(2);
    }`, { mode: 0o755 });
  const run = (...args) => spawnSync(process.execPath, [join(desktop, 'scripts/pilot-control.mjs'), ...args], {
    cwd: dir, encoding: 'utf8', env: { PATH: dir, PREFIX: prefix, RELEASE_BUCKET: 'fixture', RELEASE_S3_ENDPOINT: 'https://example.invalid' },
  });
  const ok = (...args) => {
    const result = run(...args, '--apply');
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim().replace('Saved manifests to ', '');
  };
  const fail = (...args) => {
    const before = readFileSync(log, 'utf8');
    assert.notEqual(run(...args).status, 0);
    assert.equal(readFileSync(log, 'utf8'), before);
  };
  const stable = 'open-motion_desktop_stable_';
  const seed = (base, release, suffix) => {
    const files = payloads(release).filter(name => name.endsWith('.exe') === (suffix === '.yml')).map(url => {
      if (base === stable) writeFileSync(join(dir, base + url), 'bytes');
      return { url, size: 5, sha512: createHash('sha512').update('bytes').digest('base64') };
    });
    if (base === stable && suffix === '.yml') {
      files.unshift({ url: 'OpenDesign-Portable-' + release + '-win-x64.exe', size: 2, sha512: 'other' });
    }
    writeFileSync(join(dir, base + (base ? 'stable' : 'pilot') + suffix), JSON.stringify({ version: release, path: files[0].url, files }));
  };
  const upload = name => spawnSync(process.execPath, [
    join(desktop, 'scripts/upload-immutable.mjs'), prefix + name, 'source',
  ], { cwd: dir, encoding: 'utf8', env: {
    PATH: dir, PREFIX: prefix, RELEASE_BUCKET: 'fixture', RELEASE_S3_ENDPOINT: 'https://example.invalid',
  } });
  writeFileSync(join(dir, 'source'), 'bytes');
  ok('reserve', '0.2.0');
  const first = ok('withdraw', 'none', '0.2.0');
  assert.deepEqual(JSON.parse(readFileSync(join(first, 'absent.json'))).active, []);
  fail('reserve', '0.2.0', '--apply');
  assert.match(upload(payloads('0.2.0')[0]).stderr, /Withdrawn pilot version/);
  for (const error of ['(403)', 'network timeout']) {
    writeFileSync(join(dir, 'read-error'), error);
    fail('reserve', version, '--apply');
    assert.notEqual(upload(payloads(version)[0]).status, 0);
    rmSync(join(dir, 'read-error'));
  }
  ok('reserve', version);
  const priorWrites = readFileSync(log, 'utf8');
  ok('reserve', version);
  assert.equal(readFileSync(log, 'utf8'), priorWrites);
  fail('withdraw', 'none', '0.2.3', '--apply');
  writeFileSync(log, '');
  fail('reserve', '0.2.1', '--apply');
  seed('', version, '.yml');
  seed('', '0.2.1', '-mac.yml');
  fail('pause', version, '--apply');
  seed('', version, '-mac.yml');
  fail('pause', version);
  fail('pause', '0.2.1', '--apply');
  fail('withdraw', '0.2.1', '0.2.0', '--apply');
  fail('withdraw', version, version, '--apply');
  fail('promote', version, version, '--apply');
  fail('promote', version, '0.2.1', '--apply');
  ok('withdraw', version, '0.2.1');
  const removes = readFileSync(log, 'utf8').trim().split('\n').filter(line => line.startsWith('s3 rm'));
  assert.equal(removes.length, 10);
  for (const line of removes) assert.ok(line.startsWith('s3 rm s3://fixture/' + prefix) && line.includes('0.2.1'));
  fail('withdraw', 'none', version, '--apply');
  ok('reserve', '0.2.3');
  const [name] = payloads('0.2.3');
  const partial = join(dir, name);
  const active = readFileSync(join(dir, 'pilot.yml'), 'utf8');
  assert.equal(upload(name).status, 0);
  assert.equal(upload(name).status, 0);
  writeFileSync(partial + '.blockmap', 'blockmap');
  writeFileSync(join(dir, 'write-error'), '');
  fail('withdraw', version, '0.2.3', '--apply');
  assert.equal(readFileSync(partial, 'utf8'), 'bytes');
  rmSync(join(dir, 'write-error'));
  writeFileSync(join(dir, 'interrupt'), '');
  assert.notEqual(run('withdraw', version, '0.2.3', '--apply').status, 0);
  assert.equal(readFileSync(join(dir, 'withdrawn_0.2.3'), 'utf8'), readFileSync(join(dir, 'versions_0.2.3'), 'utf8'));
  assert.throws(() => readFileSync(partial), { code: 'ENOENT' });
  assert.equal(readFileSync(partial + '.blockmap', 'utf8'), 'blockmap');
  rmSync(join(dir, 'interrupt'));
  ok('withdraw', version, '0.2.3');
  assert.throws(() => readFileSync(partial + '.blockmap'), { code: 'ENOENT' });
  assert.equal(readFileSync(join(dir, 'pilot.yml'), 'utf8'), active);

  const stage = release => {
    for (const suffix of ['.yml', '-mac.yml']) seed('stage-', release, suffix);
    return ['activate', release, 'stage-stable.yml', 'stage-stable-mac.yml'];
  };
  // Restore matching remote bytes to prove that the revocation alone blocks activation.
  for (const file of payloads('0.2.3')) writeFileSync(join(dir, file), 'bytes');
  for (const suffix of ['.yml', '-mac.yml']) seed(stable, '0.2.3', suffix);
  fail('reserve', '0.2.3', '--apply');
  assert.match(upload(name).stderr, /Withdrawn pilot version/);
  assert.match(upload(name + '.blockmap').stderr, /Withdrawn pilot version/);
  fail('check', '0.2.3');
  fail('promote', version, '0.2.3', '--apply');
  fail(...stage('0.2.3'), '--apply');

  const snapshot = ok('pause', version);
  for (const suffix of ['.yml', '-mac.yml']) {
    assert.equal(JSON.parse(readFileSync(join(snapshot, 'pilot' + suffix))).version, version);
    seed(stable, '0.2.4', suffix);
  }
  fail('withdraw', version, version, '--apply');
  ok('withdraw', 'paused:' + version, version);
  ok('withdraw', 'paused:' + version, '0.2.3');
  fail('promote', 'paused:' + version, '0.2.3', '--apply');
  const file = join(dir, stable + payloads('0.2.4')[0]);
  writeFileSync(file, 'wrong');
  fail('promote', 'paused:' + version, '0.2.4', '--apply');
  writeFileSync(file, 'bytes');
  ok('promote', 'paused:' + version, '0.2.4');
  const bridge = load(readFileSync(join(dir, 'pilot.yml'), 'utf8'));
  assert.equal(bridge.version, '0.2.4');
  assert.equal(bridge.path, 'OpenDesign-Setup-0.2.4-win-x64.exe');
  assert.equal(bridge.files.length, 1);
  assert.equal(bridge.sha512, bridge.files[0].sha512);
  assert.doesNotMatch(readFileSync(log, 'utf8'), /Portable/);
  fail('withdraw', 'paused:' + version, version, '--apply');

  ok('reserve', '0.2.5');
  const activation = stage('0.2.5');
  const missing = payloads('0.2.5')[3];
  for (const file of payloads('0.2.5')) {
    if (file !== missing) writeFileSync(join(dir, file), 'bytes');
  }
  fail(...activation, '--apply');
  writeFileSync(join(dir, missing), 'wrong');
  fail(...activation, '--apply');
  writeFileSync(join(dir, missing), 'bytes');
  writeFileSync(join(dir, 'read-error'), '(403)');
  fail(...activation, '--apply');
  rmSync(join(dir, 'read-error'));
  ok(...activation);
  for (const suffix of ['.yml', '-mac.yml']) {
    assert.equal(load(readFileSync(join(dir, 'pilot' + suffix), 'utf8')).version, '0.2.5');
  }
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

test('pilot and stable retries reuse identical objects and never overwrite mismatches', { skip: process.platform === 'win32' }, t => {
  const dir = mkdtempSync(join(tmpdir(), 'immutable-upload-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'aws'), '#!' + process.execPath + '\n' + String.raw`
    const fs = require('node:fs');
    const args = process.argv.slice(6);
    const key = args[args.indexOf('--key') + 1].replaceAll('/', '_');
    if (args[1] === 'head-object') {
      if (!fs.existsSync(key)) { console.error(process.env.DENY ? '(403)' : '(404)'); process.exit(1); }
    } else if (args[1] === 'get-object') fs.copyFileSync(key, args.at(-1));
    else if (args[1] === 'put-object' && args[args.indexOf('--if-none-match') + 1] === '*') {
      fs.appendFileSync('puts', key + '\n');
      fs.copyFileSync(args[args.indexOf('--body') + 1], key, fs.constants.COPYFILE_EXCL);
    } else process.exit(2);
  `, { mode: 0o755 });
  for (const channel of ['stable', 'pilot-' + 'a'.repeat(32)]) {
    const run = (name, deny = '') => spawnSync(process.execPath, [
      join(desktop, 'scripts/upload-immutable.mjs'), 'open-motion/desktop/' + channel + '/' + name, name,
    ], { cwd: dir, env: { PATH: dir, RELEASE_BUCKET: 'fixture', RELEASE_S3_ENDPOINT: 'https://example.invalid', DENY: deny } });
    writeFileSync(join(dir, 'puts'), '');
    writeFileSync(join(dir, 'OpenDesign-0.2.2-mac-arm64.dmg'), 'first');
    assert.notEqual(run('OpenDesign-0.2.2-mac-arm64.dmg', '1').status, 0);
    assert.equal(run('OpenDesign-0.2.2-mac-arm64.dmg').status, 0);
    assert.equal(run('OpenDesign-0.2.2-mac-arm64.dmg').status, 0);
    writeFileSync(join(dir, 'OpenDesign-0.2.2-mac-arm64.dmg'), 'other');
    assert.notEqual(run('OpenDesign-0.2.2-mac-arm64.dmg').status, 0);
    writeFileSync(join(dir, 'OpenDesign-0.2.2-mac-arm64.zip'), 'second');
    assert.equal(run('OpenDesign-0.2.2-mac-arm64.zip').status, 0);
    assert.equal(readFileSync(join(dir, 'puts'), 'utf8').trim().split('\n').length, 2);
  }
});
