import test from 'node:test';
import assert from 'node:assert/strict';
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fixture } from './fixtures.ts';
import { Phase1Service } from '../phase1.ts';
import { WorkRounds } from '../inline-video.ts';
import { startServer } from '../server.ts';
import { pluginRoot } from '../hyperframes.ts';
import { createTracker, validProperties } from '../tracking/core.ts';
import { omEvents } from '../tracking/events.ts';
import { verifyExport } from '../scripts/verify-export.ts';
import { classifyMediaError, mediaRouteInfo } from '../gateway/service.ts';
import { OpenDesignAccount, type SignInRecord } from '../gateway/account.ts';
import { apiJson, ProviderError } from '../gateway/network.ts';
import { compatibleProvider } from '../gateway/compatible.ts';

const validFilm = `<!doctype html><html><head><meta charset="utf-8"><script src="assets/gsap.min.js"></script><style>
body{margin:0}#main{position:relative;width:320px;height:180px;background:#14354a}
#title{color:white;font-size:28px}</style></head><body>
<div id="main" data-composition-id="main" data-start="0" data-duration="2" data-width="320" data-height="180" data-fps="24">
<div id="title" class="clip" data-start="0" data-duration="2" data-track-index="0">An authored video</div></div><script>const tl=gsap.timeline({paused:true});tl.to('#title',{opacity:0.5,duration:2},0);window.__timelines={main:tl};</script></body></html>`;

const brokenFilm = `<!doctype html><html><head><meta charset="utf-8"></head><body><div>Missing composition root</div></body></html>`;

function createTracking() {
  const events: any[] = [];
  const tracking = createTracker({
    registry: omEvents,
    entrypoint: 'mcp',
    enabled: true,
    flushIntervalMs: 0,
    send: async batch => { events.push(...batch); return 'accepted'; },
  });
  return { tracking, events };
}

test('motion_edit_project returns lightweight Hyperframes lint feedback so Agents can self-heal before export', () => fixture(async store => {
  const { tracking } = createTracking();
  const service = new Phase1Service(store, pluginRoot, {
    origin: () => 'http://127.0.0.1:4173',
    nativeUrl: () => undefined,
    openProject: async () => {},
    mutation: async task => task(),
    cancel: async () => {},
    tracking,
  });
  try {
    const project = await service.call('openmotion_create_project', {
      requestId: crypto.randomUUID(),
      projectType: 'natural_language',
      title: 'Lint feedback fixture',
      requirements: 'Test lint feedback',
    });
    const bad = await service.call('openmotion_edit_project', {
      projectId: project.projectId,
      requestId: crypto.randomUUID(),
      expectedRevision: project.revision,
      expectedVersionId: project.currentVersionId,
      files: [{ path: 'index.html', content: brokenFilm }],
    });
    assert.equal(bad.lint?.ok, false, JSON.stringify(bad.lint));
    assert.ok(bad.lint.errorCount > 0);
    assert.match(bad.lint.actionRequired, /EXPORT_LINT_FAILED/);

    const fixed = await service.call('openmotion_edit_project', {
      projectId: project.projectId,
      requestId: crypto.randomUUID(),
      expectedRevision: bad.revision,
      expectedVersionId: bad.version.versionId,
      files: [{ path: 'index.html', content: validFilm }],
    });
    assert.equal(fixed.lint?.ok, true, JSON.stringify(fixed.lint));
    assert.equal(fixed.lint.errorCount, 0);
    assert.equal(fixed.lint.actionRequired, undefined);
  } finally {
    tracking.close();
  }
}, false));

