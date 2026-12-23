import { shellGate } from '../src/shell-gate.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { SPA_ROUTE_PREFIXES } from '../../shared/spa-routes.ts';
import {
  allowCloudPermission, CLOUD_ORIGIN, CLOUD_STUDIO, CloudDocumentTrust, cloudTarget, isCloudDocument, isCloudLogout,
} from '../src/cloud-studio.ts';
import { authorizePrivilegedIpcSender } from '../src/ipc-guard.ts';
import { evaluateNavigationPolicy, evaluateWindowOpenPolicy } from '../src/window-policy.ts';
import { isSafeHistoryNavigationTarget } from '../src/ux-controllers.ts';
import { CapabilityRegistry } from '../src/capability-registry.ts';
import {
  DesktopAuthHandoffManager, parseStudioAuthNavigationUrl, probeDesktopHandoffSupport,
  verifyElectronSessionDelivered,
} from '../src/auth-handoff.ts';

const legacy = 'https://apps.open-design.ai';
const config = {
  channel: 'stable',
  studioOrigin: CLOUD_ORIGIN,
  allowedOrigins: [legacy, CLOUD_ORIGIN],
  windowPolicy: {
    allowedPopupOrigins: [legacy, CLOUD_ORIGIN],
    allowedAuthOrigins: [legacy, CLOUD_ORIGIN],
  },
};

function authorized(url, trustedDocument = true) {
  const mainFrame = { url, parent: null };
  const sender = { id: 1, mainFrame };
  return authorizePrivilegedIpcSender({ sender, senderFrame: mainFrame }, {
    ...config, mainWindow: { webContents: sender }, studioUrl: CLOUD_STUDIO, trustedDocument,
  }).ok;
}

test('only Studio documents survive preload, IPC, navigation, popup and history checks', () => {
  // The merged site is served by OpenGame, whose SPA roots differ from this checkout.
  const mounted = SPA_ROUTE_PREFIXES.filter(path => path !== '/super-agent');
  for (const path of [...mounted, '/plugins', '/plugins/demo', '/short-drama', '/open?type=motion&slug=test-1',
    '/open/?type=game&slug=A_b', '/zh-CN/models/nano-banana-3', '/studios/game/editor/demo']) {
    const url = CLOUD_ORIGIN + '/studio' + path;
    assert.ok(isCloudDocument(url), url);
    assert.ok(authorized(url), url);
    assert.equal(evaluateNavigationPolicy(url, config).action, 'allow');
  }
  for (const url of [
    ...['super-agent', 'open', 'open?type=unknown&slug=a', 'open?type=game&slug=../x',
      'open/x?type=game&slug=ok', 'open?type=motion&slug=' + 'a'.repeat(129),
      'game/preview', 'studios/game/share/id', 'templates/unknown', 'en/models/unknown',
    ].map(path => CLOUD_STUDIO + path),
    CLOUD_ORIGIN, legacy, legacy + '/studio/agent', 'https://other.example/studio/',
    'https://open-design.ai:444/studio/', 'http://open-design.ai/studio/',
    'https://name@open-design.ai/studio/', 'https://open-design.ai.evil.example/studio/',
    ...['/pricing', '/studio-x', '/%73tudio/', '/studio//agent', '/studio/agent/../editor',
      '/studio/%61gent', '/studio/agent%2f', '/studio/agent/%252e%252e', '/studio/auth/login',
      '/studio/auth/callback', '/studio/auth/logout', '/studio/_svc', '/studio/api/assets',
      '/studio/download', '/studio/settings/billing', '/studio/editor/file.html'].map(path => CLOUD_ORIGIN + path),
  ]) {
    assert.equal(isCloudDocument(url), false, url);
    assert.equal(authorized(url), false, url);
    assert.equal(evaluateNavigationPolicy(url, config).action, 'deny', url);
    assert.equal(evaluateWindowOpenPolicy(url, config).action, 'deny', url);
    assert.equal(isSafeHistoryNavigationTarget(url, new Set([CLOUD_ORIGIN])), false, url);
  }
});

test('only a document loaded in Studio can restore IPC after returning to an approved path', () => {
  const trust = new CloudDocumentTrust();
  trust.commit(CLOUD_ORIGIN);
  trust.commit(CLOUD_STUDIO, true);
  assert.equal(authorized(CLOUD_STUDIO, trust.active), false);
  trust.commit(CLOUD_STUDIO);
  trust.commit(CLOUD_STUDIO + 'agent', true);
  assert.ok(trust.active);
  trust.commit(CLOUD_ORIGIN + '/pricing', true);
  assert.equal(trust.active, false);
  trust.commit(CLOUD_STUDIO, true);
  assert.ok(trust.active);
  trust.commit(CLOUD_ORIGIN + '/pricing');
  trust.commit(CLOUD_STUDIO, true);
  assert.equal(trust.active, false);
});

