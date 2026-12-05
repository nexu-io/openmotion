import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { InMemoryAuthStore } from '../../src/auth/index.ts';
import { revokeOAuthToken } from '../../src/auth/oauth21.ts';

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
