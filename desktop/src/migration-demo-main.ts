/**
 * Standalone, disposable demo entry. Never referenced by the stable desktop
 * bundle or release workflows. No updater, protocol registration or credentials
 * from the previous client.
 */
import { app, BrowserWindow, dialog, shell } from 'electron';
import { randomUUID } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DesktopAuthHandoffManager, verifyElectronSessionDelivered } from './auth-handoff.ts';
import { applyMigrationPreferences, parseMigrationPreferences, type MigrationPreferences } from './migration-demo-preferences.ts';

declare const __MIGRATION_DEMO_UI_CSS__: string;
const origin = 'http://127.0.0.1:4173';
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const arg = (name: string) => process.argv.find(value => value.startsWith('--' + name + '='))?.slice(name.length + 3);
const jobId = arg('migration-demo-job') ?? '';
const phase = arg('migration-demo-phase') ?? 'activate';
const rawProfile = arg('migration-demo-user-data') ?? '';
const rawReceipt = arg('migration-demo-receipt') ?? '';
const mockBrowser = process.env.MOTION_MIGRATION_DEMO_AUTH === 'mock';

function isolatedProfile() {
  if (process.env.MOTION_MIGRATION_DEMO !== '1' || process.platform !== 'darwin' ||
    process.arch !== 'arm64' || !uuid.test(jobId) || !['pair', 'activate'].includes(phase) ||
    arg('studio-url') !== origin || !path.isAbsolute(rawProfile) || !path.isAbsolute(rawReceipt)) {
    throw new Error('An explicit local migration demo invocation is required.');
  }
  const profile = realpathSync(rawProfile);
  if (path.dirname(profile) !== realpathSync(os.tmpdir()) ||
    !path.basename(profile).startsWith('openmotion-migration-demo-') ||
    lstatSync(rawProfile).isSymbolicLink() || path.dirname(rawReceipt) !== rawProfile ||
    !['receipt.json', 'migration-receipt.json'].includes(path.basename(rawReceipt))) {
    throw new Error('A fresh disposable profile and direct receipt path are required.');
  }
  if (phase === 'activate' && existsSync(rawReceipt)) throw new Error('Use a new readiness receipt path.');
  const marker = path.join(profile, '.migration-demo-job');
  if (existsSync(marker)) {
    if (lstatSync(marker).isSymbolicLink() || readFileSync(marker, 'utf8') !== jobId) throw new Error('Profile belongs to a different job.');
  } else {
    if (readdirSync(profile).length !== 0) throw new Error('Demo profile must be empty.');
    writeFileSync(marker, jobId, { mode: 0o600, flag: 'wx' });
  }
  return profile;
}

let profile: string;
let migratedPreferences: MigrationPreferences | undefined;
try {
  migratedPreferences = parseMigrationPreferences(process.env.MOTION_MIGRATION_DEMO_PREFERENCES);
  profile = isolatedProfile();
} catch {
  // No application data path may be touched on a rejected invocation.
  process.exit(1);
}
// The fixture must not read existing Chromium keychain encryption material.
app.commandLine.appendSwitch('use-mock-keychain');
app.setName('OpenDesign Migration Demo');
app.setPath('userData', profile);
const sessionData = path.join(profile, 'session');
mkdirSync(sessionData, { recursive: true, mode: 0o700 });
if (lstatSync(sessionData).isSymbolicLink() || realpathSync(sessionData) !== sessionData) process.exit(1);
app.setPath('sessionData', sessionData);
if (!app.requestSingleInstanceLock()) process.exit(1);

interface Identity { authenticated: boolean; authMethod: string; user: { id: string; displayName: string }; activeWorkspaceId: string }
interface MigrationResult {
  jobId: string; state: 'pairing' | 'confirmed' | 'ready' | 'canceled';
  userId?: string; workspaceId?: string; manifestHash: string;
  projects: { sourceProjectId: string; title: string; state: string; projectId?: string }[];
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);
}

