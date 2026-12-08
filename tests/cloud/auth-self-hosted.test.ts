import assert from 'node:assert/strict';
import { it } from 'node:test';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import {
  InMemoryAuthCache, InMemoryAuthStore, createEphemeralPat, verifyPat, listPats, OidcService,
} from '../../src/auth/index.ts';
import type { AuthContext } from '../../src/contracts/auth.ts';

it('bounds temporary Agent scopes and lifetime, never lists them, and revokes immediately', async () => {
  const store = new InMemoryAuthStore();
  const seeded = store.seedWorkspace({ userId: randomUUID(), workspaceId: randomUUID(), oidcSub: randomUUID() });
  const auth: AuthContext = {
    userId: seeded.user.id, workspaceId: seeded.workspace.id, role: 'owner',
    authMode: 'oidc', authMethod: 'session_cookie', scopes: ['projects:read', 'mcp:tools', 'workspace:admin'],
  };
  const cache = new InMemoryAuthCache();
  const credential = await createEphemeralPat(cache, auth, 600_000);
  const verified = await verifyPat(store, credential.token, { authMode: 'oidc', cache });
  assert.ok(verified);
  assert.deepEqual(verified.scopes, ['projects:read', 'mcp:tools']);
  assert.equal(verified.userId, auth.userId);
  assert.equal(verified.workspaceId, auth.workspaceId);
  assert.deepEqual(await listPats(store, auth), []);
  assert.ok(credential.expiresAt.getTime() <= Date.now() + 600_000);
  await credential.cleanup();
  assert.equal(await verifyPat(store, credential.token, { authMode: 'oidc', cache }), null);
  await assert.rejects(createEphemeralPat(cache, auth, 1_860_001), { code: 'INVALID_ARGUMENT' });
});

it('rejects temporary credentials after their deadline even when the cache has not evicted them', async () => {
  const store = new InMemoryAuthStore();
  const seeded = store.seedWorkspace({});
  const auth: AuthContext = { userId: seeded.user.id, workspaceId: seeded.workspace.id,
    authMode: 'oidc', authMethod: 'session_cookie', role: 'viewer', scopes: ['projects:read', 'projects:write'] };
  const cache = new InMemoryAuthCache();
  const now = Date.now;
  try {
    const issuedAt = now();
    Date.now = () => issuedAt;
    const credential = await createEphemeralPat(cache, auth, 500);
    assert.deepEqual((await verifyPat(store, credential.token, { authMode: 'oidc', cache }))?.scopes, ['projects:read']);
    Date.now = () => issuedAt + 501;
    assert.equal(await verifyPat(store, credential.token, { authMode: 'oidc', cache }), null);
  } finally { Date.now = now; }
});

it('refuses discovery issuer drift before starting an authorization transaction', async () => {
  const oidc = new OidcService({ issuer: 'https://idp.example.test', clientId: 'motion',
    callbackUrl: 'http://127.0.0.1:4173/auth/callback', scopes: 'openid', claimSub: 'sub', claimEmail: 'email', claimName: 'name',
    fetcher: async () => Response.json({ issuer: 'https://other.example.test', authorization_endpoint: 'https://other.example.test/authorize',
      token_endpoint: 'https://other.example.test/token', jwks_uri: 'https://other.example.test/jwks' }),
  }, new InMemoryAuthCache());
  await assert.rejects(oidc.startLogin('/'), /discovery issuer mismatch/);
});

it('never provisions the adopted identity through development bypass', async () => {
  const store = new InMemoryAuthStore();
  const seeded = store.seedWorkspace({ oidcSub: randomUUID() });
  await assert.rejects(store.ensureDevTenant({ userId: seeded.user.id, workspaceId: seeded.workspace.id }), { code: 'FORBIDDEN' });
  assert.equal((await store.findUserById(seeded.user.id))?.oidcSub, seeded.user.oidcSub);
});

