import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Hono } from 'hono';
import {
  InMemoryAuthCache,
  InMemoryAuthStore,
  buildOAuth21Config,
  createAuthRoutes,
  createBrowserSession,
  generatePkcePair,
  type AuthEnv,
} from '../../src/auth/index.ts';
import { parseConfig } from '../../src/infra/config.ts';

const REDIRECT_URI = 'http://127.0.0.1:51234/callback/abc123def456';
const ORIGIN = 'https://motion.example.test';
const RESOURCE = 'https://motion.example.test/mcp';

function makeConfig() {
  return parseConfig({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgres://test:test@127.0.0.1:5432/test',
    REDIS_URL: 'redis://127.0.0.1:6379',
    APP_PUBLIC_ORIGIN: ORIGIN,
    AUTH_MODE: 'oidc',
    SESSION_SECRET: '0'.repeat(32),
    OIDC_ISSUER: 'https://amr-api.example.test/api/auth',
    OIDC_CLIENT_ID: 'openmotion-cloud',
    OIDC_CLIENT_SECRET: 'ephemeral-test-client-secret',
    OPENDESIGN_INTERNAL_API_TOKEN: 'ephemeral-internal-token',
    MODEL_GATEWAY_MODE: 'mock',
  });
}

function createHarness() {
  const config = makeConfig();
  const store = new InMemoryAuthStore();
  const cache = new InMemoryAuthCache();
  const app = new Hono<AuthEnv>();
  app.route('/', createAuthRoutes({ config, store, cache, oauth21: buildOAuth21Config(config) }));
  return { app, store, cache };
}

async function registerClient(app: Hono<AuthEnv>): Promise<string> {
  const response = await app.request('/oauth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.10' },
    body: JSON.stringify({ client_name: 'Codex CLI', redirect_uris: [REDIRECT_URI] }),
  });
  assert.equal(response.status, 201);
  return ((await response.json()) as { client_id: string }).client_id;
}

function authorizeUrl(clientId: string, codeChallenge: string, state: string): string {
  return (
    `/oauth/authorize?client_id=${encodeURIComponent(clientId)}` +
    `&redirect_uri=${encodeURIComponent(REDIRECT_URI)}` +
    `&response_type=code&code_challenge=${encodeURIComponent(codeChallenge)}` +
    `&code_challenge_method=S256&state=${state}` +
    `&resource=${encodeURIComponent(RESOURCE)}`
  );
}

async function readConsentToken(
  app: Hono<AuthEnv>,
  sessionToken: string,
  url: string,
): Promise<string> {
  const response = await app.request(url, { headers: { Cookie: `om_session=${sessionToken}` } });
  assert.equal(response.status, 200);
  const match = (await response.text()).match(/name="consent_token" value="([^"]+)"/);
  assert.ok(match, 'the consent page must render a consent token');
  return match[1];
}

async function approve(
  app: Hono<AuthEnv>,
  sessionToken: string,
  fields: Record<string, string>,
): Promise<Response> {
  return app.request('/oauth/authorize', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Cookie: `om_session=${sessionToken}`,
      Origin: ORIGIN,
    },
    body: new URLSearchParams({ ...fields, response_type: 'code', decision: 'approve' }).toString(),
  });
}

describe('OAuth consent workspace binding', () => {
  it('mints a code for the workspace a multi-workspace user selected on the consent screen', async () => {
    const { app, store } = createHarness();
    const { user, workspace } = store.seedWorkspace({ email: 'multi@example.test', displayName: 'Multi' });
    const second = store.seedWorkspace({
      userId: user.id,
      role: 'admin',
      slug: 'ws-second',
      name: 'Second Workspace',
      email: 'multi@example.test',
      displayName: 'Multi',
    });
    assert.notEqual(second.workspace.id, workspace.id);
    const session = await createBrowserSession(store, { userId: user.id, workspaceId: workspace.id });
    const clientId = await registerClient(app);
    const { codeChallenge } = generatePkcePair();

    const consentToken = await readConsentToken(app, session.token, authorizeUrl(clientId, codeChallenge, 'st-select'));
    const response = await approve(app, session.token, {
      consent_token: consentToken,
      client_id: clientId,
      redirect_uri: REDIRECT_URI,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      state: 'st-select',
      resource: RESOURCE,
      selected_workspace_id: second.workspace.id,
    });

    assert.equal(response.status, 302);
    const callback = new URL(response.headers.get('location')!);
    assert.equal(callback.searchParams.get('error'), null);
    assert.ok(callback.searchParams.get('code'), 'approving a non-default workspace must issue a code');
  });

  it('rejects an approval whose session moved to another workspace without a selection', async () => {
    const { app, store } = createHarness();
    const { user, workspace } = store.seedWorkspace({ email: 'moved@example.test', displayName: 'Moved' });
    const second = store.seedWorkspace({
      userId: user.id,
      role: 'admin',
      slug: 'ws-moved',
      name: 'Moved Workspace',
      email: 'moved@example.test',
      displayName: 'Moved',
    });
    const firstSession = await createBrowserSession(store, { userId: user.id, workspaceId: workspace.id });
    const movedSession = await createBrowserSession(store, { userId: user.id, workspaceId: second.workspace.id });
    const clientId = await registerClient(app);
    const { codeChallenge } = generatePkcePair();

    // The consent screen was rendered for the first workspace, then the session is re-pointed before
    // the form is submitted without a workspace selection.
    const consentToken = await readConsentToken(app, firstSession.token, authorizeUrl(clientId, codeChallenge, 'st-moved'));
    const response = await approve(app, movedSession.token, {
      consent_token: consentToken,
      client_id: clientId,
      redirect_uri: REDIRECT_URI,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      state: 'st-moved',
      resource: RESOURCE,
    });

    assert.equal(response.status, 403);
    const payload = (await response.json()) as { error?: string };
    assert.equal(payload.error, 'access_denied');
  });
});