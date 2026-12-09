import { constants as fsConstants } from 'node:fs';
import { access, lstat, readdir, realpath, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import { stripVTControlCharacters } from 'node:util';
import { cliPath } from '../../hyperframes.ts';
import type { Logger } from '../infra/logger.ts';

/**
 * Worker-scoped shared browser for render subprocesses.
 *
 * `buildRenderSubprocessEnv` gives every render job a fresh ephemeral `HOME` / `HYPERFRAMES_CACHE_DIR`
 * (isolation: nothing from the worker leaks into Chromium). hyperframes' render path prefers its managed
 * `chrome-headless-shell` and looks for it in exactly that per-job cache, so without an explicit browser
 * path each job treats itself as a "first use" and downloads ~200 MB again (#1179). This module resolves
 * the browser once per worker process — in the worker's real, shared cache — and hands render jobs only
 * the absolute executable path, so the ephemeral environment stays untouched.
 */

export type SharedRenderBrowser =
  /** The worker env already names a browser; `buildRenderSubprocessEnv` forwards it as before. */
  | { source: 'env'; executablePath: undefined; configuredPath: string }
  | { source: 'shared-cache' | 'ensured'; executablePath: string; version?: string }
  | { source: 'none'; executablePath: undefined; reason: string };

export interface SharedRenderBrowserOptions {
  runtimeRoot: string;
  sourceEnv?: NodeJS.ProcessEnv;
  logger?: Pick<Logger, 'info' | 'warn'>;
  /** Timeout for the one-time `hyperframes browser ensure` download. Default 15 minutes. */
  ensureTimeoutMs?: number;
  /** How long a failed provisioning is remembered before the next job may retry. Default 60 seconds. */
  failureRetryMs?: number;
}

const DEFAULT_ENSURE_TIMEOUT_MS = 15 * 60_000;
const DEFAULT_FAILURE_RETRY_MS = 60_000;
const MAX_CAPTURED_OUTPUT_BYTES = 256 * 1024;

/** Mirrors hyperframes' own layout: `<HYPERFRAMES_CACHE_DIR | ~/.cache/hyperframes>/chrome`. */
export function sharedChromeCacheDir(sourceEnv: NodeJS.ProcessEnv = process.env): string {
  const named = nonEmpty(sourceEnv.HYPERFRAMES_CACHE_DIR);
  return path.join(named ? path.resolve(named) : path.join(os.homedir(), '.cache', 'hyperframes'), 'chrome');
}

/**
 * Folder token `@puppeteer/browsers` (and therefore hyperframes) uses for this platform inside
 * `chrome-headless-shell/`, i.e. `linux`, `linux_arm`, `mac`, `mac_arm`, `win32` or `win64` — or undefined where
 * hyperframes does not install a managed shell (Linux ARM uses a system Chromium instead).
 */
export function headlessShellPlatformPrefix(
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch,
): string | undefined {
  if (platform === 'darwin') return arch === 'arm64' ? 'mac_arm' : arch === 'x64' ? 'mac' : undefined;
  if (platform === 'linux') return arch === 'x64' ? 'linux' : undefined;
  if (platform === 'win32') return arch === 'ia32' ? 'win32' : 'win64';
  return undefined;
}

/** Relative location of the `chrome-headless-shell` executable inside a platform+version folder (as puppeteer lays it out). */
export function headlessShellRelativePath(
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch,
): string[] | undefined {
  if (platform === 'darwin') {
    return arch === 'arm64'
      ? ['chrome-headless-shell-mac-arm64', 'chrome-headless-shell']
      : arch === 'x64'
        ? ['chrome-headless-shell-mac-x64', 'chrome-headless-shell']
        : undefined;
  }
  if (platform === 'linux') return arch === 'x64' ? ['chrome-headless-shell-linux64', 'chrome-headless-shell'] : undefined;
  if (platform === 'win32') {
    return arch === 'ia32' ? ['chrome-headless-shell-win32', 'chrome-headless-shell.exe'] : ['chrome-headless-shell-win64', 'chrome-headless-shell.exe'];
  }
  return undefined;
}

/**
 * Wait for a shared resolution, but stop waiting when the calling job is aborted. The shared promise keeps
 * running for the other jobs of the worker; it is only this job that stops (with the signal's reason).
 */
export function awaitWithAbortSignal<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason ?? new Error('COMMAND_CANCELLED'));
    if (signal.aborted) {
      onAbort();
      return;
    }
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      value => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      error => {
        signal.removeEventListener('abort', onAbort);
        reject(error);
      },
    );
  });
}