test('only the mounted callback and AMR authorization page are allowed during login', () => {
  const fallback = { ...config, inWindowAuthFallbackActive: true };
  for (const url of [CLOUD_STUDIO + 'auth/callback', 'https://amr-api.open-design.ai/api/auth/oauth2/authorize']) {
    assert.equal(evaluateNavigationPolicy(url, config).action, 'deny');
    assert.equal(evaluateNavigationPolicy(url, fallback).action, 'allow');
    assert.equal(authorized(url), false);
  }
  for (const url of [legacy, CLOUD_ORIGIN, 'https://amr-api.open-design.ai/', CLOUD_STUDIO + 'auth/me']) {
    assert.equal(evaluateNavigationPolicy(url, fallback).action, 'deny');
  }
  // Redirects from a legacy entry can land on the canonical URL without trusting their source.
  assert.equal(evaluateNavigationPolicy(CLOUD_STUDIO, config).action, 'allow');
  const path = '/editor/p1?mode=edit#clip';
  assert.equal(cloudTarget(path), CLOUD_STUDIO + path.slice(1));
  assert.equal(cloudTarget('/studio' + path), cloudTarget(path));
  for (const unsafe of ['//evil.example', '/studio/../', '/auth/login', '/studio/auth/login']) {
    assert.equal(cloudTarget(unsafe), CLOUD_STUDIO);
  }
});

test('mounted handoff exchanges without redirects, verifies the workspace and clears state on logout', async t => {
  const user = { id: 'fixture' };
  const workspaceId = 'ws';
  let focused = false;
  const session = {
    cookies: { flushStore: async () => {} },
    fetch: async url => {
      assert.equal(url, CLOUD_STUDIO + 'auth/me');
      return { ok: true, json: async () => ({ authenticated: true, user, activeWorkspaceId: workspaceId }) };
    },
  };
  const manager = new DesktopAuthHandoffManager({
    studioOrigin: CLOUD_STUDIO,
    openExternal: () => {},
    exchangeFetch: async (url, init) => {
      assert.equal(url, CLOUD_STUDIO + 'auth/desktop/exchange');
      assert.equal(init.headers.origin, CLOUD_ORIGIN);
      assert.equal(init.redirect, 'error');
      return { ok: true, status: 200, json: async () => ({ ok: true, user, workspaceId }) };
    },
    verifySessionDelivered: context => verifyElectronSessionDelivered(
      () => ({ isDestroyed: () => false, webContents: { session } }), context,
    ),
    onFocusMainWindow: () => { focused = true; },
  });
  t.after(() => manager.dispose());
  let probe;
  await probeDesktopHandoffSupport(CLOUD_STUDIO, async url => { probe = url; return { status: 400 }; });
  assert.equal(probe, CLOUD_STUDIO + 'auth/desktop/start');
  const fallback = manager.openInWindowFallback({ returnPath: '/settings' });
  assert.deepEqual(parseStudioAuthNavigationUrl(fallback, CLOUD_STUDIO), {
    returnPath: '/studio/settings', switchAccount: false,
  });
  assert.equal(parseStudioAuthNavigationUrl(CLOUD_ORIGIN + '/auth/login', CLOUD_STUDIO), null);
  const attempt = await manager.startLogin();
  assert.equal(new URL(attempt.startUrl).pathname, '/studio/auth/desktop/start');
  const callback = new URL(attempt.redirectUri);
  callback.searchParams.set('state', attempt.state);
  callback.searchParams.set('code', 'fixture');
  assert.equal((await fetch(callback)).status, 200);
  assert.equal((await attempt.completion).status, 'authenticated');
  assert.ok(focused);
  const logout = { method: 'POST', url: CLOUD_STUDIO + 'auth/logout', statusCode: 200 };
  assert.equal(isCloudLogout({ ...logout, statusCode: 403 }), false);
  assert.equal(isCloudLogout({ ...logout, url: CLOUD_ORIGIN + '/auth/logout' }), false);
  assert.ok(isCloudLogout(logout));
  manager.resetAfterLogout();
  assert.deepEqual(manager.getState(), { status: 'idle' });
});

test('cloud registry denies local calls and events even when modules are registered', async () => {
  const messages = [];
  const registry = new CapabilityRegistry({ cloudOnly: true, sinks: [message => messages.push(message)] });
  for (const name of ['preferences', 'diagnostics', 'signedConfig', 'telemetry', 'updater',
    'atom.exec', 'atom.config', 'atom.credential', 'atom.installComponent', 'atom.detect', 'window', 'account']) {
    registry.register({ name, status: 'available', version: '1.0.0', methods: {
      set: { handler: () => assert.fail() }, close: { handler: () => ({ ok: true }) },
    } });
    assert.equal((await registry.invoke(name, 'set', {})).error.code, 'UNSUPPORTED');
    registry.emit(name, 'state', {});
  }
  assert.deepEqual(registry.listCapabilities().map(c => c.name), ['window', 'account']);
  assert.deepEqual(messages.map(m => m.capability), ['window', 'account']);
});

