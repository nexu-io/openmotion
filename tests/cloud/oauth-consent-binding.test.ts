import test from 'node:test';
import assert from 'node:assert/strict';
import { Hono } from 'hono';
import {
  InMemoryAuthCache,
  InMemoryAuthStore,
  createAuthRoutes,
  generatePkcePair,
  registerOAuthClient,
  type AuthEnv,
} from '../../src/auth/index.ts';
import { parseConfig } from '../../src/infra/config.ts';

const REDIRECT_URI = 'http://127.0.0.1:53682/callback';

function makeConfig() {
  return parseConfig({
    NODE_ENV: 'test',
    WORKER_ROLE: 'api',
    APP_PUBLIC_ORIGIN: 'https://motion.example.test',
    AUTH_MODE: 'dev',
    MCP_OAUTH_MODE: 'proxy',
    SESSION_SECRET: '0'.repeat(32),
    MODEL_GATEWAY_MODE: 'mock',
    DATABASE_URL: 'postgres://postgres:postgres@127.0.0.1:5432/openmotion',
    REDIS_URL: 'redis://127.0.0.1:6379',
    DEV_PAT: 'om_pat_devlocal_123456789012345678901234',
  });
}

function consentPost(app: Hono<AuthEnv>) {
  return app.request('/oauth/authorize', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: 'unknown-client', response_type: 'code' }).toString(),
  });
}

test('consent POST fails closed when no cache is configured', async () => {
  const app = new Hono<AuthEnv>();
  app.route('/', createAuthRoutes({ config: makeConfig(), store: new InMemoryAuthStore() }));
  const res = await consentPost(app);
  assert.equal(res.status, 503);
});

test('consent POST still requires the consent token when a cache is present', async () => {
  const app = new Hono<AuthEnv>();
  app.route(
    '/',
    createAuthRoutes({ config: makeConfig(), store: new InMemoryAuthStore(), cache: new InMemoryAuthCache() }),
  );
  const res = await consentPost(app);
  assert.equal(res.status, 400);
  const body = (await res.json()) as { error: string; error_description: string };
  assert.equal(body.error, 'invalid_request');
  assert.equal(body.error_description, 'Missing consent_token');
});

test('consent GET fails closed when no cache is configured', async () => {
  const config = makeConfig();
  const store = new InMemoryAuthStore();
  const app = new Hono<AuthEnv>();
  app.route('/', createAuthRoutes({ config, store }));

  const client = await registerOAuthClient(store, {
    client_name: 'Consent probe',
    redirect_uris: [REDIRECT_URI],
  });
  const { codeChallenge } = generatePkcePair();
  const query = new URLSearchParams({
    client_id: client.client_id,
    redirect_uri: REDIRECT_URI,
    response_type: 'code',
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
  });

  const res = await app.request(`/oauth/authorize?${query}`);
  assert.equal(res.status, 503);
});
