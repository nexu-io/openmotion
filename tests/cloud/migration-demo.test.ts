import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { migrationDemoEnabled } from '../../src/routes/migration-demo.ts';
import { parseConfig } from '../../src/infra/config.ts';
import { buildProjectZip } from '../../src/services/project-archive-service.ts';

// Byte-identical catalogue from the old demo tests. All excluded values are
// inert markers, not credential material or real user paths.
const classification = JSON.parse(readFileSync(new URL('./fixtures/migration-demo/data-classification.json', import.meta.url), 'utf8')) as {
  selected: { sourceProjectId: string; title: string; archive: Record<string, string> };
  excluded: { id: string; path: string; content: string }[];
  otherProjects: string[];
  pendingAcceptance: { id: string; side: string; reason: string }[];
};
const origin = 'http://127.0.0.1:4173';
const base = origin + '/motion-api/migration-demo';
const hash = (v: string | Buffer) => createHash('sha256').update(v).digest('hex');

test('migration demo requires explicit local mock-only configuration', () => {
  const config = parseConfig({
    NODE_ENV: 'development', AUTH_MODE: 'dev', MODEL_GATEWAY_MODE: 'mock',
    BIND_HOST: '127.0.0.1', APP_PUBLIC_ORIGIN: origin, PORT: '4173',
    DATABASE_URL: 'postgresql://localhost/demo', REDIS_URL: 'redis://localhost',
    S3_ENDPOINT: 'http://127.0.0.1:9000', S3_BUCKET: 'migration-demo',
  });
  assert.equal(migrationDemoEnabled(config, {}), false);
  const env = { MOTION_MIGRATION_DEMO: '1' };
  assert.equal(migrationDemoEnabled(config, env), true);
  for (const changed of [
    { NODE_ENV: 'production' }, { BIND_HOST: '0.0.0.0' },
    { AUTH_MODE: 'oidc' }, { MODEL_GATEWAY_MODE: 'opendesign' },
    { APP_PUBLIC_ORIGIN: 'https://example.test' },
  ] as const) assert.equal(migrationDemoEnabled({ ...config, ...changed }, env), false);
});