test('desktop keeps the loopback listener open through the ten-minute web login window', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
  const manager = new DesktopAuthHandoffManager({
    studioOrigin: CLOUD_STUDIO,
    openExternal: () => {},
    exchangeFetch: async () => ({
      ok: true, status: 200,
      json: async () => ({ ok: true, user: { id: 'fixture' }, workspaceId: 'ws' }),
    }),
  });
  t.after(() => manager.dispose());

  const attempt = await manager.startLogin();
  // Reserve a little time for browser redirects after the web flow finishes.
  t.mock.timers.tick(10 * 60_000 + 5_000);
  assert.equal(manager.getState().status, 'pending');
  const callback = new URL(attempt.redirectUri);
  callback.searchParams.set('state', attempt.state);
  callback.searchParams.set('code', 'fixture');
  assert.equal((await fetch(callback)).status, 200);
  assert.equal((await attempt.completion).status, 'authenticated');

  const canceled = await manager.startLogin();
  t.mock.timers.tick(6 * 60_000);
  manager.cancelLogin();
  assert.equal((await canceled.completion).status, 'canceled');

  const expired = await manager.startLogin();
  t.mock.timers.tick(11 * 60_000);
  assert.equal(manager.getState().errorCode, 'TIMEOUT');
  assert.equal((await expired.completion).status, 'error');
});

test('encoded provider and model identifiers stay within one literal model parameter', () => {
  for (const id of ['fal%3Afal-ai%2Fsuno%2Fv4', 'fal-ai%2Fwan%2Fv2.2', 'fal:wan.v2']) {
    const url = CLOUD_STUDIO + 'models/' + id;
    assert.ok(authorized(url));
    assert.equal(cloudTarget('/models/' + id), url);
    assert.equal(evaluateNavigationPolicy(url, config).action, 'allow');
  }
  for (const path of ['%6dodels/test', 'models/%2fabc', 'models/x%2F..%2Fy', 'models/a%252Fb',
    'models/x%5cy', 'models/a%00b', 'models/%2e%2e/agent', 'models/a%2f', 'models/a%2Fb/c']) {
    assert.equal(isCloudDocument(CLOUD_STUDIO + path), false, path);
  }
});

test('only trusted Studio main documents can copy text and enter fullscreen', () => {
  const details = { isMainFrame: true, requestingUrl: CLOUD_STUDIO };
  for (const permission of ['clipboard-sanitized-write', 'fullscreen']) {
    assert.ok(allowCloudPermission(permission, details, CLOUD_STUDIO + 'plugins'));
    assert.ok(!allowCloudPermission(permission, { ...details, isMainFrame: false }, CLOUD_STUDIO));
    assert.ok(!allowCloudPermission(permission, { ...details, requestingUrl: CLOUD_ORIGIN }, CLOUD_STUDIO));
    assert.ok(!allowCloudPermission(permission, details, CLOUD_ORIGIN));
  }
  for (const permission of ['clipboard-read', 'notifications', 'media', 'geolocation', 'usb']) {
    assert.ok(!allowCloudPermission(permission, details, CLOUD_STUDIO));
  }
});

test('mandatory shell UI supersedes pending login and keeps recovery available', () => {
  const state = { mandatory: true, currentVersion: '0.2.2', minRequiredVersion: '0.2.3', downloadUrl: CLOUD_ORIGIN };
  for (const status of ['idle', 'error', 'up-to-date', 'downloaded']) {
    const gate = shellGate({ ...state, status, availableVersion: '0.2.2' }, true, false);
    assert.deepEqual(Object.keys(gate.buttons), ['retry', 'download', 'quit']);
  }
  for (const status of ['checking', 'available', 'downloading', 'unsupported']) {
    assert.deepEqual(Object.keys(shellGate({ ...state, status }, false, true).buttons), ['download', 'quit']);
  }
  const ready = { ...state, status: 'downloaded', availableVersion: '0.2.3' };
  assert.deepEqual(Object.keys(shellGate(ready, false, false).buttons), ['install', 'download', 'quit']);
  assert.match(shellGate(ready, false, false, true).detail, /failed/);
  assert.deepEqual(Object.keys(shellGate({ mandatory: false }, true, false).buttons), ['cancel']);
  assert.equal(shellGate({ mandatory: false }, false, false), null);
});
