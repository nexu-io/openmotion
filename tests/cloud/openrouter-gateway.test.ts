import test from 'node:test';
import assert from 'node:assert/strict';
import { createPlatformModelGateway, type GatewayCallContext } from '../../src/services/model-gateway.ts';
import { OpenRouterModelGateway } from '../../src/services/openrouter-adapter.ts';
import { generationOptions } from '../../shared/generation-options.ts';
import { parseConfig } from '../../src/infra/config.ts';

const ctx: GatewayCallContext = {
  workspaceId: 'ws-1',
  externalWorkspaceId: 'ext-ws-1',
  appUserId: 'user-1',
};

test('config keeps opendesign default and requires OPENROUTER_API_KEY when openrouter mode is selected', () => {
  const defaultCfg = parseConfig({
    AUTH_MODE: 'dev',
    DATABASE_URL: 'postgres://localhost/test',
    REDIS_URL: 'redis://localhost:6379',
    S3_ENDPOINT: 'http://localhost:9000',
    S3_ACCESS_KEY_ID: 'key',
    S3_SECRET_ACCESS_KEY: 'secret',
    OPENDESIGN_INTERNAL_API_TOKEN: 'tok',
  });
  assert.equal(defaultCfg.MODEL_GATEWAY_MODE, 'opendesign');

  assert.throws(
    () =>
      parseConfig({
        AUTH_MODE: 'dev',
        DATABASE_URL: 'postgres://localhost/test',
        REDIS_URL: 'redis://localhost:6379',
        S3_ENDPOINT: 'http://localhost:9000',
        S3_ACCESS_KEY_ID: 'key',
        S3_SECRET_ACCESS_KEY: 'secret',
        MODEL_GATEWAY_MODE: 'openrouter',
      }),
    /MODEL_GATEWAY_MODE=openrouter requires OPENROUTER_API_KEY/,
  );

  const orCfg = parseConfig({
    AUTH_MODE: 'dev',
    DATABASE_URL: 'postgres://localhost/test',
    REDIS_URL: 'redis://localhost:6379',
    S3_ENDPOINT: 'http://localhost:9000',
    S3_ACCESS_KEY_ID: 'key',
    S3_SECRET_ACCESS_KEY: 'secret',
    MODEL_GATEWAY_MODE: 'openrouter',
    OPENROUTER_API_KEY: 'sk-or-test',
  });
  const gw = createPlatformModelGateway(orCfg);
  assert.equal(gw.mode, 'openrouter');
  assert.equal(gw.providerId, 'opendesign');
});

