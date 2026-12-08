import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  beginWorkBuddySignIn, getWorkBuddyCredentials, readWorkBuddyCredentials, saveWorkBuddyCredentials,
  type WorkBuddyCredentials,
} from '../../src/services/local-agent/workbuddy-auth.ts';

const credentials: WorkBuddyCredentials = {
  access: 'synthetic-access', refresh: 'synthetic-refresh', expires: Date.now() + 3_600_000,
  uid: 'synthetic-user', domain: 'copilot.tencent.com',
};
const response = (data: Record<string, unknown>) => Response.json({ code: 0, data });

async function fixture(run: (file: string) => Promise<void>) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'openmotion-workbuddy-auth-'));
  try { await run(path.join(root, 'private/account.json')); }
  finally { await rm(root, { recursive: true, force: true }); }
}

describe('WorkBuddy browser authorization', () => {
  it('stores a private account file and uses a fresh access token without network calls', async () => {
    await fixture(async (file) => {
      assert.equal(await readWorkBuddyCredentials(file), null);
      await saveWorkBuddyCredentials(file, credentials);
      assert.equal((await stat(file)).mode & 0o777, 0o600);
      assert.equal((await stat(path.dirname(file))).mode & 0o777, 0o700);
      assert.deepEqual(await getWorkBuddyCredentials(file, async () => { throw new Error('Unexpected refresh'); }), credentials);
    });
  });

  it('refreshes rotating tokens once for concurrent turns and persists the result', async () => {
    await fixture(async (file) => {
      await saveWorkBuddyCredentials(file, { ...credentials, expires: Date.now() - 1 });
      let calls = 0;
      const request: typeof fetch = async (url, init) => {
        calls++;
        assert.equal(String(url), 'https://copilot.tencent.com/v2/plugin/auth/token/refresh');
        assert.equal(new Headers(init?.headers).get('X-Refresh-Token'), 'synthetic-refresh');
        return response({ accessToken: 'new-access', refreshToken: 'new-refresh', expiresIn: 3600, refreshExpiresIn: 86400 });
      };
      const [first, second] = await Promise.all([getWorkBuddyCredentials(file, request), getWorkBuddyCredentials(file, request)]);
      assert.equal(calls, 1);
      assert.deepEqual(first, second);
      assert.equal(first.access, 'new-access');
      assert.equal(first.refresh, 'new-refresh');
      assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), first);
    });
  });

  it('renews before a short-lived refresh token expires and preserves the account on failure', async () => {
    await fixture(async (file) => {
      const expiring = { ...credentials, refreshExpiresAt: Date.now() + 60_000 };
      await saveWorkBuddyCredentials(file, expiring);
      await assert.rejects(getWorkBuddyCredentials(file, async () => Response.json({ code: 401, msg: 'synthetic-refresh must not leak' })), /authorization failed \(401\)/);
      assert.deepEqual(await readWorkBuddyCredentials(file), expiring);
      await saveWorkBuddyCredentials(file, { ...credentials, expires: Date.now() - 1, refreshExpiresAt: Date.now() - 1 });
      await assert.rejects(getWorkBuddyCredentials(file), /authorization has expired/);
    });
  });

  it('completes only the initiating sign-in state and selected account', async () => {
    const routes: string[] = [];
    const request: typeof fetch = async (url, init) => {
      const target = new URL(String(url));
      routes.push(target.pathname);
      assert.equal(target.origin, 'https://copilot.tencent.com');
      assert.equal(init?.redirect, 'error');
      if (target.pathname.endsWith('/state')) return response({ state: 'state/with spaces', authUrl: 'https://www.workbuddy.cn/login?platform=workbuddy' });
      assert.equal(target.searchParams.get('state'), 'state/with spaces');
      if (target.pathname.endsWith('/token')) return response({ accessToken: 'new-access', refreshToken: 'new-refresh', expiresIn: 3600 });
      assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer new-access');
      return response({ uid: 'authorized-user', type: 'personal' });
    };
    const flow = await beginWorkBuddySignIn(request);
    assert.equal(new URL(flow.url).searchParams.get('version'), '5.11.3');
    const account = await flow.complete();
    assert.equal(account.uid, 'authorized-user');
    assert.equal(account.access, 'new-access');
    assert.equal(account.refresh, 'new-refresh');
    assert.deepEqual(routes, ['/v2/plugin/auth/state', '/v2/plugin/auth/token', '/v2/plugin/login/account']);
  });

  it('rejects unrelated login origins and honors cancellation without saving credentials', async () => {
    await assert.rejects(beginWorkBuddySignIn(async () => response({ state: 'state', authUrl: 'https://untrusted.example/login' })), /unrecognized sign-in page/);
    let polls = 0;
    const flow = await beginWorkBuddySignIn(async (_url, init) => {
      if (init?.method === 'POST') return response({ state: 'state', authUrl: 'https://www.workbuddy.cn/login' });
      polls++;
      return Response.json({ code: 11217 });
    });
    const controller = new AbortController();
    controller.abort();
    await assert.rejects(flow.complete(controller.signal), { name: 'AbortError' });
    assert.equal(polls, 1);
  });
});