test('reconcileInterruptedExports closes all orphaned/expired jobs on startup and requestExport surfaces actionable EXPORT_BUSY', () => fixture(async store => {
  const { tracking, events } = createTracking();
  store.tracking = tracking;
  try {
    const current = await store.get();
    // Create an expired job that is NOT pointed to by latest job.json (simulates superseded orphan).
    const first = await store.requestExport(current.revision);
    await store.saveJob({ ...(await store.job(first.id))!, expiresAt: Date.now() - 1000 });
    // Creating a second export must reconcile the expired first job instead of silently orphaning it.
    const second = await store.requestExport(current.revision);
    assert.equal((await store.job(first.id))?.state, 'failed');
    assert.equal((await store.job(first.id))?.failureCode, 'EXPORT_DEADLINE_EXCEEDED');

    // While the second job is still active, a third request must fail with actionable EXPORT_BUSY guidance.
    await assert.rejects(
      store.requestExport(current.revision),
      error => {
        const msg = (error as Error).message;
        return msg.startsWith('EXPORT_BUSY:') && msg.includes(second.id) && msg.includes('openmotion_get_project') && msg.includes('openmotion_export_cancel');
      },
    );

    // Simulate the second job losing its worker PID and reconcile proactively via reconcileInterruptedExports().
    await store.claimExport();
    await store.saveJob({ ...(await store.job(second.id))!, stage: 'rendering', workerPid: undefined });
    const reconciled = await store.reconcileInterruptedExports(tracking);
    assert.equal(reconciled.length, 1);
    assert.equal(reconciled[0].id, second.id);
    assert.equal(reconciled[0].failureCode, 'EXPORT_WORKER_INTERRUPTED');

    await tracking.flush();
    const terminals = events.filter(e => e.event === 'task_terminal');
    assert.equal(terminals.length, 2);
    assert.deepEqual(terminals.map(e => e.properties.error_code).sort(), ['EXPORT_DEADLINE_EXCEEDED', 'EXPORT_WORKER_INTERRUPTED']);
  } finally {
    tracking.close();
  }
}));

test('startServer eagerly reconciles pre-existing interrupted exports on startup', () => fixture(async store => {
  const current = await store.get();
  const job = await store.requestExport(current.revision);
  await store.claimExport();
  await store.saveJob({ ...(await store.job(job.id))!, stage: 'rendering', workerPid: undefined });

  const running = await startServer(store, 0, { editor: false });
  try {
    const after = await store.job(job.id);
    assert.equal(after?.state, 'failed');
    assert.equal(after?.failureCode, 'EXPORT_WORKER_INTERRUPTED');
  } finally {
    await running.close();
  }
}));

test('verifyExport tolerates small MP4 avg_frame_rate and AAC container padding while rejecting real mismatches', { skip: process.platform === 'win32' }, () => fixture(async store => {
  const media = path.join(store.directory, 'sample.mp4');
  await writeFile(media, '0000ftypisommockmp4bytes');
  const mockFfprobe = path.join(store.directory, 'mock-ffprobe.mjs');
  const mockFfmpeg = path.join(store.directory, 'mock-ffmpeg.mjs');

  await writeFile(mockFfprobe, `#!/usr/bin/env node
const mode = process.env.MOCK_VERIFY_MODE || 'pass-drift';
const probe = mode === 'bad-fps'
  ? { format: { format_name: 'mov,mp4', duration: '1.00' }, streams: [{ codec_type: 'video', codec_name: 'h264', pix_fmt: 'yuv420p', width: 320, height: 180, r_frame_rate: '24/1', avg_frame_rate: '24/1', duration: '1.00' }] }
  : mode === 'overlong-audio'
  ? { format: { format_name: 'mov,mp4', duration: '2.50' }, streams: [{ codec_type: 'video', codec_name: 'h264', pix_fmt: 'yuv420p', width: 320, height: 180, r_frame_rate: '30/1', avg_frame_rate: '30/1', duration: '1.00' }, { codec_type: 'audio', codec_name: 'aac' }] }
  : { format: { format_name: 'mov,mp4', duration: '1.18' }, streams: [{ codec_type: 'video', codec_name: 'h264', pix_fmt: 'yuv420p', width: 320, height: 180, r_frame_rate: '30/1', avg_frame_rate: '29970/1000', duration: '1.00' }, { codec_type: 'audio', codec_name: 'aac' }] };
process.stdout.write(JSON.stringify(probe));
`);
  await writeFile(mockFfmpeg, `#!/usr/bin/env node
const args = process.argv.slice(2);
if (args.includes('framemd5')) process.stdout.write('0, 0, 0, 1, 100, deadbeef\\n');
else process.stdout.write('frame=30\\n');
`);
  await chmod(mockFfprobe, 0o755);
  await chmod(mockFfmpeg, 0o755);

  const spec = { width: 320, height: 180, fps: 30, duration: 1, audio: 'required' as const };
  process.env.MOCK_VERIFY_MODE = 'pass-drift';
  try {
    const passed = await verifyExport(media, spec, { ffprobe: mockFfprobe, ffmpeg: mockFfmpeg });
    assert.equal(passed.status, 'passed', JSON.stringify(passed.checks));

    process.env.MOCK_VERIFY_MODE = 'bad-fps';
    const badFps = await verifyExport(media, { ...spec, audio: 'silent' }, { ffprobe: mockFfprobe, ffmpeg: mockFfmpeg });
    assert.equal(badFps.status, 'failed');
    assert.equal(badFps.checks.find(c => c.name === 'frame-rate')?.status, 'failed');

    process.env.MOCK_VERIFY_MODE = 'overlong-audio';
    const overlong = await verifyExport(media, spec, { ffprobe: mockFfprobe, ffmpeg: mockFfmpeg });
    assert.equal(overlong.status, 'failed');
    assert.equal(overlong.checks.find(c => c.name === 'duration')?.status, 'failed');
  } finally {
    delete process.env.MOCK_VERIFY_MODE;
  }
}));