it('rejects invalid callback bindings and signed claims without provisioning an identity', async () => {
  const keys = await generateKeyPair('RS256');
  const otherKeys = await generateKeyPair('RS256');
  const jwks = createLocalJWKSet({ keys: [{ ...await exportJWK(keys.publicKey), kid: 'fixture' }] });
  const issuer = 'https://idp.example.test';
  const discovery = { issuer, authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token`, jwks_uri: `${issuer}/jwks` };
  const expectedClaims: Record<string, string> = { issuer: 'iss', audience: 'aud', expired: 'exp', 'not-yet-valid': 'nbf' };
  for (const failure of ['cookie-missing', 'cookie-wrong', 'state-wrong', 'nonce', 'issuer', 'audience', 'expired', 'not-yet-valid', 'signature', 'clock-skew', 'valid']) {
    const store = new InMemoryAuthStore();
    const cache = new InMemoryAuthCache();
    const warnings: Record<string, unknown>[] = [];
    let idToken = '', exchanges = 0;
    const oidc = new OidcService({ issuer, clientId: 'motion', callbackUrl: 'https://motion.example.test/auth/callback',
      scopes: 'openid profile', claimSub: 'sub', claimEmail: 'email', claimName: 'name', discovery, jwks,
      logger: { warn(_message, fields) { warnings.push(fields); } },
      fetcher: async () => { exchanges++; return Response.json({ id_token: idToken }); },
    }, cache);
    const login = await oidc.startLogin('https://evil.example.test/steal');
    const nonce = new URL(login.authorizationUrl).searchParams.get('nonce');
    idToken = await new SignJWT({ sub: 'callback-fixture', name: 'Fixture', nonce: failure === 'nonce' ? 'wrong' : nonce })
      .setProtectedHeader({ alg: 'RS256', kid: 'fixture' }).setIssuedAt()
      .setIssuer(failure === 'issuer' ? 'https://other.example.test' : issuer)
      .setAudience(failure === 'audience' ? 'other-client' : 'motion')
      .setNotBefore(failure === 'not-yet-valid' ? '30 seconds' : failure === 'clock-skew' ? '2 seconds' : '0 seconds')
      .setExpirationTime(failure === 'expired' ? '30 seconds ago' : '5 minutes')
      .sign(failure === 'signature' ? otherKeys.privateKey : keys.privateKey);
    const callback = { code: 'single-use-code', state: failure === 'state-wrong' ? 'wrong' : login.state,
      txCookieValue: failure === 'cookie-missing' ? undefined : failure === 'cookie-wrong' ? 'wrong' : login.txCookieValue };
    if (failure === 'valid' || failure === 'clock-skew') {
      const result = await oidc.completeCallback(store, callback);
      assert.equal(result.returnTo, '/');
      assert.equal(result.membership.user.oidcSub, 'callback-fixture');
      await assert.rejects(oidc.completeCallback(store, callback), { code: 'UNAUTHORIZED' });
      assert.equal(exchanges, 1, 'a replay must not exchange the code again');
    } else {
      await assert.rejects(oidc.completeCallback(store, callback), { code: 'UNAUTHORIZED' });
      assert.equal(await store.findUserByOidcSub('callback-fixture'), null, failure);
      assert(!JSON.stringify(warnings).includes(idToken));
      if (['issuer', 'audience', 'expired', 'not-yet-valid', 'signature'].includes(failure)) {
        assert.equal(warnings.length, 1);
        assert.deepEqual(Object.keys(warnings[0]), failure === 'signature' ? ['code'] : ['code', 'claim']);
        if (failure !== 'signature') assert.equal(warnings[0].claim, expectedClaims[failure]);
      }
    }
  }
});

it('fails closed during discovery, token and JWKS outages and recovers without duplicate identities', async () => {
  const keys = await generateKeyPair('RS256');
  const jwk = { ...await exportJWK(keys.publicKey), kid: 'outage-fixture' };
  let issuer = '', unavailable = '', idToken = '';
  const server = createServer((request, response) => {
    if (request.url === unavailable) { response.writeHead(503).end(); return; }
    if (unavailable === 'jwks-timeout' && request.url === '/jwks') return;
    if (unavailable === 'discovery-timeout' && request.url === '/.well-known/openid-configuration') return;
    if (unavailable === 'token-timeout' && request.url === '/token') return;
    response.setHeader('Content-Type', 'application/json');
    response.end(JSON.stringify(request.url === '/.well-known/openid-configuration'
      ? { issuer, authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token`, jwks_uri: `${issuer}/jwks` }
      : request.url === '/jwks' ? { keys: [jwk] } : { id_token: idToken }));
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  issuer = `http://127.0.0.1:${address.port}`;
  const store = new InMemoryAuthStore();
  let recoveredWorkspaceId: string | undefined;
  const service = () => new OidcService({ issuer, clientId: 'motion', callbackUrl: 'https://motion.example.test/auth/callback',
    scopes: 'openid', claimSub: 'sub', claimEmail: 'email', claimName: 'name' }, new InMemoryAuthCache());
  try {
    unavailable = '/.well-known/openid-configuration';
    await assert.rejects(service().startLogin('/'), /discovery failed/);
    unavailable = 'discovery-timeout';
    const discoveryStarted = Date.now();
    await assert.rejects(service().startLogin('/'), { name: 'TimeoutError' });
    assert(Date.now() - discoveryStarted < 13_000);
    for (const failure of ['/token', 'token-timeout', '/jwks', 'jwks-timeout', 'recovered', 'recovered-again']) {
      unavailable = '';
      const oidc = service();
      const login = await oidc.startLogin('/settings/account');
      idToken = await new SignJWT({ sub: 'outage-user', name: 'Outage fixture', nonce: new URL(login.authorizationUrl).searchParams.get('nonce') })
        .setProtectedHeader({ alg: 'RS256', kid: jwk.kid }).setIssuer(issuer).setAudience('motion')
        .setIssuedAt().setExpirationTime('5 minutes').sign(keys.privateKey);
      unavailable = failure;
      const callback = { code: 'fixture-code', state: login.state, txCookieValue: login.txCookieValue };
      if (failure.startsWith('recovered')) {
        const result = await oidc.completeCallback(store, callback);
        assert.equal(result.isNewUser, failure === 'recovered');
        recoveredWorkspaceId ??= result.membership.workspace.id;
        assert.equal(result.membership.workspace.id, recoveredWorkspaceId);
      } else {
        const started = Date.now();
        await assert.rejects(oidc.completeCallback(store, callback), failure === 'token-timeout'
          ? { name: 'TimeoutError' } : { code: 'UNAUTHORIZED' });
        assert.equal(await store.findUserByOidcSub('outage-user'), null);
        assert(Date.now() - started < (failure === 'token-timeout' ? 18_000 : 8_000), 'provider requests must obey their bounded timeout');
        await assert.rejects(oidc.completeCallback(store, callback), /expired or invalid state/);
      }
    }
    const user = await store.findUserByOidcSub('outage-user');
    assert.ok(user);
    assert.equal((await store.listUserWorkspaces(user.id)).length, 1);
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
