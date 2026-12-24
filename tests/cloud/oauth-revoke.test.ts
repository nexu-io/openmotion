import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Hono } from 'hono';
import {
  InMemoryAuthStore,
  createAuthRoutes,
  registerOAuthClient,
  type AuthEnv,
} from '../../src/auth/index.ts';
import { revokeOAuthToken } from '../../src/auth/oauth21.ts';
import { parseConfig } from '../../src/infra/config.ts';

const sha = (value: string) => createHash('sha256').update(value).digest('hex');

async function seededStore() {
  const store = new InMemoryAuthStore();
  const future = new Date(Date.now() + 3_600_000);
  await store.createOAuthToken({
    clientId: 'client-a',
    userId: 'user-1',
    workspaceId: 'ws-1',
    accessTokenHash: sha('access-a'),
    refreshTokenHash: sha('refresh-a'),
    scope: 'projects:read',
    resource: null,
    accessExpiresAt: future,
    refreshExpiresAt: future,
  });
  return store;
}

test('revokes an access token when the caller is its owning client', async () => {
  const store = await seededStore();
  await revokeOAuthToken(store, 'access-a', 'client-a');
  assert.equal(await store.findActiveOAuthTokenByAccessHash(sha('access-a')), null);
});

test('revokes via the refresh token for the owning client', async () => {
  const store = await seededStore();
  await revokeOAuthToken(store, 'refresh-a', 'client-a');
  assert.equal(await store.findActiveOAuthTokenByAccessHash(sha('access-a')), null);
});

test('does not revoke a token that belongs to a different client', async () => {
  const store = await seededStore();
  await revokeOAuthToken(store, 'access-a', 'client-b');
  assert.ok(await store.findActiveOAuthTokenByAccessHash(sha('access-a')));
});

test('leaves an unknown token untouched for an authenticated client', async () => {
  const store = await seededStore();
  await revokeOAuthToken(store, 'not-a-real-token', 'client-a');
  assert.ok(await store.findActiveOAuthTokenByAccessHash(sha('access-a')));
});

test('revokes an expired access token for its owning client so its live refresh token dies too', async () => {
  const store = new InMemoryAuthStore();
  const past = new Date(Date.now() - 3_600_000);
  const future = new Date(Date.now() + 86_400_000);
  await store.createOAuthToken({
    clientId: 'client-a',
    userId: 'user-1',
    workspaceId: 'ws-1',
    accessTokenHash: sha('expired-access'),
    refreshTokenHash: sha('live-refresh'),
    scope: 'projects:read',
    resource: null,
    accessExpiresAt: past,
    refreshExpiresAt: future,
  });

  await revokeOAuthToken(store, 'expired-access', 'client-a');

  assert.ok((await store.findOAuthTokenByAccessHash(sha('expired-access')))?.revokedAt);
  assert.equal(await store.findActiveOAuthTokenByRefreshHash(sha('live-refresh')), null);
});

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

function revokeRequest(app: Hono<AuthEnv>, fields: Record<string, string>) {
  return app.request('/oauth/revoke', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(fields).toString(),
  });
}

test('the revoke route rejects a missing, unknown or unauthenticated client', async () => {
  const store = new InMemoryAuthStore();
  const app = new Hono<AuthEnv>();
  app.route('/', createAuthRoutes({ config: makeConfig(), store }));

  assert.equal((await revokeRequest(app, { token: 'x' })).status, 401);
  assert.equal((await revokeRequest(app, { token: 'x', client_id: 'om_client_unknown' })).status, 401);

  const confidential = await registerOAuthClient(store, {
    client_name: 'Confidential probe',
    redirect_uris: ['http://127.0.0.1:53682/callback'],
    token_endpoint_auth_method: 'client_secret_post',
  });
  assert.equal(
    (await revokeRequest(app, { token: 'x', client_id: confidential.client_id, client_secret: 'wrong-secret' }))
      .status,
    401,
  );
  assert.equal(
    (await revokeRequest(app, {
      token: 'x',
      client_id: confidential.client_id,
      client_secret: confidential.client_secret!,
    })).status,
    200,
  );
});