function nonEmpty(value: string | undefined): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function compareVersionsDesc(a: string, b: string): number {
  const pa = a.split('.').map(part => Number.parseInt(part, 10) || 0);
  const pb = b.split('.').map(part => Number.parseInt(part, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const diff = (pb[i] ?? 0) - (pa[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

async function isExecutableFile(filePath: string): Promise<boolean> {
  try {
    const info = await stat(filePath);
    if (!info.isFile()) return false;
    await access(filePath, fsConstants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * Check for an executable that was not handed to us by the worker's own configuration: it must be a regular
 * file (so no symlink planted elsewhere), owned by the worker user (or root) and not writable by group/others;
 * when `cacheDir` is given it must also resolve inside that cache. The cache is the same worker-user-owned
 * location hyperframes trusts for its own lookups; these checks only refuse anything that does not look like a
 * hyperframes-installed build.
 */
export async function isTrustedExecutable(filePath: string, cacheDir?: string): Promise<boolean> {
  try {
    const target = path.resolve(filePath);
    if (cacheDir) {
      const [realTarget, realRoot] = await Promise.all([realpath(target), realpath(cacheDir)]);
      if (!realTarget.startsWith(`${realRoot}${path.sep}`)) return false;
    }
    const info = await lstat(target);
    if (!info.isFile()) return false;
    // Windows reports a synthetic mode (0o100666) for every regular file, so ownership/writability only apply on POSIX.
    if (process.platform !== 'win32' && (info.mode & 0o022) !== 0) return false;
    if (process.platform !== 'win32' && typeof process.getuid === 'function') {
      const uid = process.getuid();
      if (info.uid !== uid && info.uid !== 0) return false;
    }
    await access(target, fsConstants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** One sanitized line from downloader output: no URLs, credentials or control characters, bounded length. */
export function sanitizeCliOutput(text: string, maxLength = 300): string {
  const cleaned = stripVTControlCharacters(text)
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, '<url>')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer <redacted>')
    .replace(/([\w-]*(?:token|signature|sig|credential|password|passwd|secret|key|expires)[\w-]*)\s*=\s*[^\s|&]+/gi, '$1=<redacted>')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.length > maxLength ? `${cleaned.slice(0, maxLength - 1)}…` : cleaned;
}

/** Detached CLI processes whose whole process group must die with the worker (hyperframes' downloader runs in a child). */
const inFlight = new Set<ChildProcess>();
let shutdownHooksInstalled = false;

function installShutdownHooks(): void {
  if (shutdownHooksInstalled) return;
  shutdownHooksInstalled = true;
  const killAll = () => {
    for (const child of inFlight) terminateTree(child);
  };
  process.on('exit', killAll);
  for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const) {
    // Re-raise when nothing else handles the signal, so the worker keeps its default termination behaviour.
    if (process.listenerCount(signal) > 0) continue;
    process.once(signal, () => {
      killAll();
      inFlight.clear();
      process.kill(process.pid, signal);
    });
  }
}

/** Kill the CLI and every process it spawned (hyperframes runs its downloader in a child process). */
function terminateTree(child: ChildProcess): void {
  try {
    if (process.platform === 'win32') {
      if (child.pid) {
        spawn('taskkill.exe', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true, stdio: 'ignore' }).on('error', () => child.kill('SIGKILL'));
      } else {
        child.kill('SIGKILL');
      }
    } else if (child.pid) {
      process.kill(-child.pid, 'SIGKILL');
    } else {
      child.kill('SIGKILL');
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ESRCH') child.kill('SIGKILL');
  }
}

/**
 * Find an already-installed managed `chrome-headless-shell` in the shared hyperframes cache without
 * touching the network. Newest version wins; folders for other platforms or without the executable are ignored.
 * Only regular, worker-owned, non-group/other-writable files inside the cache are accepted (see `isTrustedExecutable`).
 */
export async function findCachedChromeHeadlessShell(
  cacheDir: string,
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch,
): Promise<{ executablePath: string; version: string } | undefined> {
  const prefix = headlessShellPlatformPrefix(platform, arch);
  const relative = headlessShellRelativePath(platform, arch);
  if (!prefix || !relative) return undefined;
  const root = path.join(cacheDir, 'chrome-headless-shell');
  let entries: string[];
  try {
    entries = await readdir(root);
  } catch {
    return undefined;
  }
  const versions = entries
    .filter(entry => entry.startsWith(`${prefix}-`))
    .map(entry => entry.slice(prefix.length + 1))
    .filter(version => /^\d+(\.\d+)*$/.test(version))
    .sort(compareVersionsDesc);
  for (const version of versions) {
    const executablePath = path.join(root, `${prefix}-${version}`, ...relative);
    if (await isTrustedExecutable(executablePath, cacheDir)) return { executablePath, version };
  }
  return undefined;
}

/** The source and executable `hyperframes browser ensure` reports (`   Source:  cache` / `   Path:    /abs/...`). */
export function parseEnsuredBrowser(stdout: string): { source?: string; executablePath?: string } {
  const plain = stripVTControlCharacters(stdout);
  const field = (name: string) => plain.match(new RegExp(`^\\s*${name}:\\s+(\\S.*?)\\s*$`, 'm'))?.[1];
  return { source: field('Source'), executablePath: field('Path') };
}

/**
 * Run `hyperframes browser ensure` once in the worker's real HOME so the managed browser lands in the
 * shared cache. hyperframes decides which build it needs and only downloads when that build is missing.
 * Resolves with the CLI's stdout when it exits 0; never inherits worker secrets.
 */
export function runHyperframesBrowserEnsure(options: {
  runtimeRoot: string;
  sourceEnv?: NodeJS.ProcessEnv;
  timeoutMs: number;
}): Promise<string> {
  const sourceEnv = options.sourceEnv ?? process.env;
  const env: Record<string, string> = {
    PATH: nonEmpty(sourceEnv.PATH) ?? '/usr/local/bin:/usr/bin:/bin',
    HOME: nonEmpty(sourceEnv.HOME) ?? os.homedir(),
    HYPERFRAMES_NO_TELEMETRY: '1',
    HYPERFRAMES_NO_UPDATE_CHECK: '1',
    HYPERFRAMES_NO_AUTO_INSTALL: '1',
  };
  const cacheDir = nonEmpty(sourceEnv.HYPERFRAMES_CACHE_DIR);
  if (cacheDir) env.HYPERFRAMES_CACHE_DIR = path.resolve(cacheDir);
  if (process.platform === 'win32') {
    for (const key of ['SystemRoot', 'SYSTEMROOT', 'TEMP', 'TMP', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA']) {
      const value = nonEmpty(sourceEnv[key]);
      if (value) env[key] = value;
    }
  }
  return new Promise<string>((resolve, reject) => {
    const child = spawn(process.execPath, [cliPath(options.runtimeRoot), 'browser', 'ensure'], {
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      detached: process.platform !== 'win32',
    });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const capture = (target: 'stdout' | 'stderr') => (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      if (target === 'stdout') stdout = (stdout + text).slice(-MAX_CAPTURED_OUTPUT_BYTES);
      else stderr = (stderr + text).slice(-MAX_CAPTURED_OUTPUT_BYTES);
    };
    installShutdownHooks();
    inFlight.add(child);
    child.stdout.on('data', capture('stdout'));
    child.stderr.on('data', capture('stderr'));
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      inFlight.delete(child);
      if (error) reject(error);
      else resolve(stdout);
    };
    const timer = setTimeout(() => {
      terminateTree(child);
      finish(new Error(`hyperframes browser ensure timed out after ${options.timeoutMs} ms`));
    }, options.timeoutMs);
    child.on('error', error => finish(new Error(`hyperframes browser ensure failed to start: ${error.message}`)));
    child.on('close', code => {
      if (code === 0) finish();
      else {
        const detail = sanitizeCliOutput((stderr || stdout).trim().split(/\r?\n/).slice(-5).join(' | '));
        finish(new Error(`hyperframes browser ensure exited with code ${code ?? 'null'}: ${detail || 'no output'}`));
      }
    });
  });
}

interface MemoizedResolution {
  promise: Promise<SharedRenderBrowser>;
  /** Set when the resolution ended in `none`; the failure is forgotten after `failureRetryMs`. */
  failedAt?: number;
}

const resolutions = new Map<string, MemoizedResolution>();

/**
 * Resolve the browser render jobs should use, once per worker process:
 * explicit `HYPERFRAMES_BROWSER_PATH` / `PRODUCER_HEADLESS_SHELL_PATH` → one-time `hyperframes browser ensure`
 * (hyperframes picks and, if needed, downloads its managed build into the shared cache) → best-effort lookup of
 * any cached build. The result is shared by every job, so it is never tied to a single job's cancellation.
 * A failure never fails a job: it is remembered briefly, hyperframes keeps its own per-job resolution
 * meanwhile, and the worker logs a warning.
 */
export function resolveSharedRenderBrowser(options: SharedRenderBrowserOptions): Promise<SharedRenderBrowser> {
  const sourceEnv = options.sourceEnv ?? process.env;
  const cacheDir = sharedChromeCacheDir(sourceEnv);
  const configuredPath =
    nonEmpty(sourceEnv.HYPERFRAMES_BROWSER_PATH) ?? nonEmpty(sourceEnv.PRODUCER_HEADLESS_SHELL_PATH) ?? '';
  const key = `${options.runtimeRoot}\0${cacheDir}\0${configuredPath}`;
  const existing = resolutions.get(key);
  if (existing) {
    if (existing.failedAt === undefined || Date.now() - existing.failedAt < (options.failureRetryMs ?? DEFAULT_FAILURE_RETRY_MS)) {
      return existing.promise;
    }
    resolutions.delete(key);
  }
  const entry: MemoizedResolution = { promise: Promise.resolve({ source: 'none', executablePath: undefined, reason: 'pending' }) };
  entry.promise = resolveSharedRenderBrowserUncached({ ...options, sourceEnv, cacheDir }).then(result => {
    if (result.source === 'none') entry.failedAt = Date.now();
    return result;
  });
  resolutions.set(key, entry);
  return entry.promise;
}

async function resolveSharedRenderBrowserUncached(
  options: SharedRenderBrowserOptions & { sourceEnv: NodeJS.ProcessEnv; cacheDir: string },
): Promise<SharedRenderBrowser> {
  const logger = options.logger;
  const configuredPath = nonEmpty(options.sourceEnv.HYPERFRAMES_BROWSER_PATH) ?? nonEmpty(options.sourceEnv.PRODUCER_HEADLESS_SHELL_PATH);
  if (configuredPath) return { source: 'env', executablePath: undefined, configuredPath };

  try {
    const stdout = await runHyperframesBrowserEnsure({
      runtimeRoot: options.runtimeRoot,
      sourceEnv: options.sourceEnv,
      timeoutMs: options.ensureTimeoutMs ?? DEFAULT_ENSURE_TIMEOUT_MS,
    });
    // hyperframes prints the build it settled on. Only a worker-owned regular file inside the shared cache is
    // accepted from that report; anything else falls back to a lookup in the cache hyperframes manages.
    const reported = parseEnsuredBrowser(stdout);
    const fromReport = reported.executablePath && (await isTrustedExecutable(reported.executablePath, options.cacheDir)) ? reported.executablePath : undefined;
    const executablePath = fromReport ?? (await findCachedChromeHeadlessShell(options.cacheDir))?.executablePath;
    if (!executablePath) {
      throw new Error(`hyperframes browser ensure succeeded but reported no usable executable${reported.source ? ` (source: ${sanitizeCliOutput(reported.source)})}` : ''}`);
    }
    logger?.info('Provisioned the shared chrome-headless-shell for render jobs', { executablePath, cacheDir: options.cacheDir });
    return { source: 'ensured', executablePath };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    const cached = await findCachedChromeHeadlessShell(options.cacheDir);
    if (cached) {
      logger?.warn('Could not run hyperframes browser ensure; using a chrome-headless-shell already in the shared worker cache', {
        reason,
        version: cached.version,
        cacheDir: options.cacheDir,
      });
      return { source: 'shared-cache', executablePath: cached.executablePath, version: cached.version };
    }
    logger?.warn(
      'Could not provision a shared render browser; hyperframes will resolve a browser per render job (set HYPERFRAMES_BROWSER_PATH to avoid per-job downloads)',
      { reason, cacheDir: options.cacheDir },
    );
    return { source: 'none', executablePath: undefined, reason };
  }
}

/** Test helper: forget memoized resolutions. */
export function resetSharedRenderBrowserForTests(): void {
  resolutions.clear();
}