test('work_generation_stage backfills generated on export without complete_generation, records implicit MCP exports, and attributes Studio exports', () => fixture(async store => {
  const { tracking, events } = createTracking();
  const service = new Phase1Service(store, pluginRoot, {
    origin: () => 'http://127.0.0.1:4173',
    nativeUrl: () => undefined,
    openProject: async () => {},
    mutation: async task => task(),
    cancel: async () => {},
    tracking,
  });
  try {
    // 1) Round with begin -> edit -> export (skipped complete_generation) backfills generated + exported.
    const p1 = await service.call('openmotion_create_project', {
      requestId: crypto.randomUUID(), projectType: 'natural_language', title: 'Skip complete', requirements: 'Video',
    });
    const { inlineWork: w1 } = await service.call('openmotion_open_preview', {
      action: 'begin', projectId: p1.projectId, requestId: crypto.randomUUID(), mode: 'create',
    });
    const edited = await service.call('openmotion_edit_project', {
      projectId: p1.projectId, workId: w1.id, requestId: crypto.randomUUID(),
      expectedRevision: p1.revision, expectedVersionId: p1.currentVersionId,
      files: [{ path: 'index.html', content: validFilm }],
    });
    const rounds = new WorkRounds(store, tracking);
    await rounds.recordCompletedExport(p1.projectId, {
      id: crypto.randomUUID(), workId: w1.id, versionId: edited.version.versionId,
      revision: edited.revision, createdAt: Date.now() - 1000, terminalAt: Date.now(),
    }, 'mcp');

    // 2) MCP export with NO workId on a project that bypassed begin creates an implicit work_generation_stage funnel.
    const p2 = await service.call('openmotion_create_project', {
      requestId: crypto.randomUUID(), projectType: 'natural_language', title: 'Implicit MCP', requirements: 'Video 2',
    });
    const implicitJobId = crypto.randomUUID();
    await rounds.recordCompletedExport(p2.projectId, {
      id: implicitJobId, versionId: p2.currentVersionId, revision: p2.revision,
      createdAt: Date.now() - 2000, terminalAt: Date.now(),
    }, 'mcp');
    // Replaying the same completed export is idempotent.
    await rounds.recordCompletedExport(p2.projectId, {
      id: implicitJobId, versionId: p2.currentVersionId, revision: p2.revision,
      createdAt: Date.now() - 2000, terminalAt: Date.now(),
    }, 'mcp');

    // 3) Studio export event attributes export_route='studio'.
    const p3 = await service.call('openmotion_create_project', {
      requestId: crypto.randomUUID(), projectType: 'natural_language', title: 'Studio export', requirements: 'Video 3',
    });
    const { inlineWork: w3 } = await service.call('openmotion_open_preview', {
      action: 'begin', projectId: p3.projectId, requestId: crypto.randomUUID(), mode: 'create',
    });
    await rounds.studioExported({
      event: 'studio_export_result',
      occurred_at: new Date().toISOString(),
      properties: { project_id: p3.projectId, export_id: crypto.randomUUID(), job_state: 'completed' },
    });

    while (tracking.pending() > 0) await tracking.flush();
    const wgs = events.filter(e => e.event === 'work_generation_stage');
    assert.ok(wgs.every(e => validProperties(omEvents, 'work_generation_stage', e.properties)));

    assert.deepEqual(wgs.filter(e => e.properties.work_id === w1.id).map(e => e.properties.stage), ['started', 'generated', 'exported']);
    assert.deepEqual(wgs.filter(e => e.properties.work_id === implicitJobId).map(e => e.properties.stage), ['started', 'generated', 'exported']);
    const studioStages = wgs.filter(e => e.properties.work_id === w3.id);
    assert.deepEqual(studioStages.map(e => e.properties.stage), ['started', 'generated', 'exported']);
    assert.equal(studioStages.at(-1).properties.export_route, 'studio');
  } finally {
    tracking.close();
  }
}, false));