test('local migration pairing, PKCE session, ticket scope, ledger and safe revocation', {
  skip: process.env.RUN_MIGRATION_DEMO_E2E !== '1',
}, async () => {
  // The opt-in stack must have a disposable database, object store and dev identity.
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const state = randomUUID();
  const redirect = 'http://127.0.0.1:53123/auth/callback';
  const params = new URLSearchParams({ code_challenge: challenge, code_challenge_method: 'S256', redirect_uri: redirect, state });
  const started = await fetch(origin + '/auth/desktop/start?' + params, { redirect: 'manual' });
  assert.equal(started.status, 302);
  const callback = new URL(started.headers.get('location')!);
  assert.equal(callback.searchParams.get('state'), state);
  const exchanged = await fetch(origin + '/auth/desktop/exchange', {
    method: 'POST', headers: { 'content-type': 'application/json', origin },
    body: JSON.stringify({ code: callback.searchParams.get('code'), codeVerifier: verifier, redirectUri: redirect }),
  });
  assert.equal(exchanged.status, 200);
  const cookie = exchanged.headers.getSetCookie().find(v => v.startsWith('om_session='))!.split(';')[0];
  const identity = await (await fetch(origin + '/auth/me', { headers: { cookie } })).json();
  assert.equal(identity.authMethod, 'session_cookie');
  const headers = { 'content-type': 'application/json', origin };
  const oversized = await fetch(base + '/begin', {
    method: 'POST', headers, body: JSON.stringify({ oversized: 'x'.repeat(70_000) }),
  });
  assert.equal(oversized.status, 413);
  async function assertTrashed(projectId: string, trashed: boolean) {
    const res = await fetch(origin + '/motion-api/projects/' + projectId, { headers: { cookie } });
    assert.equal(res.status, 200);
    assert.equal((await res.json()).trashed, trashed);
  }
  async function post(route: string, body: unknown, expected = 200, session = false) {
    const response = await fetch(base + route, { method: 'POST',
      headers: { ...headers, ...(session ? { cookie } : {}) }, body: JSON.stringify(body) });
    assert.equal(response.status, expected, route);
    return response.json();
  }
  const zip = buildProjectZip(new Map(Object.entries(classification.selected.archive).map(
    ([name, contents]) => [name, Buffer.from(contents)],
  )));
  const sourceInstallation = randomUUID();
  const projects = [{
    sourceProjectId: classification.selected.sourceProjectId,
    title: classification.selected.title,
    archiveSha256: hash(zip), bytes: zip.length,
  }];
  const proof = { verifier };
  async function begin(selected = projects, installation = sourceInstallation) {
    const jobId = randomUUID();
    const body = { jobId, sourceInstallation: installation, pairingChallenge: hash(verifier),
      manifestHash: hash(JSON.stringify(selected)), projects: selected };
    await post('/begin', body);
    await post('/begin', body);
    await post('/' + jobId + '/confirm', {}, 403);
    const spoofed = await fetch(base + '/' + jobId + '/confirm', {
      method: 'POST', headers: { ...headers, 'x-migration-demo-mock': '1' }, body: '{}',
    });
    assert.equal(spoofed.status, 403);
    await post('/' + jobId + '/confirm', {}, 200, true);
    return '/' + jobId;
  }
  // Reject extra local metadata at the manifest boundary; no local profiles
  // or absolute paths are an allowed part of the request contract.
  await post('/begin', {
    jobId: randomUUID(), sourceInstallation, pairingChallenge: hash(verifier),
    manifestHash: hash(JSON.stringify(projects)), projects,
    localMetadata: classification.excluded[0].content,
  }, 400);
  const additionalProjectMetadata = [{ ...projects[0], localMetadata: classification.excluded[0].content }];
  await post('/begin', {
    jobId: randomUUID(), sourceInstallation, pairingChallenge: hash(verifier),
    manifestHash: hash(JSON.stringify(additionalProjectMetadata)), projects: additionalProjectMetadata,
  }, 400);
  const first = await begin();
  await post(first + '/status', { verifier: randomBytes(32).toString('base64url') }, 403);
  for (const id of classification.otherProjects) {
    await post(first + '/ticket', { ...proof, sourceProjectId: id }, 403);
  }
  await post(first + '/finalize', proof, 409);
  const sourceProjectId = projects[0].sourceProjectId;
  const ticketBody = { ...proof, sourceProjectId };
  const upload = async (ticket: string, data: Buffer, expected: number) => {
    const response = await fetch(base + first + '/upload/' + sourceProjectId, {
      method: 'PUT', headers: { authorization: 'Bearer ' + ticket, 'content-type': 'application/zip' },
      body: new Uint8Array(data),
    });
    assert.equal(response.status, expected);
    return response.json();
  };
  // T01: measure the actual ticket expiry on a separate pending job. No
  // database clock mutation, no shared fixture reuse, no network outside loopback.
  const expiringJob = process.env.RUN_MIGRATION_DEMO_EXPIRY === '1' ? await begin(projects, randomUUID()) : undefined;
  const expiringTicket = expiringJob ? await post(expiringJob + '/ticket', ticketBody) : undefined;
  const issued = await post(first + '/ticket', ticketBody);
  const ttl = Date.parse(issued.expiresAt) - Date.now();
  assert.ok(ttl > 0 && ttl <= 120_000);
  let ticket = issued.ticket;
  await upload(ticket, Buffer.from('different'), 400);
  await upload(ticket, zip, 403);
  ticket = (await post(first + '/ticket', ticketBody)).ticket;
  const imported = await upload(ticket, zip, 200);
  await upload(ticket, zip, 403);
  // X02/U01: verify the actual persisted cloud file list, not just the
  // acknowledgement. The same standalone composition is exported by old.
  async function assertOnlySelectedFile(projectId: string) {
    const listing = await fetch(origin + '/api/projects/' + projectId + '/files', { headers: { cookie } });
    assert.equal(listing.status, 200);
    const { files } = await listing.json();
    assert.deepEqual(files.map((file: { path: string }) => file.path).sort(), Object.keys(classification.selected.archive).sort());
    for (const [name, contents] of Object.entries(classification.selected.archive)) {
      const file = await fetch(origin + '/api/projects/' + projectId + '/files/' + name, { headers: { cookie } });
      assert.equal(file.status, 200);
      assert.equal((await file.json()).content, contents);
    }
  }
  await assertOnlySelectedFile(imported.projectId);
  const ready = await post(first + '/finalize', proof);
  assert.equal(ready.state, 'ready');
  assert.equal(ready.projects[0].projectId, imported.projectId);
  assert.equal((await post(first + '/finalize', proof)).projects[0].projectId, imported.projectId);
  const result = await fetch(base + first + '/result', { headers: { cookie } });
  assert.equal((await result.json()).workspaceId, identity.activeWorkspaceId);
  const second = await begin();
  assert.equal((await post(second + '/ticket', ticketBody)).projectId, imported.projectId);
  await post(second + '/finalize', proof);
  await post(second + '/cancel', proof);
  await post(second + '/revoke', {}, 200, true);
  await assertTrashed(imported.projectId, false);
  // Two jobs may both obtain tickets before either uploads. Only the
  // durable ledger owner can commit a new copy; the other retries by receipt.
  const raceInstallation = randomUUID();
  const left = await begin(projects, raceInstallation);
  const right = await begin(projects, raceInstallation);
  const raceTickets = await Promise.all([left, right].map(r => post(r + '/ticket', ticketBody)));
  const raceUploads = await Promise.all([left, right].map((r, i) => fetch(base + r + '/upload/' + sourceProjectId, {
    method: 'PUT', headers: { authorization: 'Bearer ' + raceTickets[i].ticket }, body: new Uint8Array(zip),
  })));
  assert.ok(raceUploads.some(r => r.status === 200));
  assert.ok(raceUploads.every(r => r.status === 200 || r.status === 409));
  const [leftReceipt, rightReceipt] = await Promise.all([left, right].map(r => post(r + '/ticket', ticketBody)));
  assert.equal(leftReceipt.projectId, rightReceipt.projectId);
  assert.ok(leftReceipt.projectId);

  // X03/U02/R01: empty scope and cancellation never grant a new upload.
  const skipped = await begin([]);
  await post(skipped + '/ticket', ticketBody, 403);
  const skippedReady = await post(skipped + '/finalize', proof);
  assert.equal(skippedReady.state, 'ready');
  assert.deepEqual(skippedReady.projects, []);
  const canceled = await begin(projects, randomUUID());
  const canceledTicket = (await post(canceled + '/ticket', ticketBody)).ticket;
  await post(canceled + '/cancel', proof);
  await post(canceled + '/ticket', ticketBody, 409);
  await post(canceled + '/finalize', proof, 409);
  const canceledUpload = await fetch(base + canceled + '/upload/' + sourceProjectId, {
    method: 'PUT', headers: { authorization: 'Bearer ' + canceledTicket }, body: new Uint8Array(zip),
  });
  assert.equal(canceledUpload.status, 409);
  assert.equal((await post(canceled + '/revoke', {}, 200, true)).projects[0].state, 'pending');
  // This independent installation owns a distinct copy; cancel and trash only that copy.
  const third = await begin(projects, randomUUID());
  const newTicket = (await post(third + '/ticket', ticketBody)).ticket;
  const thirdUpload = await fetch(base + third + '/upload/' + sourceProjectId, {
    method: 'PUT', headers: { authorization: 'Bearer ' + newTicket }, body: new Uint8Array(zip),
  });
  assert.equal(thirdUpload.status, 200);
  const thirdCopy = await thirdUpload.json();
  assert.notEqual(thirdCopy.projectId, imported.projectId);
  await post(third + '/cancel', proof);
  const revoked = await post(third + '/revoke', {}, 200, true);
  assert.equal(revoked.projects[0].state, 'revoked');
  await assertTrashed(thirdCopy.projectId, true);
  await assertTrashed(imported.projectId, false);
  // D01/D02: revoke is recoverable trash, not a promise of physical erasure.
  // Ordinary explicit permanent deletion is only allowed after trash.
  const deleteCopy = (id: string, requestId: string) => fetch(
    origin + '/motion-api/projects/' + id + '?requestId=' + requestId,
    { method: 'DELETE', headers: { ...headers, cookie } },
  );
  assert.equal((await deleteCopy(imported.projectId, randomUUID())).status, 400);
  const deletionRequest = randomUUID();
  const deleted = await deleteCopy(thirdCopy.projectId, deletionRequest);
  assert.equal(deleted.status, 200);
  const deletion = await deleted.json();
  assert.equal(deletion.deleted, true);
  assert.ok(deletion.decrementedBlobRefs > 0);
  const repeatedDelete = await deleteCopy(thirdCopy.projectId, deletionRequest);
  assert.equal(repeatedDelete.status, 200);
  assert.equal((await repeatedDelete.json()).replayed, true);
  assert.equal((await fetch(origin + '/motion-api/projects/' + thirdCopy.projectId, { headers: { cookie } })).status, 404);
  assert.equal((await fetch(origin + '/api/projects/' + thirdCopy.projectId + '/files/index.html', { headers: { cookie } })).status, 404);
  await assertOnlySelectedFile(imported.projectId); // other copy still references the same bytes
  await post(third + '/revoke', {}, 200, true); // repeated revoke is harmless
  await post(third + '/finalize', proof, 409);

  const editedJob = await begin(projects, randomUUID());
  const editedTicket = (await post(editedJob + '/ticket', ticketBody)).ticket;
  const editedResponse = await fetch(base + editedJob + '/upload/' + sourceProjectId, {
    method: 'PUT', headers: { authorization: 'Bearer ' + editedTicket }, body: new Uint8Array(zip),
  });
  assert.equal(editedResponse.status, 200);
  const edited = await editedResponse.json();
  const renamed = await fetch(origin + '/motion-api/projects/' + edited.projectId, {
    method: 'PATCH', headers: { ...headers, cookie }, body: JSON.stringify({ title: 'Edited cloud copy' }),
  });
  assert.equal(renamed.status, 200);
  await post(editedJob + '/cancel', proof);
  assert.equal((await post(editedJob + '/revoke', {}, 200, true)).projects[0].state, 'imported');
  await assertTrashed(edited.projectId, false);

  // A ledger entry pointing to a trashed project cannot finalize, even though
  // the general project detail endpoint intentionally returns it with HTTP 200.
  const unavailable = await begin(projects, randomUUID());
  const unavailableTicket = (await post(unavailable + '/ticket', ticketBody)).ticket;
  const unavailableUpload = await fetch(base + unavailable + '/upload/' + sourceProjectId, {
    method: 'PUT', headers: { authorization: 'Bearer ' + unavailableTicket }, body: new Uint8Array(zip),
  });
  assert.equal(unavailableUpload.status, 200);
  const unavailableCopy = await unavailableUpload.json();
  const trash = await fetch(origin + '/motion-api/projects/' + unavailableCopy.projectId + '/trash', {
    method: 'POST', headers: { ...headers, cookie }, body: '{}',
  });
  assert.equal(trash.status, 200);
  await assertTrashed(unavailableCopy.projectId, true);
  await post(unavailable + '/finalize', proof, 400);

  if (expiringJob && expiringTicket) {
    const remaining = Date.parse(expiringTicket.expiresAt) - Date.now();
    await delay(Math.max(0, remaining) + 100);
    const expiredUpload = await fetch(base + expiringJob + '/upload/' + sourceProjectId, {
      method: 'PUT', headers: { authorization: 'Bearer ' + expiringTicket.ticket }, body: new Uint8Array(zip),
    });
    assert.equal(expiredUpload.status, 403);
    assert.equal((await post(expiringJob + '/status', proof)).projects[0].state, 'pending');
    await post(expiringJob + '/cancel', proof);
  }
  const revokedSession = await begin(projects, randomUUID());
  const issuedBeforeLogout = (await post(revokedSession + '/ticket', ticketBody)).ticket;
  assert.equal((await fetch(origin + '/auth/logout', { method: 'POST', headers: { ...headers, cookie } })).status, 200);
  await post(revokedSession + '/ticket', ticketBody, 403);
  await post(revokedSession + '/finalize', proof, 403);
  const afterLogout = await fetch(base + revokedSession + '/upload/' + sourceProjectId, {
    method: 'PUT', headers: { authorization: 'Bearer ' + issuedBeforeLogout }, body: new Uint8Array(zip),
  });
  assert.equal(afterLogout.status, 403);
  const revokedStatus = await post(revokedSession + '/status', proof);
  assert.equal(revokedStatus.projects[0].state, 'pending');
  assert.equal(revokedStatus.projects[0].projectId, undefined);
});


for (const item of classification.pendingAcceptance.filter(item => item.side === 'next' || item.side === 'both')) {
  test.todo(item.id + ': ' + item.reason);
}
