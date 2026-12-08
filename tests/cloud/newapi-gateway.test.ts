import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { describe, it } from 'node:test';
import { parseConfig, type AppConfig } from '../../src/infra/config.ts';
import { redactString } from '../../src/infra/logger.ts';
import {
  decryptSecret,
  encryptSecret,
  maskSecretPrefix,
  parseEncryptionKeyRing,
} from '../../src/infra/secret-box.ts';
import { createPlatformModelGateway, GatewayError } from '../../src/services/model-gateway.ts';
import {
  NewApiModelGateway,
  classifyNewApiModel,
  parseNewApiCatalogOverrides,
} from '../../src/services/newapi-adapter.ts';
import {
  InMemoryWorkspaceGatewayCredentialStore,
  NewApiProvisioner,
  createNewApiProvisionerFromConfig,
} from '../../src/services/newapi-provisioner.ts';
import {
  generateDeterministicMp4,
  generateDeterministicPng,
  generateDeterministicWav,
} from '../../src/services/mock-model-adapter.ts';

async function streamToBuffer(stream: ReadableStream<Uint8Array>): Promise<Buffer> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) chunks.push(value);
  }
  return Buffer.concat(chunks);
}

function makeConfig(overrides: Record<string, string | undefined> = {}): AppConfig {
  return parseConfig({
    NODE_ENV: 'test',
    WORKER_ROLE: 'api',
    APP_PUBLIC_ORIGIN: 'https://motion.example.test',
    AUTH_MODE: 'oidc',
    OIDC_ISSUER: 'https://idp.example.test',
    OIDC_CLIENT_ID: 'openmotion-cloud',
    SESSION_SECRET: '0'.repeat(32),
    MODEL_GATEWAY_MODE: 'newapi',
    NEW_API_BASE_URL: 'http://127.0.0.1:3000',
    NEW_API_API_KEY: 'sk-test-newapi-key',
    DATABASE_URL: 'postgres://postgres:postgres@127.0.0.1:5432/openmotion',
    REDIS_URL: 'redis://127.0.0.1:6379',
    ...overrides,
  });
}

describe('NewApiModelGateway config & factory wiring', () => {
  it('validates required NEW_API_* env vars when MODEL_GATEWAY_MODE=newapi', () => {
    assert.throws(
      () =>
        makeConfig({
          NEW_API_BASE_URL: undefined,
          NEW_API_API_KEY: undefined,
        }),
      /MODEL_GATEWAY_MODE=newapi requires NEW_API_BASE_URL, NEW_API_API_KEY/,
    );

    const cfg = makeConfig();
    const gateway = createPlatformModelGateway(cfg);
    assert.ok(gateway instanceof NewApiModelGateway);
    assert.equal(gateway.mode, 'newapi');
    assert.equal(gateway.providerId, 'opendesign');
  });

  it('parses NEW_API_MODEL_CATALOG_JSON and classifies models dynamically', () => {
    const overrides = parseNewApiCatalogOverrides(
      JSON.stringify([
        { id: 'custom-cinema-v1', modality: 'video', label: 'Cinema V1', maxInputImages: 1 },
        { id: 'kling-v2-master', modality: 'video', enabled: false },
      ]),
    );
    assert.equal(overrides.length, 2);

    assert.equal(classifyNewApiModel('gpt-4o'), null);
    assert.equal(classifyNewApiModel('whisper-1'), null);
    assert.equal(classifyNewApiModel('gpt-image-1')?.modality, 'image');
    assert.equal(classifyNewApiModel('doubao-seedream-3-0-t2i')?.modality, 'image');
    assert.equal(classifyNewApiModel('wan2.6-t2i')?.modality, 'image');
    assert.equal(classifyNewApiModel('doubao-seedance-1-0-pro')?.modality, 'video');
    assert.equal(classifyNewApiModel('kling-v2-master')?.modality, 'video');
    assert.equal(classifyNewApiModel('sora-2')?.modality, 'video');
    assert.equal(classifyNewApiModel('wan2.7-i2v')?.modality, 'video');
    assert.equal(classifyNewApiModel('tts-1-hd')?.mode, 'text-to-speech');
    assert.equal(classifyNewApiModel('suno-v4')?.mode, 'text-to-audio');

    assert.equal(classifyNewApiModel('custom-cinema-v1', overrides[0])?.label, 'Cinema V1');
    assert.equal(classifyNewApiModel('kling-v2-master', overrides[1]), null);
  });
});