test('media_generation_result route_channel and error_code classification produce valid telemetry', () => {
  assert.deepEqual(mediaRouteInfo('account', 'gpt-image-2'), {
    route_channel: 'amr_account', provider_kind: 'account', model_provider: 'account', model_id: 'gpt-image-2',
  });
  assert.deepEqual(mediaRouteInfo('opendesign', 'gpt-image-2.6-sunburst'), {
    route_channel: 'amr_opendesign', provider_kind: 'builtin', model_provider: 'opendesign', model_id: 'gpt-image-2.6-sunburst',
  });
  assert.deepEqual(mediaRouteInfo('codex', 'image-generation'), {
    route_channel: 'byok_agent', provider_kind: 'agent', model_provider: 'codex', model_id: 'image-generation',
  });
  assert.deepEqual(mediaRouteInfo('fal', 'fal-ai/flux/schnell'), {
    route_channel: 'byok_builtin', provider_kind: 'builtin', model_provider: 'fal',
  });
  assert.deepEqual(mediaRouteInfo('my-custom-provider', 'secret-model'), {
    route_channel: 'byok_custom', provider_kind: 'custom',
  });

  assert.equal(classifyMediaError({ state: 'cancelled', phase: 'cancelled' }), 'CANCELLED');
  assert.equal(classifyMediaError({ state: 'failed', phase: 'interrupted' }), 'WORKER_INTERRUPTED');
  assert.equal(classifyMediaError({ state: 'failed', phase: 'save_failed' }), 'SAVE_FAILED');
  assert.equal(classifyMediaError({ state: 'failed', phase: 'failed', error: 'Your OpenDesign balance is too low for this request.' }), 'BALANCE_LOW');
  assert.equal(classifyMediaError({ state: 'failed', phase: 'failed', error: 'OpenDesign media rate or concurrency limit reached.' }), 'RATE_LIMITED');
  assert.equal(classifyMediaError({ state: 'failed', phase: 'failed', error: 'Generation stopped or timed out' }), 'TIMEOUT');
  assert.equal(classifyMediaError({ state: 'failed', phase: 'failed', error: 'Provider returned no media' }), 'EMPTY_OUTPUT');
  assert.equal(classifyMediaError({ state: 'failed', phase: 'failed', error: 'Provider is no longer available' }), 'PROVIDER_UNAVAILABLE');
  assert.equal(classifyMediaError({ state: 'failed', phase: 'failed', remoteTerminal: true, error: 'Account media task failed.' }), 'REMOTE_FAILED');
  assert.equal(classifyMediaError({ state: 'failed', phase: 'failed', error: 'Upstream failed' }, new ProviderError('Upstream failed', 502)), 'PROVIDER_ERROR');

  assert.ok(validProperties(omEvents, 'media_generation_result', {
    modality: 'image',
    job_id: crypto.randomUUID(),
    job_state: 'failed',
    asset_count: 0,
    ...mediaRouteInfo('account', 'gpt-image-2'),
    error_code: 'PROVIDER_ERROR',
    duration_ms: 1234,
  }));
});