async function showMigrationResult(kind: 'success' | 'skipped' | 'canceled', titles: string[], studio?: BrowserWindow) {
  const resultWindow = new BrowserWindow({
    width: 560, height: 500, minWidth: 480, minHeight: 480, show: false,
    title: 'Migration result (local demo)',
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, partition: 'migration-result' },
  });
  const title = kind === 'success' ? 'Migration complete' :
    kind === 'skipped' ? 'Upgrade complete — upload skipped' : 'Still using the old version';
  const detail = kind === 'success' ? 'Your selected projects are available in your cloud workspace.' :
    kind === 'skipped' ? 'No project files were uploaded.' :
    'Next could not verify the migration or sign-in.';
  const action = origin + '/migration-demo-continue';
  const safeTitles = titles.map(t => '<li>' + escapeHtml(t) + '</li>').join('');
  resultWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  resultWindow.webContents.on('will-navigate', (event, url) => {
    event.preventDefault();
    if (url === action) resultWindow.close();
  });
  resultWindow.on('closed', () => {
    if (studio && !studio.isDestroyed()) studio.show();
    else app.exit(1);
  });
  // Isolated renderer: only static text, shared product CSS and a single
  // navigation intercepted by main. No bridge or application session.
  const theme = mockBrowser && ['light', 'dark'].includes(process.env.MOTION_MIGRATION_DEMO_THEME ?? '')
    ? ' data-theme="' + process.env.MOTION_MIGRATION_DEMO_THEME + '"' : '';
  const html = `<!doctype html><html lang="en" data-motion-ui${theme}>
    <head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:;">
    <style>${__MIGRATION_DEMO_UI_CSS__}</style>
    <style>
      main { max-width: 34rem; margin: auto; padding: var(--motion-space-32); min-height: 100dvh; display: flex; flex-direction: column; justify-content: center; gap: var(--motion-space-16); }
      h1 { font-size: var(--motion-text-section); font-weight: var(--motion-weight-semibold); }
      small, .secondary { color: var(--motion-muted); }
      ul { margin: 0; padding-inline-start: var(--motion-space-5); }
      .ui-button { align-self: flex-start; text-decoration: none; }
    </style></head><body><main><small>OpenDesign · Local migration demo</small>
    <h1>${title}</h1><p>${detail}</p>
    ${safeTitles ? '<ul>' + safeTitles + '</ul>' : ''}
    <p class="secondary">Your local originals stay in the old client backup.</p>
    <a class="ui-button ui-button--primary" href="${action}">${studio ? 'Go to Studio' : 'Close'}</a>
    </main></body></html>`;
  await resultWindow.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  resultWindow.show();
  if (mockBrowser && process.env.MOTION_MIGRATION_DEMO_CAPTURE === '1') {
    // An exact synthetic result document allows headless visual evidence when
    // the physical display is locked. No user profiles or screen capture.
    try {
      writeFileSync(path.join(profile, 'migration-result.html'), html, { mode: 0o600, flag: 'wx' });
    } catch { /* Optional evidence must not prevent activation. */ }
  }
}

