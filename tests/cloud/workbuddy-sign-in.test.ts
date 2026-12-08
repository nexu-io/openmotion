import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { describe, it } from 'node:test';
import type { AuthContext } from '../../src/contracts/auth.ts';
import { CloudError } from '../../src/contracts/errors.ts';
import { createLocalAgentRoutes } from '../../src/routes/local-agent.ts';
import type { LocalAgentRunnerService } from '../../src/services/local-agent/index.ts';
import { workBuddyAuthorizationStatus, type WorkBuddyCredentials } from '../../src/services/local-agent/workbuddy-auth.ts';
import { WorkBuddySignInService } from '../../src/services/local-agent/workbuddy-sign-in.ts';

const credentials: WorkBuddyCredentials = {
  access: 'private-access', refresh: 'private-refresh', expires: Date.now() + 3600_000, uid: 'user', domain: 'copilot.tencent.com',
};
function fixture() {
  let resolve!: (credentials: WorkBuddyCredentials) => void;
  let reject!: (error: Error) => void;
  let begins = 0;
  let now = Date.now();
  let signal: AbortSignal | undefined;
  const saved: WorkBuddyCredentials[] = [];
  const completion = new Promise<WorkBuddyCredentials>((yes, no) => { resolve = yes; reject = no; });
  const service = new WorkBuddySignInService({
    now: () => now,
    begin: async () => {
      begins++;
      return { url: 'https://www.workbuddy.cn/login?state=synthetic-state', expiresAt: now + 300_000, complete: async (input) => { signal = input; return completion; } };
    },
    file: '/synthetic/private/auth.json',
    save: async (file, value) => { assert.equal(file, '/synthetic/private/auth.json'); saved.push(value); },
  });
  return { service, saved, resolve, reject, get begins() { return begins; }, get signal() { return signal; }, expire() { now += 300_001; } };
}

describe('WorkBuddy page authorization', () => {
  it('deduplicates concurrent starts, binds state to its owner, and returns no credentials', async () => {
    const f = fixture();
    const [one, two] = await Promise.all([f.service.start('owner'), f.service.start('owner')]);
    assert.deepEqual(one, two);
    assert.equal(f.begins, 1);
    assert.equal(f.service.current('other-user'), null);
    await assert.rejects(f.service.start('other-user'), /in progress/);
    await assert.rejects(f.service.cancel('other-user', one.id), /not found/);
    f.resolve(credentials);
    await setImmediate();
    assert.deepEqual(f.saved, [credentials]);
    assert.equal(f.service.current('owner')?.status, 'connected');
    assert.doesNotMatch(JSON.stringify(f.service.current('owner')), /private-access|private-refresh|uid/);
  });

  it('never saves a late completion after cancellation or expiration', async () => {
    for (const expire of [false, true]) {
      const f = fixture();
      const session = await f.service.start('owner');
      if (expire) f.expire();
      else await f.service.cancel('owner', session.id);
      assert.equal(f.service.current('owner')?.status, expire ? 'expired' : 'cancelled');
      assert.equal(f.signal?.aborted, true);
      f.resolve(credentials);
      await setImmediate();
      assert.deepEqual(f.saved, []);
    }
  });

  it('reports failure without upstream secrets and supports a fresh retry', async () => {
    const f = fixture();
    const one = await f.service.start('owner');
    f.reject(new Error('private-access must never reach the browser'));
    await setImmediate();
    assert.equal(f.service.current('owner')?.status, 'failed');
    assert.doesNotMatch(JSON.stringify(f.service.current('owner')), /private-access/);
    const two = await f.service.start('owner');
    assert.notEqual(one.id, two.id);
    await setImmediate();
    assert.deepEqual(f.saved, []);
    const unavailable = new WorkBuddySignInService({ begin: async () => { throw new Error('upstream secret'); } });
    await assert.rejects(unavailable.start('owner'), (error: Error) => error.message.includes('Try again') && !error.message.includes('secret'));
  });

  it('classifies missing, refreshable and expired credentials without requesting tokens', () => {
    assert.equal(workBuddyAuthorizationStatus(null), 'required');
    assert.equal(workBuddyAuthorizationStatus(credentials), 'connected');
    assert.equal(workBuddyAuthorizationStatus({ ...credentials, expires: Date.now() - 1 }), 'connected');
    assert.equal(workBuddyAuthorizationStatus({ ...credentials, expires: Date.now() - 1, refreshExpiresAt: Date.now() - 1 }), 'expired');
    assert.equal(workBuddyAuthorizationStatus({ ...credentials, expires: Date.now() - 1, refresh: '' }), 'expired');
  });

  it('guards all authorization routes and preserves initiating-user ownership', async () => {
    const f = fixture();
    let enabled = false;
    let installed = true;
    let auth: AuthContext = { workspaceId: 'workspace', userId: 'owner', role: 'owner', scopes: ['projects:read', 'projects:write'], authMode: 'dev', authMethod: 'dev_bypass' };
    const runner = {
      assertEnabled() { if (!enabled) throw new CloudError('FORBIDDEN', 'disabled', { status: 403 }); },
      assertOperator(ctx: AuthContext) {
        if (!enabled) throw new CloudError('FORBIDDEN', 'disabled', { status: 403 });
        if (ctx.authMode !== 'dev') throw new CloudError('FORBIDDEN', 'operator required', { status: 403 });
      },
      getStatus: async () => ({ enabled, defaultProvider: 'workbuddy', providers: [{ id: 'workbuddy', installed }] }),
    } as unknown as LocalAgentRunnerService;
    const routes = createLocalAgentRoutes({ runner, workBuddySignIn: f.service, resolveAuth: () => auth });
    assert.equal((await routes.request('/workbuddy/sign-in', { method: 'POST' })).status, 403);
    assert.equal(f.begins, 0);
    enabled = true;
    auth = { ...auth, role: 'viewer' };
    for (const [url, method] of [['/workbuddy/sign-in', 'GET'], ['/workbuddy/sign-in', 'POST'], ['/workbuddy/sign-in/id/cancel', 'POST']]) {
      assert.equal((await routes.request(url, { method })).status, 403);
    }
    auth = { ...auth, role: 'owner', authMode: 'oidc' };
    assert.equal((await routes.request('/workbuddy/sign-in', { method: 'POST' })).status, 403);
    auth = { ...auth, authMode: 'dev' };
    installed = false;
    assert.equal((await routes.request('/workbuddy/sign-in', { method: 'POST' })).status, 400);
    installed = true;
    const start = await routes.request('/workbuddy/sign-in', { method: 'POST' });
    assert.equal(start.status, 200);
    assert.equal(start.headers.get('cache-control'), 'no-store');
    const session = await start.json() as { id: string };
    const own = await routes.request('/workbuddy/sign-in');
    assert.equal((await own.json() as { id: string }).id, session.id);
    auth = { ...auth, userId: 'other-owner' };
    assert.equal(await (await routes.request('/workbuddy/sign-in')).json(), null);
    assert.equal((await routes.request(`/workbuddy/sign-in/${session.id}/cancel`, { method: 'POST' })).status, 404);
    auth = { ...auth, userId: 'owner' };
    const cancel = await routes.request(`/workbuddy/sign-in/${session.id}/cancel`, { method: 'POST' });
    assert.equal((await cancel.json() as { status: string }).status, 'cancelled');
    f.resolve(credentials);
    await setImmediate();
    assert.deepEqual(f.saved, []);
  });
});
