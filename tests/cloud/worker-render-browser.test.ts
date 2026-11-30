import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { assertRenderSubprocessEnvClean, buildRenderSubprocessEnv } from '../../src/workers/render-env.ts';
import {
  findCachedChromeHeadlessShell,
  headlessShellPlatformPrefix,
  headlessShellRelativePath,
  parseEnsuredBrowserPath,
  resetSharedRenderBrowserForTests,
  resolveSharedRenderBrowser,
  sharedChromeCacheDir,
} from '../../src/workers/render-browser.ts';

const PINNED = '152.0.7977.30';

async function withTempDir(fn: (dir: string) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'om-render-browser-'));
  try {
    await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

function fakeShellPath(cacheDir: string, version: string): string {
  const prefix = headlessShellPlatformPrefix();
  const relative = headlessShellRelativePath();
  assert.ok(prefix && relative, 'chrome-headless-shell layout must be known on this platform');
  return path.join(cacheDir, 'chrome-headless-shell', `${prefix}-${version}`, ...relative);
}

async function installFakeShell(cacheDir: string, version: string): Promise<string> {
  const executablePath = fakeShellPath(cacheDir, version);
  await mkdir(path.dirname(executablePath), { recursive: true });
  await writeFile(executablePath, '#!/bin/sh\nexit 0\n');
  await chmod(executablePath, 0o755);
  return executablePath;
}

/**
 * A stand-in for `hyperframes browser ensure` that reproduces the real CLI's boxed stdout. The mode is
 * encoded in the runtime root's name so the fake needs nothing beyond the env the real code passes.
 */
async function installFakeHyperframes(runtimeRoot: string): Promise<void> {
  const bin = path.join(runtimeRoot, 'node_modules', 'hyperframes', 'bin', 'hyperframes.mjs');
  await mkdir(path.dirname(bin), { recursive: true });
  await writeFile(
    bin,
    [
      "import { appendFileSync, chmodSync, mkdirSync, writeFileSync } from 'node:fs';",
      "import path from 'node:path';",
      "import { fileURLToPath } from 'node:url';",
      "const runtimeRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');",
      "const mode = path.basename(runtimeRoot).split('-').at(-1);",
      "appendFileSync(path.join(runtimeRoot, 'invocations'), 'x');",
      "const [prefix, ...relative] = process.platform === 'darwin'",
      "  ? (process.arch === 'arm64' ? ['mac_arm', 'chrome-headless-shell-mac-arm64', 'chrome-headless-shell'] : ['mac_x64', 'chrome-headless-shell-mac-x64', 'chrome-headless-shell'])",
      "  : process.platform === 'linux' ? ['linux_x64', 'chrome-headless-shell-linux64', 'chrome-headless-shell']",
      "  : process.arch === 'ia32' ? ['win32', 'chrome-headless-shell-win32', 'chrome-headless-shell.exe'] : ['win64', 'chrome-headless-shell-win64', 'chrome-headless-shell.exe'];",
      "if (mode === 'hang') { setInterval(() => {}, 1000); }",
      "else if (mode === 'fail') { console.error('All providers failed for chrome-headless-shell: read ECONNRESET'); process.exit(1); }",
      "else {",
      "  const exe = path.join(process.env.HYPERFRAMES_CACHE_DIR, 'chrome', 'chrome-headless-shell', `${prefix}-152.0.7977.30`, ...relative);",
      "  mkdirSync(path.dirname(exe), { recursive: true }); writeFileSync(exe, '#!/bin/sh\\n'); chmodSync(exe, 0o755);",
      "  const c = s => (mode === 'ansi' ? `\\x1b[36m${s}\\x1b[0m` : s);",
      "  console.log(c('┌  hyperframes browser ensure'));",
      "  console.log('   Looking for an existing browser...');",
      "  console.log('   Source:  cache');",
      "  console.log(`   Path:    ${exe}`);",
      "  console.log(c('│'));",
      "  console.log('   Ready to render.');",
      "  console.log(c('└'));",
      "}",
      '',
    ].join('\n'),
  );
}

async function invocationCount(runtimeRoot: string): Promise<number> {
  return readFile(path.join(runtimeRoot, 'invocations'), 'utf8')
    .then(text => text.length)
    .catch(() => 0);
}

const quietLogger = { info: () => {}, warn: () => {} };

describe('worker-render shared browser: resolveSharedRenderBrowser (#1179)', () => {
  it('honours an explicit worker browser path and leaves the forwarding to buildRenderSubprocessEnv', async () => {
    resetSharedRenderBrowserForTests();
    const fromBrowserPath = await resolveSharedRenderBrowser({
      runtimeRoot: '/nonexistent-runtime',
      sourceEnv: { HYPERFRAMES_BROWSER_PATH: '/usr/bin/chromium' },
    });
    assert.deepEqual(fromBrowserPath, { source: 'env', executablePath: undefined, configuredPath: '/usr/bin/chromium' });

    resetSharedRenderBrowserForTests();
    const fromHeadlessShell = await resolveSharedRenderBrowser({
      runtimeRoot: '/nonexistent-runtime',
      sourceEnv: { PRODUCER_HEADLESS_SHELL_PATH: '/opt/shell/chrome-headless-shell' },
    });
    assert.deepEqual(fromHeadlessShell, { source: 'env', executablePath: undefined, configuredPath: '/opt/shell/chrome-headless-shell' });

    // A PRODUCER_HEADLESS_SHELL_PATH-only worker keeps exactly its previous subprocess env.
    const env = buildRenderSubprocessEnv({
      ephemeralHomeDir: path.join(os.tmpdir(), 'om-render-browser-home'),
      ephemeralTmpDir: path.join(os.tmpdir(), 'om-render-browser-tmp'),
      sourceEnv: { PRODUCER_HEADLESS_SHELL_PATH: '/opt/shell/chrome-headless-shell' },
      sharedBrowserPath: fromHeadlessShell.executablePath,
    });
    assert.equal(env.PRODUCER_HEADLESS_SHELL_PATH, '/opt/shell/chrome-headless-shell');
    assert.equal('HYPERFRAMES_BROWSER_PATH' in env, false);
  });

  it('parses the executable from the boxed `hyperframes browser ensure` output, with or without ANSI colours', () => {
    const plain = ['┌  hyperframes browser ensure', '   Source:  cache', '   Path:    /home/me/.cache/hyperframes/chrome/chrome-headless-shell/mac_arm-152.0.7977.30/x/chrome-headless-shell', '└'].join(
      '\n',
    );
    assert.equal(parseEnsuredBrowserPath(plain), '/home/me/.cache/hyperframes/chrome/chrome-headless-shell/mac_arm-152.0.7977.30/x/chrome-headless-shell');
    assert.equal(parseEnsuredBrowserPath(`\x1b[36m${'┌  hyperframes browser ensure'}\x1b[0m\n   Path:    \x1b[32m/opt/shell\x1b[0m\n`), '/opt/shell');
    assert.equal(parseEnsuredBrowserPath('Looking for an existing browser...\nBrowser found'), undefined);
  });

  it('finds the newest complete chrome-headless-shell in the shared cache without spawning anything', async () => {
    await withTempDir(async dir => {
      await installFakeShell(dir, '151.0.1.2');
      const newest = await installFakeShell(dir, PINNED);
      const currentPrefix = headlessShellPlatformPrefix() ?? 'mac_arm';
      const otherPlatform = currentPrefix === 'linux_x64' ? 'mac_arm' : 'linux_x64';
      // A newer folder for another platform, and an incomplete folder for this one, must be ignored.
      await mkdir(path.join(dir, 'chrome-headless-shell', `${otherPlatform}-999.0.0.1`), { recursive: true });
      await mkdir(path.join(dir, 'chrome-headless-shell', `${currentPrefix}-999.0.0.1`), { recursive: true });

      assert.deepEqual(await findCachedChromeHeadlessShell(dir), { executablePath: newest, version: PINNED });
      assert.equal(await findCachedChromeHeadlessShell(path.join(dir, 'missing')), undefined);
    });
  });

  for (const mode of ['ok', 'ansi'] as const) {
    it(`runs \`hyperframes browser ensure\` once and uses the executable it reports (${mode})`, async () => {
      await withTempDir(async dir => {
        resetSharedRenderBrowserForTests();
        const runtimeRoot = path.join(dir, `runtime-${mode}`);
        await installFakeHyperframes(runtimeRoot);
        const sourceEnv = { HYPERFRAMES_CACHE_DIR: path.join(dir, 'cache') };
        assert.equal(sharedChromeCacheDir(sourceEnv), path.join(dir, 'cache', 'chrome'));

        const infos: unknown[] = [];
        const options = { runtimeRoot, sourceEnv, logger: { info: (...args: unknown[]) => infos.push(args), warn: () => {} } };
        const first = resolveSharedRenderBrowser(options);
        const second = resolveSharedRenderBrowser(options);
        assert.equal(first, second, 'the same runtime root must share one memoized resolution');
        assert.deepEqual(await first, { source: 'ensured', executablePath: fakeShellPath(sharedChromeCacheDir(sourceEnv), PINNED) });
        assert.equal(await invocationCount(runtimeRoot), 1, 'concurrent callers share a single ensure run');
        assert.equal(infos.length, 1);
      });
    });
  }

  it('falls back to an already cached shell when ensure times out, and to none when there is none', async () => {
    await withTempDir(async dir => {
      resetSharedRenderBrowserForTests();
      const runtimeRoot = path.join(dir, 'runtime-hang');
      await installFakeHyperframes(runtimeRoot);
      const cacheDir = sharedChromeCacheDir({ HYPERFRAMES_CACHE_DIR: path.join(dir, 'cache') });
      const cached = await installFakeShell(cacheDir, '152.0.7928.2');
      const warnings: Array<Record<string, unknown>> = [];
      const options = {
        runtimeRoot,
        sourceEnv: { HYPERFRAMES_CACHE_DIR: path.join(dir, 'cache') },
        ensureTimeoutMs: 500,
        logger: { info: () => {}, warn: (_message: string, meta: Record<string, unknown>) => warnings.push(meta) },
      };
      assert.deepEqual(await resolveSharedRenderBrowser(options), { source: 'shared-cache', executablePath: cached, version: '152.0.7928.2' });
      assert.match(String(warnings[0].reason), /timed out/);

      resetSharedRenderBrowserForTests();
      const emptyCache = { ...options, sourceEnv: { HYPERFRAMES_CACHE_DIR: path.join(dir, 'empty-cache') } };
      const result = await resolveSharedRenderBrowser(emptyCache);
      assert.equal(result.source, 'none');
      assert.equal(result.executablePath, undefined);
      assert.match(result.reason, /timed out/);
    });
  });

  it('remembers a failed provisioning only briefly instead of retrying on every job', async () => {
    await withTempDir(async dir => {
      resetSharedRenderBrowserForTests();
      const runtimeRoot = path.join(dir, 'runtime-fail');
      await installFakeHyperframes(runtimeRoot);
      const options = {
        runtimeRoot,
        sourceEnv: { HYPERFRAMES_CACHE_DIR: path.join(dir, 'empty-cache') },
        logger: quietLogger,
      };
      const failed = await resolveSharedRenderBrowser(options);
      assert.equal(failed.source, 'none');
      assert.match(failed.reason, /exited with code 1: .*ECONNRESET/);
      assert.equal(await resolveSharedRenderBrowser(options), failed, 'within the retry window the failure is reused');
      assert.equal(await invocationCount(runtimeRoot), 1);

      const retried = await resolveSharedRenderBrowser({ ...options, failureRetryMs: 0 });
      assert.equal(retried.source, 'none');
      assert.equal(await invocationCount(runtimeRoot), 2, 'after the retry window the next job may try again');
    });
  });

  it('never throws when hyperframes is not installed at the runtime root', async () => {
    await withTempDir(async dir => {
      resetSharedRenderBrowserForTests();
      const result = await resolveSharedRenderBrowser({
        runtimeRoot: path.join(dir, 'no-hyperframes-here'),
        sourceEnv: { HYPERFRAMES_CACHE_DIR: path.join(dir, 'empty-cache') },
        logger: quietLogger,
      });
      assert.equal(result.source, 'none');
      assert.equal(result.executablePath, undefined);
      assert.match(result.reason, /browser ensure/);
    });
  });
});

describe('worker-render shared browser: buildRenderSubprocessEnv forwarding', () => {
  const base = {
    ephemeralHomeDir: path.join(os.tmpdir(), 'om-render-browser-home'),
    ephemeralTmpDir: path.join(os.tmpdir(), 'om-render-browser-tmp'),
  };

  it('forwards the shared browser as HYPERFRAMES_BROWSER_PATH while keeping the ephemeral HOME and cache', () => {
    const env = buildRenderSubprocessEnv({
      ...base,
      sourceEnv: {},
      sharedBrowserPath: '/shared/chrome-headless-shell-mac-arm64/chrome-headless-shell',
    });
    assert.equal(env.HYPERFRAMES_BROWSER_PATH, '/shared/chrome-headless-shell-mac-arm64/chrome-headless-shell');
    assert.equal(env.HOME, base.ephemeralHomeDir);
    assert.equal(env.HYPERFRAMES_CACHE_DIR, path.join(base.ephemeralHomeDir, '.cache'));
    assertRenderSubprocessEnvClean(env);
  });

  it('never overrides a browser the worker environment names explicitly', () => {
    const env = buildRenderSubprocessEnv({
      ...base,
      sourceEnv: { HYPERFRAMES_BROWSER_PATH: '/usr/bin/chromium' },
      sharedBrowserPath: '/shared/other',
    });
    assert.equal(env.HYPERFRAMES_BROWSER_PATH, '/usr/bin/chromium');
  });

  it('adds nothing when no shared browser is available', () => {
    const env = buildRenderSubprocessEnv({ ...base, sourceEnv: {}, sharedBrowserPath: undefined });
    assert.equal('HYPERFRAMES_BROWSER_PATH' in env, false);
  });
});