async function run() {
  const win = new BrowserWindow({
    width: 1120, height: 760, show: false,
    title: 'OpenDesign Migration Demo',
    webPreferences: { sandbox: true, nodeIntegration: false, contextIsolation: true, partition: 'persist:migration-demo' },
  });
  const session = win.webContents.session;
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, url) => {
    if (new URL(url).origin !== origin) event.preventDefault();
  });
  session.webRequest.onBeforeRequest((details, callback) => {
    const url = new URL(details.url);
    callback({ cancel: !['data:', 'blob:', 'about:'].includes(url.protocol) &&
      !(url.protocol === 'http:' && url.hostname === '127.0.0.1') });
  });
  const request = async <T>(route: string, method = 'GET'): Promise<T> => {
    const response = await session.fetch(origin + route, {
      method, credentials: 'include', redirect: 'error',
      headers: { Origin: origin }, signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error('Local demo request failed.');
    return response.json() as Promise<T>;
  };
  const getIdentity = () => request<Identity>('/auth/me');
  const manager = new DesktopAuthHandoffManager({
    studioOrigin: origin,
    openExternal: async url => {
      if (new URL(url).origin !== origin) throw new Error('Unexpected auth origin.');
      if (!mockBrowser) { await shell.openExternal(url); return; }
      // Automation only: exercise the actual local /start redirect and loopback
      // callback without opening the machine's real browser profile.
      const response = await fetch(url, { redirect: 'manual' });
      const redirect = new URL(response.headers.get('location') ?? '');
      if (response.status !== 302 || redirect.protocol !== 'http:' ||
        redirect.hostname !== '127.0.0.1' || redirect.username || redirect.password) {
        throw new Error('Unexpected mock browser response.');
      }
      // The callback awaits exchange, so don't block the manager's start call.
      void fetch(redirect, { redirect: 'manual' }).catch(() => {});
    },
    exchangeFetch: (url, init) => session.fetch(url, init),
    verifySessionDelivered: context => verifyElectronSessionDelivered(() => win, context),
  });
  let identity = await getIdentity().catch(() => null);
  if (identity?.authMethod !== 'session_cookie') {
    const login = await manager.startLogin();
    const completed = await login.completion;
    if (completed.status !== 'authenticated') throw new Error('Next sign-in did not complete.');
    identity = await getIdentity();
  }
  if (identity.authMethod !== 'session_cookie' || !identity.authenticated) throw new Error('Next session not established.');
  const route = '/motion-api/migration-demo/' + jobId;
  let result = await request<MigrationResult>(route + '/result');
  if (result.state === 'pairing') {
    if (phase !== 'pair') throw new Error('Pair the migration before activation.');
    const choice = mockBrowser ? { response: 0 } : await dialog.showMessageBox({
      type: 'question', title: 'Confirm Next account',
      message: 'Connect this migration to your cloud account?',
      detail: identity.user.displayName + '\nWorkspace: ' + identity.activeWorkspaceId +
        '\n' + result.projects.length + ' selected project(s)\n' +
        result.projects.map(p => p.title).join('\n') +
        '\n\nThe old client controls whether project files are uploaded.',
      buttons: ['Connect', 'Continue using old version'], defaultId: 0, cancelId: 1,
    });
    if (choice.response !== 0) throw new Error('Account confirmation canceled.');
    result = await request<MigrationResult>(route + '/confirm', 'POST');
  }
  if (result.userId !== identity.user.id || result.workspaceId !== identity.activeWorkspaceId) {
    throw new Error('Migration target does not match Next account.');
  }
  if (phase === 'pair') {
    if (result.state !== 'confirmed' && result.state !== 'ready') throw new Error('Migration was canceled.');
    await session.cookies.flushStore();
    app.quit();
    return;
  }
  if (result.state !== 'ready' || result.projects.some(p => p.state !== 'imported' || !p.projectId)) {
    throw new Error('Selected cloud copies are not ready.');
  }
  for (const p of result.projects) {
    const project = await request<{ trashed: boolean }>('/motion-api/projects/' + encodeURIComponent(p.projectId!));
    if (project.trashed !== false) throw new Error('The migrated copy is not available.');
  }
  let httpStatus = 0;
  win.webContents.on('did-navigate', (_event, url, code) => {
    httpStatus = new URL(url).origin === origin ? code : 0;
  });
  await win.loadURL(origin);
  if (httpStatus !== 200) throw new Error('Studio did not load successfully.');
  if (migratedPreferences !== undefined) {
    await applyMigrationPreferences(win, origin, profile, jobId, migratedPreferences, () => {
      if (httpStatus !== 200) throw new Error('Studio preference reload failed.');
    });
  }
  const verified = await getIdentity();
  result = await request<MigrationResult>(route + '/result');
  if (verified.authMethod !== 'session_cookie' || verified.user.id !== identity.user.id ||
      verified.activeWorkspaceId !== identity.activeWorkspaceId || result.state !== 'ready') {
    throw new Error('Next session or migration changed during startup.');
  }
  await showMigrationResult(result.projects.length ? 'success' : 'skipped', result.projects.map(p => p.title), win);
  const receipt = path.join(profile, path.basename(rawReceipt));
  if (existsSync(receipt)) throw new Error('Activation requires a fresh readiness receipt path.');
  const temporary = receipt + '.' + randomUUID() + '.tmp';
  writeFileSync(temporary, JSON.stringify({
    jobId, state: 'ready', userId: identity.user.id, workspaceId: identity.activeWorkspaceId,
    projects: result.projects.map(p => ({ sourceProjectId: p.sourceProjectId, projectId: p.projectId })),
  }), { mode: 0o600, flag: 'wx' });
  renameSync(temporary, receipt);
}

app.on('window-all-closed', () => app.quit());
void app.whenReady().then(run).catch(async () => {
  await showMigrationResult('canceled', []).catch(() => app.exit(1));
});