test('OpenDesignAccount retries transient device_auth 503 network failures and records exit 130 interruption & network_reason', { skip: process.platform === 'win32' }, t => fixture(async store => {
  const counterFile = path.join(store.directory, 'calls.txt');
  const script = path.join(store.directory, 'fake-vela.mjs');
  await writeFile(script, `#!/usr/bin/env node
import { appendFileSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
const mode = process.env.FAKE_VELA_MODE || 'retry-503';
if (process.argv.includes('--version')) { console.log('0.1.10'); process.exit(0); }
const attemptId = process.env.OPEN_DESIGN_AMR_AUTH_ATTEMPT_ID;
const stage = (s, r, e) => console.log('OPEN_DESIGN_AMR_AUTH_STAGE\\t' + JSON.stringify({ auth_attempt_id: attemptId, stage: s, result: r, ...(e ? { error_kind: e } : {}) }));
appendFileSync(${JSON.stringify(counterFile)}, '1');
const calls = readFileSync(${JSON.stringify(counterFile)}, 'utf8').length;
if (mode === 'exit-130') {
  stage('attempt_started', 'started');
  stage('device_auth_create_result', 'failed', 'network_error');
  console.error('i/o timeout');
  process.exit(130);
}
if (mode === 'retry-503' && calls === 1) {
  stage('attempt_started', 'started');
  stage('device_auth_create_result', 'failed', 'network_error');
  console.error('API request failed with status 503');
  process.exit(1);
}
stage('attempt_started', 'started');
stage('device_auth_create_result', 'success');
stage('activation_ready', 'success');
stage('device_authorization_result', 'success');
mkdirSync(process.env.AMR_HOME, { recursive: true });
writeFileSync(path.join(process.env.AMR_HOME, 'config.json'), JSON.stringify({
  profiles: { prod: { apiUrl: 'https://amr-api.open-design.ai', controlKey: 'ck', controlKeyId: 'ckid', runtimeKey: 'rk', user: { id: 'usr_123', email: 'u@example.com' } } },
}));
console.log('OPEN_DESIGN_AMR_AUTH_COMPLETION\\tstdin-v1');
console.log('OPEN_DESIGN_AMR_AUTH_COMPLETION\\tcredentials_persisted');
process.stdin.once('data', () => process.exit(0));
`);
  await chmod(script, 0o755);

  const records: SignInRecord[] = [];
  const spawnOpts: any[] = [];
  const { spawn } = await import('node:child_process');
  const account = new OpenDesignAccount(store.directory, {
    binary: script,
    pollMs: 1,
    log: () => {},
    track: record => records.push(record),
    run: async args => args[0] === 'model' ? JSON.stringify({ source: 'remote', data: [] }) : JSON.stringify({ models: [] }),
    spawn: ((cmd: string, args: readonly string[], opts: any) => { spawnOpts.push(opts); return spawn(cmd, args, opts); }) as typeof spawn,
  });
  t.after(() => account.close());

  process.env.FAKE_VELA_MODE = 'retry-503';
  try {
    await account.login();
    const deadline = Date.now() + 10_000;
    while (records.length < 1 && Date.now() < deadline) await new Promise(r => setTimeout(r, 25));
    assert.equal(records.length, 1);
    assert.equal(records[0].outcome, 'success');
    assert.equal((await readFile(counterFile, 'utf8')).length, 2, 'should have retried once after transient 503');
    assert.equal(spawnOpts[0]?.windowsHide, true);
    assert.ok(validProperties(omEvents, 'account_sign_in_result', records[0]), JSON.stringify(records[0]));

    await account.logout();
    process.env.FAKE_VELA_MODE = 'exit-130';
    await account.login();
    const deadline2 = Date.now() + 10_000;
    while (records.length < 2 && Date.now() < deadline2) await new Promise(r => setTimeout(r, 25));
    assert.equal(records.length, 2);
    assert.equal(records[1].outcome, 'failure');
    assert.equal(records[1].error_code, 'interrupted');
    assert.equal(records[1].interruption, 'connector_exit_130');
    assert.equal(records[1].network_reason, 'timeout');
    assert.ok(validProperties(omEvents, 'account_sign_in_result', records[1]), JSON.stringify(records[1]));
  } finally {
    delete process.env.FAKE_VELA_MODE;
  }
}));