describe('NewApiModelGateway end-to-end protocol adapter', () => {
  it('discovers media & link models from GET /v1/models with Bearer auth and caching', async () => {
    let calls = 0;
    const cacheStore = new Map<string, string>();
    const gateway = new NewApiModelGateway({
      baseUrl: 'http://127.0.0.1:3000/v1',
      apiKey: 'sk-local-secret',
      catalogOverridesJson: JSON.stringify([
        { id: 'internal-vid-1', modality: 'video', label: 'Internal Video 1' },
      ]),
      cache: {
        async get(key) {
          return cacheStore.get(key) ?? null;
        },
        async set(key, value) {
          cacheStore.set(key, value);
        },
      },
      fetcher: async (input, init) => {
        calls += 1;
        assert.equal(String(input), 'http://127.0.0.1:3000/v1/models');
        assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer sk-local-secret');
        return new Response(
          JSON.stringify({
            object: 'list',
            data: [
              { id: 'gpt-4o' },
              { id: 'gpt-image-1' },
              { id: 'doubao-seedance-1-0-pro' },
              { id: 'tts-1' },
              { id: 'internal-vid-1' },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      },
    });

    const ctx = { workspaceId: randomUUID() };
    const mediaModels = await gateway.listMediaModels(ctx);
    assert.deepEqual(
      mediaModels.map((m) => [m.modelId, m.modality, m.mode]),
      [
        ['gpt-image-1', 'image', 'text-to-image'],
        ['doubao-seedance-1-0-pro', 'video', 'text-to-video'],
        ['tts-1', 'audio', 'text-to-speech'],
        ['internal-vid-1', 'video', 'text-to-video'],
      ],
    );
    assert.equal(calls, 1);

    // Second call hits cache
    const cachedModels = await gateway.listMediaModels(ctx);
    assert.equal(cachedModels.length, 4);
    assert.equal(calls, 1);

    // Link models exclude classified media models
    const linkModels = await gateway.listLinkModels(ctx);
    assert.deepEqual(
      linkModels.map((m) => m.id),
      ['gpt-4o'],
    );
  });

  it('handles synchronous image generation and multipart image edit with staged references', async () => {
    const samplePng = generateDeterministicPng('newapi-img');
    const seenRequests: Array<{ url: string; method: string; isFormData: boolean }> = [];

    const gateway = new NewApiModelGateway({
      baseUrl: 'http://new-api:3000',
      apiKey: 'sk-image',
      fetcher: async (input, init) => {
        const url = String(input);
        seenRequests.push({
          url,
          method: init?.method ?? 'GET',
          isFormData: init?.body instanceof FormData,
        });
        if (url.endsWith('/v1/images/generations')) {
          return new Response(
            JSON.stringify({
              data: [{ b64_json: samplePng.toString('base64') }],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (url.endsWith('/v1/images/edits')) {
          assert.ok(init?.body instanceof FormData);
          assert.equal((init.body as FormData).get('model'), 'gpt-image-1');
          assert.ok((init.body as FormData).get('image') instanceof Blob);
          return new Response(
            JSON.stringify({
              data: [{ url: 'https://cdn.example.test/edited.png' }],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        throw new Error(`Unexpected URL: ${url}`);
      },
      mediaStreamer: async (url, init) => {
        assert.equal(url, 'https://cdn.example.test/edited.png');
        assert.equal(new Headers(init.headers).get('authorization'), null);
        return new Response(new Uint8Array(samplePng), { status: 200 });
      },
    });

    const ctx = { workspaceId: randomUUID() };
    // 1. Text-to-image (b64_json)
    const genSubmitted = await gateway.submitTask(ctx, {
      jobId: 'job-img-gen',
      modality: 'image',
      mode: 'text-to-image',
      modelId: 'gpt-image-1',
      prompt: 'minimal studio lighting product shot',
      parameters: { size: '1024x1024' },
      inputs: [],
    });
    const genPoll = await gateway.pollTask(ctx, {
      modality: 'image',
      remoteTaskId: genSubmitted.remoteTaskId,
    });
    assert.equal(genPoll.status, 'succeeded');
    const genBuf = await streamToBuffer(await gateway.downloadOutput(ctx, genPoll.outputs![0]));
    assert.deepEqual(genBuf, samplePng);

    // 2. Reference image edit (multipart FormData + external URL download)
    const ref = await gateway.uploadReference(ctx, {
      bytes: samplePng,
      mimeType: 'image/png',
      idempotencyKey: 'ref-edit-1',
    });
    const editSubmitted = await gateway.submitTask(ctx, {
      jobId: 'job-img-edit',
      modality: 'image',
      mode: 'text-to-image',
      modelId: 'gpt-image-1',
      prompt: 'change background to sunset',
      parameters: {},
      inputs: [{ remoteAssetId: ref.remoteAssetId, role: 'reference' }],
    });
    const editPoll = await gateway.pollTask(ctx, {
      modality: 'image',
      remoteTaskId: editSubmitted.remoteTaskId,
    });
    assert.equal(editPoll.status, 'succeeded');
    const editBuf = await streamToBuffer(await gateway.downloadOutput(ctx, editPoll.outputs![0]));
    assert.deepEqual(editBuf, samplePng);

    assert.deepEqual(seenRequests, [
      { url: 'http://new-api:3000/v1/images/generations', method: 'POST', isFormData: false },
      { url: 'http://new-api:3000/v1/images/edits', method: 'POST', isFormData: true },
    ]);
  });

  it('submits, polls, and downloads async video via openai_video protocol without leaking Bearer on redirect', async () => {
    const sampleMp4 = generateDeterministicMp4('newapi-vid');
    const sampleRef = generateDeterministicPng('first-frame');
    let pollStep = 0;

    const gateway = new NewApiModelGateway({
      baseUrl: 'http://127.0.0.1:3000',
      apiKey: 'sk-video',
      fetcher: async (input, init) => {
        const url = String(input);
        const auth = new Headers(init?.headers).get('authorization');
        if (url === 'http://127.0.0.1:3000/v1/videos' && init?.method === 'POST') {
          assert.equal(auth, 'Bearer sk-video');
          assert.ok(init.body instanceof FormData);
          assert.equal((init.body as FormData).get('model'), 'kling-v2-master');
          assert.equal((init.body as FormData).get('seconds'), '5');
          assert.ok((init.body as FormData).get('input_reference') instanceof Blob);
          return new Response(JSON.stringify({ id: 'vid_task_123', status: 'queued' }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        if (url === 'http://127.0.0.1:3000/v1/videos/vid_task_123' && init?.method === 'GET') {
          assert.equal(auth, 'Bearer sk-video');
          pollStep += 1;
          const status = pollStep === 1 ? 'queued' : pollStep === 2 ? 'in_progress' : 'completed';
          return new Response(JSON.stringify({ id: 'vid_task_123', status }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        if (url === 'http://127.0.0.1:3000/v1/videos/vid_task_123/content') {
          assert.equal(auth, 'Bearer sk-video');
          return new Response(null, {
            status: 302,
            headers: { location: 'https://storage.vendor.test/signed-video.mp4' },
          });
        }
        throw new Error(`Unexpected URL: ${url}`);
      },
      mediaStreamer: async (url, init) => {
        assert.equal(url, 'https://storage.vendor.test/signed-video.mp4');
        assert.equal(new Headers(init.headers).get('authorization'), null);
        return new Response(new Uint8Array(sampleMp4), { status: 200 });
      },
    });

    const ctx = { workspaceId: randomUUID() };
    const ref = await gateway.uploadReference(ctx, {
      bytes: sampleRef,
      mimeType: 'image/png',
      idempotencyKey: 'vid-ref-1',
    });
    const submitted = await gateway.submitTask(ctx, {
      jobId: 'job-vid-1',
      modality: 'video',
      mode: 'text-to-video',
      modelId: 'kling-v2-master',
      prompt: 'slow dolly forward',
      parameters: { duration: 5 },
      inputs: [{ remoteAssetId: ref.remoteAssetId, role: 'first_frame' }],
    });
    assert.equal(submitted.remoteTaskId, 'vid_task_123');

    assert.equal((await gateway.pollTask(ctx, { modality: 'video', remoteTaskId: 'vid_task_123' })).status, 'pending');
    assert.equal((await gateway.pollTask(ctx, { modality: 'video', remoteTaskId: 'vid_task_123' })).status, 'running');
    const done = await gateway.pollTask(ctx, { modality: 'video', remoteTaskId: 'vid_task_123' });
    assert.equal(done.status, 'succeeded');
    assert.equal(done.outputs?.[0]?.contentPath, '/v1/videos/vid_task_123/content');

    const videoBytes = await streamToBuffer(await gateway.downloadOutput(ctx, done.outputs![0]));
    assert.deepEqual(videoBytes, sampleMp4);
  });

  it('supports TTS /v1/audio/speech, ASR /v1/audio/transcriptions, and never retries failed submitTask', async () => {
    const sampleWav = generateDeterministicWav('newapi-tts');
    let failSubmitCalls = 0;

    const gateway = new NewApiModelGateway({
      baseUrl: 'http://127.0.0.1:3000',
      apiKey: 'sk-audio',
      fetcher: async (input, init) => {
        const url = String(input);
        if (url.endsWith('/v1/audio/speech')) {
          return new Response(new Uint8Array(sampleWav), {
            status: 200,
            headers: { 'content-type': 'audio/wav' },
          });
        }
        if (url.endsWith('/v1/audio/transcriptions')) {
          assert.ok(init?.body instanceof FormData);
          assert.equal((init.body as FormData).get('model'), 'whisper-1');
          return new Response(
            JSON.stringify({
              segments: [{ start: 0, end: 2.5, text: 'Hello OpenMotion' }],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (url.endsWith('/v1/videos')) {
          failSubmitCalls += 1;
          return new Response(JSON.stringify({ error: { code: 'rate_limit', message: 'busy' } }), {
            status: 429,
            headers: { 'content-type': 'application/json' },
          });
        }
        throw new Error(`Unexpected URL: ${url}`);
      },
    });

    const ctx = { workspaceId: randomUUID() };
    const tts = await gateway.submitTask(ctx, {
      jobId: 'job-tts-1',
      modality: 'audio',
      mode: 'text-to-speech',
      modelId: 'tts-1',
      prompt: 'Hello world',
      parameters: { voice: 'nova', response_format: 'wav' },
      inputs: [],
    });
    const ttsPoll = await gateway.pollTask(ctx, { modality: 'audio', remoteTaskId: tts.remoteTaskId });
    assert.equal(ttsPoll.status, 'succeeded');
    const audioBytes = await streamToBuffer(await gateway.downloadOutput(ctx, ttsPoll.outputs![0]));
    assert.deepEqual(audioBytes, sampleWav);

    const segments = await gateway.transcribeAudio(ctx, { audioWav: sampleWav, language: 'en' });
    assert.deepEqual(segments, [{ start: 0, end: 2.5, text: 'Hello OpenMotion' }]);

    await assert.rejects(
      () =>
        gateway.submitTask(ctx, {
          jobId: 'job-fail-1',
          modality: 'video',
          mode: 'text-to-video',
          modelId: 'sora-2',
          prompt: 'test',
          parameters: {},
          inputs: [],
        }),
      (err: unknown) => err instanceof GatewayError && err.status === 429,
    );
    assert.equal(failSubmitCalls, 1, 'submitTask must never auto-retry');
  });
});

describe('SecretBox AES-256-GCM encryption & key rotation', () => {
  it('encrypts/decrypts with AAD binding, rejects tampering, supports key rotation, and redacts sk- keys', () => {
    const key1 = randomBytes(32).toString('hex');
    const key2 = randomBytes(32).toString('base64');

    const ringV1 = parseEncryptionKeyRing(key1);
    assert.equal(ringV1.activeVersion, 1);

    const aad = 'ws-1:newapi:http://127.0.0.1:3000';
    const secret = 'sk-abcdefghijklmnopqrstuvwxyz1234567890';
    const { ciphertext, keyVersion } = encryptSecret(secret, ringV1, aad);
    assert.equal(keyVersion, 1);
    assert.ok(ciphertext.startsWith('v1:'));
    assert.ok(!ciphertext.includes('abcdefghijklmnopqrstuvwxyz'));
    assert.equal(decryptSecret(ciphertext, ringV1, aad), secret);

    // AAD mismatch must fail authentication
    assert.throws(() => decryptSecret(ciphertext, ringV1, 'ws-2:newapi:http://127.0.0.1:3000'));

    // Multi-version ring decrypts v1 and encrypts new secrets with v2
    const ringV2 = parseEncryptionKeyRing(`1:${key1},2:${key2}`);
    assert.equal(ringV2.activeVersion, 2);
    assert.equal(decryptSecret(ciphertext, ringV2, aad), secret);
    const rotated = encryptSecret(secret, ringV2, aad);
    assert.equal(rotated.keyVersion, 2);
    assert.ok(rotated.ciphertext.startsWith('v2:'));
    assert.equal(decryptSecret(rotated.ciphertext, ringV2, aad), secret);

    assert.equal(maskSecretPrefix(secret), 'sk-abcd...');
    assert.equal(redactString(`upstream rejected ${secret} on /v1/models`), 'upstream rejected [REDACTED] on /v1/models');
  });
});

describe('NewApiProvisioner & multi-tenant NewApiModelGateway', () => {
  it('validates multi-tenant admin provisioning env vars without requiring static NEW_API_API_KEY', () => {
    const encKey = randomBytes(32).toString('hex');
    assert.throws(
      () =>
        makeConfig({
          NEW_API_API_KEY: undefined,
          NEW_API_ADMIN_TOKEN: 'admin-pat-token',
          GATEWAY_CREDENTIAL_ENCRYPTION_KEY: undefined,
        }),
      /GATEWAY_CREDENTIAL_ENCRYPTION_KEY/,
    );

    const cfg = makeConfig({
      NEW_API_API_KEY: undefined,
      NEW_API_ADMIN_TOKEN: 'admin-pat-token',
      NEW_API_PROVISION_GROUP: 'creators',
      NEW_API_PROVISION_INITIAL_QUOTA: '250000',
      GATEWAY_CREDENTIAL_ENCRYPTION_KEY: encKey,
    });
    const store = new InMemoryWorkspaceGatewayCredentialStore();
    const provisioner = createNewApiProvisionerFromConfig(cfg, { store });
    assert.ok(provisioner instanceof NewApiProvisioner);

    const gateway = createPlatformModelGateway(cfg, {
      newapi: { resolveApiKey: (ctx) => provisioner.resolveApiKey(ctx) },
    });
    assert.ok(gateway instanceof NewApiModelGateway);
  });

  it('provisions per-workspace encrypted credentials idempotently, coalesces concurrency, and isolates model caches', async () => {
    const encKey = randomBytes(32).toString('hex');
    const store = new InMemoryWorkspaceGatewayCredentialStore();
    const provisionCalls: Array<{ externalId: string; auth: string | null }> = [];
    const modelCalls: Array<{ auth: string | null }> = [];
    const wsA = randomUUID();
    const wsB = randomUUID();
    const wsAKey = 'sk-workspaceA111111111111111111111111111111111111';
    const wsBKey = 'sk-workspaceB222222222222222222222222222222222222';

    const provisioner = new NewApiProvisioner({
      baseUrl: 'http://127.0.0.1:3000',
      adminToken: 'admin-pat-secret',
      encryptionKeyRing: parseEncryptionKeyRing(encKey),
      store,
      defaultGroup: 'creators',
      initialQuota: 100000,
      fetcher: async (input, init) => {
        assert.equal(String(input), 'http://127.0.0.1:3000/api/user/provision');
        const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
        const externalId = String(body.external_id ?? '');
        provisionCalls.push({
          externalId,
          auth: new Headers(init?.headers).get('authorization'),
        });
        assert.equal(body.group, 'creators');
        assert.equal(body.initial_quota, 100000);
        // Simulate minor network latency so concurrent callers overlap.
        await new Promise((r) => setTimeout(r, 15));
        const isA = externalId === `om_ws:${wsA}`;
        return new Response(
          JSON.stringify({
            success: true,
            message: '',
            data: {
              user_id: isA ? 101 : 202,
              username: isA ? 'om_aaaa1111bbbb2222' : 'om_cccc3333dddd4444',
              token_id: isA ? 1001 : 2002,
              key: isA ? wsAKey : wsBKey,
              created_user: true,
              created_token: true,
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      },
    });

    // Public pseudo-workspace must never trigger provisioning.
    await assert.rejects(
      () => provisioner.resolveApiKey({ workspaceId: 'public' }),
      (err: unknown) => err instanceof GatewayError && err.status === 401,
    );
    assert.equal(provisionCalls.length, 0);

    // Concurrent calls for workspace A coalesce to a single upstream provision call.
    const [k1, k2, k3] = await Promise.all([
      provisioner.resolveApiKey({ workspaceId: wsA }),
      provisioner.resolveApiKey({ workspaceId: wsA }),
      provisioner.resolveApiKey({ workspaceId: wsA }),
    ]);
    assert.equal(k1, wsAKey);
    assert.equal(k2, wsAKey);
    assert.equal(k3, wsAKey);
    assert.equal(provisionCalls.length, 1);
    assert.equal(provisionCalls[0].auth, 'Bearer admin-pat-secret');

    // Stored record is encrypted and contains no plaintext key.
    const storedA = store.getStoredRecord(wsA);
    assert.ok(storedA);
    assert.equal(storedA.externalUserId, 101);
    assert.equal(storedA.externalTokenId, 1001);
    assert.equal(storedA.tokenPrefix, 'sk-work...');
    assert.ok(!storedA.keyCiphertext.includes(wsAKey));

    // Subsequent call reads from encrypted store without calling New API again.
    const k4 = await provisioner.resolveApiKey({ workspaceId: wsA });
    assert.equal(k4, wsAKey);
    assert.equal(provisionCalls.length, 1);

    // Wire into NewApiModelGateway with shared cache and verify tenant isolation.
    const cacheStore = new Map<string, string>();
    const gateway = new NewApiModelGateway({
      baseUrl: 'http://127.0.0.1:3000',
      resolveApiKey: (ctx) => provisioner.resolveApiKey(ctx),
      cache: {
        async get(key) {
          return cacheStore.get(key) ?? null;
        },
        async set(key, value) {
          cacheStore.set(key, value);
        },
      },
      fetcher: async (input, init) => {
        assert.equal(String(input), 'http://127.0.0.1:3000/v1/models');
        const auth = new Headers(init?.headers).get('authorization');
        modelCalls.push({ auth });
        const models = auth === `Bearer ${wsAKey}` ? [{ id: 'kling-v2-master' }] : [{ id: 'sora-2' }];
        return new Response(JSON.stringify({ object: 'list', data: models }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      },
    });

    const modelsA = await gateway.listMediaModels({ workspaceId: wsA });
    const modelsB = await gateway.listMediaModels({ workspaceId: wsB });
    const modelsACached = await gateway.listMediaModels({ workspaceId: wsA });

    assert.deepEqual(modelsA.map((m) => m.modelId), ['kling-v2-master']);
    assert.deepEqual(modelsB.map((m) => m.modelId), ['sora-2']);
    assert.deepEqual(modelsACached.map((m) => m.modelId), ['kling-v2-master']);
    assert.equal(modelCalls.length, 2, 'each workspace fetches once and caches under its own tenant key');
    assert.equal(provisionCalls.length, 2, 'workspace B provisioned once on first use');
  });
});