test('listMediaModels fetches image, video, and speech catalogues with attribution headers and caches for 5 minutes', async () => {
  const seen: Array<{ url: string; headers: Record<string, string> }> = [];
  const gw = new OpenRouterModelGateway({
    apiUrl: 'https://openrouter.ai/api/v1',
    apiKey: 'sk-or-test',
    fetcher: async (url, init) => {
      const h = new Headers(init?.headers);
      seen.push({ url: String(url), headers: Object.fromEntries(h.entries()) });
      if (String(url).endsWith('/images/models')) {
        return new Response(
          JSON.stringify({
            data: [
              {
                id: 'google/gemini-3.1-flash-lite-image',
                name: 'Gemini Image',
                supported_parameters: {
                  aspect_ratio: { values: ['16:9', '1:1'] },
                  resolution: { values: ['1K', '2K'] },
                  input_references: { max: 4 },
                },
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (String(url).endsWith('/videos/models')) {
        return new Response(
          JSON.stringify({
            data: [
              {
                id: 'x-ai/grok-imagine-video-1.5-lite',
                name: 'Grok Video',
                supported_aspect_ratios: ['16:9', '9:16'],
                supported_resolutions: ['480p', '720p'],
                supported_durations: [4, 8],
                generate_audio: true,
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          data: [{ id: 'hexgrad/kokoro-82m', name: 'Kokoro', voices: ['af_heart', 'bm_george'] }],
        }),
        { status: 200 },
      );
    },
  });

  const models = await gw.listMediaModels(ctx);
  assert.equal(models.length, 3);
  assert.equal(models[0]?.id, 'opendesign:google/gemini-3.1-flash-lite-image');
  assert.equal(models[0]?.maxInputImages, 4);
  assert.equal(models[1]?.modality, 'video');
  assert.equal(models[2]?.modality, 'audio');
  assert.equal((models[2]?.nativeOptions as Record<string, unknown>)?.default_voice, 'af_heart');

  const imgFields = generationOptions(models[0]!)?.fields.map((f) => f.key);
  assert.deepEqual(imgFields, ['aspect_ratio', 'resolution']);
  const vidFields = generationOptions(models[1]!)?.fields.map((f) => f.key);
  assert.deepEqual(vidFields, ['ratio', 'resolution', 'duration', 'generate_audio']);
  const ttsFields = generationOptions(models[2]!)?.fields.map((f) => f.key);
  assert.deepEqual(ttsFields, ['voice']);

  for (const call of seen) {
    assert.equal(call.headers.authorization, 'Bearer sk-or-test');
    assert.equal(call.headers['http-referer'], 'https://github.com/nexu-io/openmotion');
    assert.equal(call.headers['x-title'], 'OpenMotion');
    assert.equal(call.headers['x-openrouter-title'], 'OpenMotion');
  }

  // Second call uses cache
  await gw.listMediaModels(ctx);
  assert.equal(seen.length, 3);
});

test('image generation sends attribution headers, reference data URIs, and is idempotent per jobId', async () => {
  let postCount = 0;
  let capturedBody: Record<string, unknown> = {};
  const gw = new OpenRouterModelGateway({
    apiUrl: 'https://openrouter.ai/api/v1',
    apiKey: 'sk-or-test',
    fetcher: async (_url, init) => {
      postCount += 1;
      capturedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(
        JSON.stringify({ data: [{ b64_json: Buffer.from('png-bytes').toString('base64'), media_type: 'image/png' }] }),
        { status: 200 },
      );
    },
  });

  const ref = await gw.uploadReference(ctx, {
    bytes: Buffer.from('ref-img'),
    mimeType: 'image/png',
    idempotencyKey: 'ref-1',
  });

  const first = await gw.submitTask(ctx, {
    jobId: 'job-img-1',
    modality: 'image',
    mode: 'text-to-image',
    modelId: 'google/gemini-3.1-flash-lite-image',
    prompt: 'a lighthouse',
    parameters: { ratio: '16:9', resolution: '1K' },
    inputs: [{ remoteAssetId: ref.remoteAssetId, role: 'reference' }],
  });
  const second = await gw.submitTask(ctx, {
    jobId: 'job-img-1',
    modality: 'image',
    mode: 'text-to-image',
    modelId: 'google/gemini-3.1-flash-lite-image',
    prompt: 'a lighthouse',
    parameters: { ratio: '16:9', resolution: '1K' },
    inputs: [{ remoteAssetId: ref.remoteAssetId, role: 'reference' }],
  });

  assert.equal(postCount, 1);
  assert.equal(first.remoteTaskId, second.remoteTaskId);
  assert.equal(capturedBody.aspect_ratio, '16:9');
  assert.equal((capturedBody.input_references as unknown[]).length, 1);

  const poll = await gw.pollTask(ctx, { modality: 'image', remoteTaskId: first.remoteTaskId });
  assert.equal(poll.status, 'succeeded');
  assert.equal(poll.outputs?.[0]?.inlineBytes?.toString(), 'png-bytes');
});

test('speech generation requires text-to-speech mode and parameters.voice, and sends attribution headers', async () => {
  let capturedHeaders: Record<string, string> = {};
  const gw = new OpenRouterModelGateway({
    apiUrl: 'https://openrouter.ai/api/v1',
    apiKey: 'sk-or-test',
    fetcher: async (_url, init) => {
      capturedHeaders = Object.fromEntries(new Headers(init?.headers).entries());
      return new Response(Buffer.from('mp3-bytes'), {
        status: 200,
        headers: { 'content-type': 'audio/mpeg' },
      });
    },
  });

  await assert.rejects(
    () =>
      gw.submitTask(ctx, {
        jobId: 'job-mus-1',
        modality: 'audio',
        mode: 'text-to-audio',
        modelId: 'hexgrad/kokoro-82m',
        prompt: 'upbeat',
        parameters: {},
        inputs: [],
      }),
    /music generation is not available/,
  );

  await assert.rejects(
    () =>
      gw.submitTask(ctx, {
        jobId: 'job-tts-0',
        modality: 'audio',
        mode: 'text-to-speech',
        modelId: 'hexgrad/kokoro-82m',
        prompt: 'hello',
        parameters: {},
        inputs: [],
      }),
    /requires parameters\.voice/,
  );

  const submitted = await gw.submitTask(ctx, {
    jobId: 'job-tts-1',
    modality: 'audio',
    mode: 'text-to-speech',
    modelId: 'hexgrad/kokoro-82m',
    prompt: 'hello',
    parameters: { voice: 'af_heart' },
    inputs: [],
  });
  assert.equal(capturedHeaders['http-referer'], 'https://github.com/nexu-io/openmotion');
  assert.equal(capturedHeaders['x-title'], 'OpenMotion');

  const poll = await gw.pollTask(ctx, { modality: 'audio', remoteTaskId: submitted.remoteTaskId });
  assert.equal(poll.status, 'succeeded');
  assert.equal(poll.outputs?.[0]?.inlineBytes?.toString(), 'mp3-bytes');
});

test('video submit, poll, and download strip Authorization on signed third-party storage URLs', async () => {
  let downloadHeaders: Record<string, string> = {};
  const gw = new OpenRouterModelGateway({
    apiUrl: 'https://openrouter.ai/api/v1',
    apiKey: 'sk-or-test',
    fetcher: async (url) => {
      if (String(url).endsWith('/videos')) {
        return new Response(JSON.stringify({ id: 'vid-123' }), { status: 202 });
      }
      return new Response(
        JSON.stringify({ status: 'completed', urls: ['https://cdn.example.com/signed.mp4'] }),
        { status: 200 },
      );
    },
    mediaStreamer: async (_url, init) => {
      downloadHeaders = Object.fromEntries(new Headers(init?.headers).entries());
      return new Response(Buffer.from('mp4-bytes'), { status: 200 });
    },
  });

  const { remoteTaskId } = await gw.submitTask(ctx, {
    jobId: 'job-vid-1',
    modality: 'video',
    mode: 'text-to-video',
    modelId: 'x-ai/grok-imagine-video-1.5-lite',
    prompt: 'a cloud',
    parameters: { ratio: '16:9', resolution: '480p', duration: 4 },
    inputs: [],
  });
  assert.equal(remoteTaskId, 'vid-123');

  const poll = await gw.pollTask(ctx, { modality: 'video', remoteTaskId });
  assert.equal(poll.status, 'succeeded');
  assert.equal(poll.outputs?.[0]?.downloadUrl, 'https://cdn.example.com/signed.mp4');

  const stream = await gw.downloadOutput(ctx, poll.outputs![0]!);
  const chunks: Uint8Array[] = [];
  for await (const c of stream) chunks.push(c);
  assert.equal(Buffer.concat(chunks).toString(), 'mp4-bytes');
  assert.equal(downloadHeaders.authorization, undefined);

  // Same-origin redirect to CDN drops Authorization
  const calls: Array<{ url: string; auth?: string }> = [];
  const redirectGw = new OpenRouterModelGateway({
    apiUrl: 'https://openrouter.ai/api/v1',
    apiKey: 'sk-or-test',
    mediaStreamer: async (url, init) => {
      const h = new Headers(init.headers);
      calls.push({ url: String(url), auth: h.get('authorization') ?? undefined });
      if (String(url).startsWith('https://openrouter.ai/')) {
        return new Response(null, { status: 302, headers: { location: 'https://cdn.example.com/final.mp4' } });
      }
      return new Response(Buffer.from('ok'), { status: 200 });
    },
  });
  const redirectStream = await redirectGw.downloadOutput(ctx, {
    downloadUrl: 'https://openrouter.ai/api/v1/videos/vid-123/content',
  });
  for await (const _ of redirectStream) {
    // drain
  }
  assert.deepEqual(calls, [
    { url: 'https://openrouter.ai/api/v1/videos/vid-123/content', auth: 'Bearer sk-or-test' },
    { url: 'https://cdn.example.com/final.mp4', auth: undefined },
  ]);
});

test('uncertain post-submit errors and missing sync tasks report request_state_unknown', async () => {
  const gw = new OpenRouterModelGateway({
    apiUrl: 'https://openrouter.ai/api/v1',
    apiKey: 'sk-or-test',
    fetcher: async () => {
      throw new Error('ECONNRESET');
    },
  });

  const { remoteTaskId } = await gw.submitTask(ctx, {
    jobId: 'job-err-1',
    modality: 'image',
    mode: 'text-to-image',
    modelId: 'google/gemini-3.1-flash-lite-image',
    prompt: 'a cloud',
    parameters: {},
    inputs: [],
  });
  const poll = await gw.pollTask(ctx, { modality: 'image', remoteTaskId });
  assert.equal(poll.status, 'failed');
  assert.equal(poll.error?.code, 'request_state_unknown');
  assert.equal(poll.error?.outcomeUnknown, true);

  const restartedPoll = await gw.pollTask(ctx, { modality: 'image', remoteTaskId: 'or-img-from-before-restart' });
  assert.equal(restartedPoll.status, 'failed');
  assert.equal(restartedPoll.error?.code, 'request_state_unknown');
});