test('apiJson gives signalled media requests a >=120s timeout and compatible image generation requests 180s', async t => {
  const timeouts: number[] = [];
  const origTimeout = AbortSignal.timeout;
  t.mock.method(AbortSignal, 'timeout', (ms: number) => {
    timeouts.push(ms);
    return origTimeout(ms);
  });

  const okJson = async () => new Response(JSON.stringify({ data: [{ url: 'https://cdn.example/out.png' }] }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });

  // Un-signalled metadata read stays fast (15s).
  await apiJson(okJson as typeof fetch, 'https://api.example/v1/models');
  // Signalled generation request gets 120s default (not 30s).
  const ac = new AbortController();
  await apiJson(okJson as typeof fetch, 'https://api.example/v1/generate', { method: 'POST', signal: ac.signal });
  // OpenAI-compatible synchronous /images/generations explicitly requests 180s.
  const urls = await compatibleProvider.generate(
    {
      id: crypto.randomUUID(),
      state: 'running',
      modality: 'image',
      prompt: 'a sunset',
      model: { id: 'custom:img-1', provider: 'custom', modelId: 'img-1', label: 'img-1', modality: 'image', mode: 'text-to-image', source: 'custom' },
      parameters: {},
      requestHash: 'h',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      phase: 'submitting',
      assets: [],
    },
    { key: 'k', baseUrl: 'https://api.example/v1', fetcher: okJson as typeof fetch, signal: ac.signal, progress: async () => {}, references: [], result: async () => {} },
  );
  assert.deepEqual(urls, ['https://cdn.example/out.png']);
  assert.deepEqual(timeouts, [15_000, 120_000, 180_000]);
});

test('startServer.close() waits for an in-flight render across multiple 500ms ticks and isolates per-workspace abort', t => fixture(async store1 => {
  await fixture(async store2 => {
    const current = await store1.get();
    const job = await store1.requestExport(current.revision);

    let enteredChecking!: () => void;
    const checkingStarted = new Promise<void>(resolve => { enteredChecking = resolve; });
    let releaseChecking!: () => void;
    const checkingGate = new Promise<void>(resolve => { releaseChecking = resolve; });
    let finishCompleted = false;

    const origSaveJob = store1.saveJob.bind(store1);
    t.mock.method(store1, 'saveJob', async (updated: typeof job) => {
      await origSaveJob(updated);
      if (updated.id === job.id && updated.stage === 'checking') {
        enteredChecking();
        await checkingGate;
      }
    });
    const origFinishExport = store1.finishExport.bind(store1);
    t.mock.method(store1, 'finishExport', async (...args: Parameters<typeof store1.finishExport>) => {
      await new Promise(resolve => setTimeout(resolve, 150));
      const res = await origFinishExport(...args);
      finishCompleted = true;
      return res;
    });

    const running1 = await startServer(store1, 0, { editor: false });
    const running2 = await startServer(store2, 0, { editor: false });
    try {
      await checkingStarted;
      // Wait past one 500ms interval tick so tick() fires while renderNext is still active;
      // activeRender must NOT be overwritten by the no-op tick promise.
      await new Promise(resolve => setTimeout(resolve, 650));

      // Closing an unrelated server instance must NOT abort store1's in-flight export.
      await running2.close();
      assert.equal(finishCompleted, false);

      // Now close running1 while renderNext is still in flight; release the gate shortly after.
      setTimeout(() => releaseChecking(), 100);
      await running1.close();
      assert.equal(finishCompleted, true, 'close() must wait for in-flight renderNext to finish persisting terminal state');
      const final = await store1.job(job.id);
      assert.equal(final?.state, 'failed');
      assert.equal(final?.failureCode, 'EXPORT_WORKER_INTERRUPTED');
    } finally {
      releaseChecking();
    }
  });
}));
