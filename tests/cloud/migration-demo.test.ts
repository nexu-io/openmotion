import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { migrationDemoEnabled } from '../../src/routes/migration-demo.ts';
import { parseConfig } from '../../src/infra/config.ts';
import { buildProjectZip } from '../../src/services/project-archive-service.ts';
import { migrationBegin } from '../../src/services/migration-demo-service.ts';

const origin = 'http://127.0.0.1:4173';
const base = origin + '/motion-api/migration-demo';
const hash = (v: string | Buffer) => createHash('sha256').update(v).digest('hex');

test('migration manifest validation preserves the consent title bytes', () => {
  const projects = [{
    sourceProjectId: 'synthetic-title',
    title: '  Synthetic title  ',
    archiveSha256: hash('synthetic'),
    bytes: 9,
  }];
  const input = {
    jobId: randomUUID(), sourceInstallation: randomUUID(), pairingChallenge: hash('synthetic'),
    manifestHash: hash(JSON.stringify(projects)), projects,
  };
  assert.equal(hash(JSON.stringify(migrationBegin.parse(input).projects)), input.manifestHash);
  for (const title of ['   ', 'Invalid\nTitle', 'a'.repeat(101)]) {
    assert.equal(migrationBegin.safeParse({ ...input, projects: [{ ...projects[0], title }] }).success, false);
  }
});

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
  const zip = buildProjectZip(new Map([
    ['index.html', Buffer.from('<!doctype html><html><body><div id="root" data-composition-id="root" data-width="1920" data-height="1080" data-duration="3" data-no-timeline><div data-start="0" data-duration="3" data-track-index="0">Synthetic migration</div></div></body></html>')],
  ]));
  const sourceInstallation = randomUUID();
  const projects = [{ sourceProjectId: 'demo-' + randomUUID(), title: 'Synthetic demo', archiveSha256: hash(zip), bytes: zip.length }];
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
  const first = await begin();
  await post(first + '/status', { verifier: randomBytes(32).toString('base64url') }, 403);
  await post(first + '/ticket', { ...proof, sourceProjectId: 'unselected' }, 403);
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
  const issued = await post(first + '/ticket', ticketBody);
  const ttl = Date.parse(issued.expiresAt) - Date.now();
  assert.ok(ttl > 0 && ttl <= 120_000);
  let ticket = issued.ticket;
  await upload(ticket, Buffer.from('different'), 400);
  await upload(ticket, zip, 403);
  ticket = (await post(first + '/ticket', ticketBody)).ticket;
  const imported = await upload(ticket, zip, 200);
  await upload(ticket, zip, 403);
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

  const skipped = await begin([]);
  assert.equal((await post(skipped + '/finalize', proof)).state, 'ready');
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

  // A valid selected project cannot mask a second rejected project.
  const malformed = buildProjectZip(new Map([['index.html', Buffer.from('<html><body>Ordinary design</body></html>')]]));
  const blockedProject = { sourceProjectId: 'design', title: 'Synthetic design', archiveSha256: hash(malformed), bytes: malformed.length };
  const mixed = await begin([...projects, blockedProject], randomUUID());
  const goodTicket = (await post(mixed + '/ticket', ticketBody)).ticket;
  const good = await fetch(base + mixed + '/upload/' + sourceProjectId, {
    method: 'PUT', headers: { authorization: 'Bearer ' + goodTicket }, body: new Uint8Array(zip),
  });
  assert.equal(good.status, 200);
  const badProof = { ...proof, sourceProjectId: blockedProject.sourceProjectId };
  const badTicket = (await post(mixed + '/ticket', badProof)).ticket;
  const bad = await fetch(base + mixed + '/upload/design', {
    method: 'PUT', headers: { authorization: 'Bearer ' + badTicket }, body: new Uint8Array(malformed),
  });
  assert.equal(bad.status, 400);
  assert.deepEqual((await bad.json()).details, { outcome: 'stay_on_old', reason: 'UNSUPPORTED_KIND' });
  const blocked = await post(mixed + '/status', proof);
  assert.equal(blocked.projects[1].state, 'stay_on_old');
  assert.equal(blocked.projects[1].projectId, undefined);
  await post(mixed + '/ticket', badProof, 409);
  await post(mixed + '/finalize', proof, 409);
  const blockedResult = await fetch(base + mixed + '/result', { headers: { cookie } });
  assert.notEqual((await blockedResult.json()).state, 'ready');

  // Changing the imported revision before finalization invalidates readiness.
  const changed = await begin(projects, randomUUID());
  const changedTicket = (await post(changed + '/ticket', ticketBody)).ticket;
  const changedUpload = await fetch(base + changed + '/upload/' + sourceProjectId, {
    method: 'PUT', headers: { authorization: 'Bearer ' + changedTicket }, body: new Uint8Array(zip),
  });
  assert.equal(changedUpload.status, 200);
  const changedId = (await changedUpload.json()).projectId;
  const changedSource = await (await fetch(origin + '/api/projects/' + changedId + '/files/index.html', { headers: { cookie } })).json();
  const changedWrite = await fetch(origin + '/api/projects/' + changedId + '/files/index.html', {
    method: 'PUT', headers: { cookie, origin, 'content-type': 'text/plain', 'if-match': changedSource.version },
    body: '<html><body>Changed after validation</body></html>',
  });
  assert.equal(changedWrite.status, 200);
  await post(changed + '/finalize', proof, 409);

  const revokedSession = await begin(projects, randomUUID());
  const issuedBeforeLogout = (await post(revokedSession + '/ticket', ticketBody)).ticket;
  assert.equal((await fetch(origin + '/auth/logout', { method: 'POST', headers: { ...headers, cookie } })).status, 200);
  await post(revokedSession + '/ticket', ticketBody, 403);
  await post(revokedSession + '/finalize', proof, 403);
  const afterLogout = await fetch(base + revokedSession + '/upload/' + sourceProjectId, {
    method: 'PUT', headers: { authorization: 'Bearer ' + issuedBeforeLogout }, body: new Uint8Array(zip),
  });
  assert.equal(afterLogout.status, 403);
});
