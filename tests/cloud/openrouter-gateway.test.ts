import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import {
  buildGatewayStatus,
  createPlatformModelGateway,
  type GatewayCallContext,
  type GatewaySubmitInput,
} from '../../src/services/model-gateway.ts';
import { OpenRouterModelGateway } from '../../src/services/openrouter-adapter.ts';
import { generationOptions, modelDefaults } from '../../shared/generation-options.ts';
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

test('k8s manifests project OpenRouter settings into api and worker-media via optional refs', async () => {
  const read = (file: string) => readFile(path.resolve('deploy', file), 'utf8');
  const [configmap, secret, compose, renderWorker] = await Promise.all([
    read('k8s/configmap.yaml'),
    read('k8s/secret.example.yaml'),
    read('docker-compose.yml'),
    read('k8s/worker-render-deployment.yaml'),
  ]);
  const nonSecret = ['OPENROUTER_API_URL', 'OPENROUTER_HTTP_REFERER', 'OPENROUTER_APP_TITLE'];
  for (const key of nonSecret) {
    const value = configmap.match(new RegExp(`^ {2}${key}: "([^"]+)"$`, 'm'))?.[1];
    assert.ok(value, `configmap must define ${key}`);
    assert.ok(compose.includes(`${key}: \${${key}:-${value}}`), `${key} default must match docker-compose`);
  }
  assert.doesNotMatch(configmap, /OPENROUTER_API_KEY:/, 'the API key belongs in the Secret, not the ConfigMap');
  assert.match(secret, /^ {2}OPENROUTER_API_KEY: "CHANGE_ME_[A-Z_]+"$/m);
  for (const workload of ['api-deployment.yaml', 'worker-media-deployment.yaml']) {
    const manifest = await read(`k8s/${workload}`);
    assert.match(
      manifest,
      /- name: OPENROUTER_API_KEY\s+valueFrom:\s+secretKeyRef:\s+name: openmotion-secrets\s+key: OPENROUTER_API_KEY\s+optional: true\n/,
      `${workload} must read OPENROUTER_API_KEY from an optional secret ref`,
    );
    for (const key of nonSecret) {
      assert.match(
        manifest,
        new RegExp(`- name: ${key}\\s+valueFrom:\\s+configMapKeyRef:\\s+name: openmotion-config\\s+key: ${key}\\s+optional: true\\n`),
        `${workload} must read ${key} from the ConfigMap`,
      );
    }
  }
  assert.doesNotMatch(renderWorker, /OPENROUTER_/, 'worker-render must never receive OpenRouter settings');
});

test('listMediaModels normalizes real OpenRouter image, video frame-role, and speech voice schemas', async () => {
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
                id: 'google/veo-3.1',
                name: 'Veo 3.1',
                supported_aspect_ratios: ['16:9', '9:16'],
                supported_resolutions: ['480p', '720p'],
                supported_durations: [4, 8],
                supported_frame_images: ['first_frame', 'last_frame'],
                generate_audio: true,
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          data: [
            {
              id: 'hexgrad/kokoro-82m',
              name: 'Kokoro',
              output_modalities: [
                {
                  type: 'audio',
                  supported_parameters: {
                    voice: { values: ['af_heart', 'bm_george'] },
                  },
                },
              ],
            },
          ],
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
  assert.equal(models[1]?.maxInputImages, 2);
  assert.deepEqual((models[1]?.nativeOptions as Record<string, unknown>)?.frame_roles, [
    'first_frame',
    'last_frame',
  ]);
  assert.equal(models[2]?.modality, 'audio');
  assert.deepEqual((models[2]?.nativeOptions as Record<string, unknown>)?.voices, ['af_heart', 'bm_george']);
  assert.equal((models[2]?.nativeOptions as Record<string, unknown>)?.default_voice, 'af_heart');

  // Discovery attaches the shared schema exactly as the OpenDesign adapter does, for Studio and MCP callers.
  for (const model of models) assert.deepEqual(model.generationOptions, generationOptions(model), model.id);
  const choicesOf = (model: (typeof models)[number] | undefined, key: string) => {
    const field = model?.generationOptions?.fields.find((f) => f.key === key);
    return { kind: field?.kind, values: field?.choices?.map((c) => c.value), default: field?.default };
  };
  assert.equal(models[0]?.generationOptions?.delivery, 'provider');
  assert.deepEqual(models[0]?.generationOptions?.fields.map((f) => f.key), ['aspect_ratio', 'resolution']);
  assert.deepEqual(choicesOf(models[0], 'aspect_ratio'), { kind: 'choice', values: ['16:9', '1:1'], default: '16:9' });
  assert.deepEqual(choicesOf(models[0], 'resolution'), { kind: 'choice', values: ['1K', '2K'], default: '1K' });
  assert.deepEqual(models[1]?.generationOptions?.fields.map((f) => f.key), ['ratio', 'resolution', 'duration', 'generate_audio']);
  assert.deepEqual(choicesOf(models[1], 'ratio'), { kind: 'choice', values: ['16:9', '9:16'], default: '16:9' });
  assert.deepEqual(choicesOf(models[1], 'resolution'), { kind: 'choice', values: ['480p', '720p'], default: '480p' });
  assert.deepEqual(choicesOf(models[1], 'duration'), { kind: 'choice', values: [4, 8], default: 4 });
  assert.deepEqual(choicesOf(models[1], 'generate_audio'), { kind: 'boolean', values: undefined, default: true });
  const ttsField = models[2]?.generationOptions?.fields[0];
  assert.equal(ttsField?.key, 'voice');
  assert.equal(ttsField?.kind, 'choice');
  assert.equal(ttsField?.default, 'af_heart');
  assert.deepEqual(
    ttsField?.choices?.map((c) => c.value),
    ['af_heart', 'bm_george'],
  );
  assert.deepEqual(modelDefaults(models[2]!), { voice: 'af_heart' });

  for (const call of seen) {
    assert.equal(call.headers.authorization, 'Bearer sk-or-test');
    assert.equal(call.headers['http-referer'], 'https://github.com/nexu-io/openmotion');
    assert.equal(call.headers['x-title'], 'OpenMotion');
    assert.equal(call.headers['x-openrouter-title'], 'OpenMotion');
  }

  const billing = await gw.getBillingSummary();
  assert.equal(billing.plan, 'Deployment OpenRouter key');
  const status = buildGatewayStatus(models, {}, billing, 'openrouter');
  assert.equal(status.providers[0]?.label, 'OpenRouter (Gateway)');
  assert.match(status.providers[0]?.reason ?? '', /OPENROUTER_API_KEY/);

  // Second call uses cache
  await gw.listMediaModels(ctx);
  assert.equal(seen.length, 3);
});

test('advertised image, video and speech options reach the OpenRouter request under the names it accepts', async () => {
  const bodies: Array<{ url: string; body: Record<string, unknown> }> = [];
  const gw = new OpenRouterModelGateway({
    apiUrl: 'https://openrouter.ai/api/v1',
    apiKey: 'sk-or-test',
    fetcher: async (url, init) => {
      const u = String(url);
      if (u.endsWith('/images/models')) {
        return Response.json({ data: [
          { id: 'acme/tier-image', supported_parameters: { resolution: { values: ['1K', '2K'] } } },
          { id: 'acme/size-image', supported_parameters: { size: { values: ['1024x1024', '1536x1024'] }, quality: { values: ['low', 'high'] } } },
        ] });
      }
      if (u.endsWith('/videos/models')) {
        return Response.json({ data: [{ id: 'acme/video', supported_aspect_ratios: ['16:9'], supported_resolutions: ['720p'], supported_durations: [5], generate_audio: true }] });
      }
      if (u.endsWith('/audio/speech/models')) return Response.json({ data: [{ id: 'acme/tts', voices: ['alloy'] }] });
      bodies.push({ url: u, body: JSON.parse(String(init?.body)) as Record<string, unknown> });
      if (u.endsWith('/images')) return Response.json({ data: [{ b64_json: Buffer.from('png').toString('base64') }] });
      if (u.endsWith('/audio/speech')) return new Response(Buffer.from('mp3'), { status: 200, headers: { 'content-type': 'audio/mpeg' } });
      return Response.json({ id: 'vid-task-1' });
    },
  });
  const models = await gw.listMediaModels(ctx);
  const byId = new Map(models.map((m) => [m.modelId, m]));
  // A tier-only image model is offered as the shared `size` choice but OpenRouter calls it `resolution`.
  const tierField = byId.get('acme/tier-image')?.generationOptions?.fields;
  assert.deepEqual(tierField?.map((f) => [f.key, f.label]), [['size', 'Resolution']]);
  assert.deepEqual(byId.get('acme/size-image')?.generationOptions?.fields.map((f) => f.key), ['size', 'quality']);

  const submit = (jobId: string, modelId: string, modality: GatewaySubmitInput['modality'], mode: GatewaySubmitInput['mode'], parameters: Record<string, unknown>) =>
    gw.submitTask(ctx, { jobId, modality, mode, modelId, prompt: 'p', parameters, inputs: [] });
  await submit('j-tier', 'acme/tier-image', 'image', 'text-to-image', { size: '2K' });
  await submit('j-size', 'acme/size-image', 'image', 'text-to-image', { size: '1536x1024', quality: 'high' });
  await submit('j-video', 'acme/video', 'video', 'text-to-video', { ratio: '16:9', resolution: '720p', duration: 5, generate_audio: false });
  await submit('j-tts', 'acme/tts', 'audio', 'text-to-speech', { voice: 'alloy' });
  const sent = (suffix: string, index = 0) => bodies.filter((b) => b.url.endsWith(suffix))[index]?.body;
  assert.equal(sent('/images', 0)?.resolution, '2K');
  assert.equal(sent('/images', 0)?.size, undefined);
  assert.equal(sent('/images', 1)?.size, '1536x1024');
  assert.equal(sent('/images', 1)?.quality, 'high');
  assert.equal(sent('/images', 1)?.resolution, undefined);
  assert.deepEqual(
    { aspect_ratio: sent('/videos')?.aspect_ratio, resolution: sent('/videos')?.resolution, duration: sent('/videos')?.duration, generate_audio: sent('/videos')?.generate_audio },
    { aspect_ratio: '16:9', resolution: '720p', duration: 5, generate_audio: false },
  );
  assert.equal(sent('/audio/speech')?.voice, 'alloy');
});

test('failed or missing synchronous image and speech results are terminal, not resumable', async () => {
  const gw = new OpenRouterModelGateway({
    apiUrl: 'https://openrouter.ai/api/v1',
    apiKey: 'sk-or-test',
    fetcher: async () => { throw new TypeError('fetch failed'); },
  });
  const failedImage = await gw.submitTask(ctx, { jobId: 'job-img-fail', modality: 'image', mode: 'text-to-image', modelId: 'acme/image', prompt: 'p', parameters: {}, inputs: [] });
  const recorded = await gw.pollTask(ctx, { modality: 'image', remoteTaskId: failedImage.remoteTaskId });
  assert.equal(recorded.status, 'failed');
  assert.equal(recorded.error?.code, 'request_state_unknown');
  assert.equal(recorded.error?.outcomeUnknown, true);
  assert.equal(recorded.error?.remoteTerminal, true);
  assert.doesNotMatch(recorded.error?.message ?? '', /original task/i);
  for (const modality of ['image', 'audio'] as const) {
    const missing = await gw.pollTask(ctx, { modality, remoteTaskId: modality === 'image' ? 'or-img-lost' : 'or-tts-lost' });
    assert.equal(missing.status, 'failed', modality);
    assert.equal(missing.error?.code, 'request_state_unknown', modality);
    assert.equal(missing.error?.remoteTerminal, true, modality);
    assert.doesNotMatch(missing.error?.message ?? '', /Inspect the original task/, modality);
  }
});

test('image generation sends resolution field, reference data URIs, releases refs/outputs, and is idempotent per jobId', async () => {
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
    parameters: { aspect_ratio: '16:9', resolution: '1K' },
    inputs: [{ remoteAssetId: ref.remoteAssetId, role: 'reference' }],
  });
  const second = await gw.submitTask(ctx, {
    jobId: 'job-img-1',
    modality: 'image',
    mode: 'text-to-image',
    modelId: 'google/gemini-3.1-flash-lite-image',
    prompt: 'a lighthouse',
    parameters: { aspect_ratio: '16:9', resolution: '1K' },
    inputs: [{ remoteAssetId: ref.remoteAssetId, role: 'reference' }],
  });

  assert.equal(postCount, 1);
  assert.equal(first.remoteTaskId, second.remoteTaskId);
  assert.equal(capturedBody.aspect_ratio, '16:9');
  assert.equal(capturedBody.resolution, '1K');
  assert.equal(capturedBody.size, undefined);
  assert.equal((capturedBody.input_references as unknown[]).length, 1);

  const poll = await gw.pollTask(ctx, { modality: 'image', remoteTaskId: first.remoteTaskId });
  assert.equal(poll.status, 'succeeded');
  assert.equal(poll.outputs?.[0]?.inlineBytes?.toString(), 'png-bytes');

  const otherWorkspace = { ...ctx, workspaceId: 'ws-2' };
  const task = { modality: 'image', remoteTaskId: first.remoteTaskId } as const;
  assert.equal((await gw.pollTask(otherWorkspace, task)).error?.code, 'request_state_unknown');
  gw.releaseTaskResult(otherWorkspace, first.remoteTaskId);
  assert.deepEqual(await gw.pollTask(ctx, task), poll);
  gw.releaseTaskResult(ctx, first.remoteTaskId);
  assert.equal((await gw.pollTask(ctx, task)).error?.code, 'request_state_unknown');
  assert.equal(postCount, 1);

  // Consumed reference cannot be reused in another task
  await assert.rejects(
    () =>
      gw.submitTask(ctx, {
        jobId: 'job-img-2',
        modality: 'image',
        mode: 'text-to-image',
        modelId: 'google/gemini-3.1-flash-lite-image',
        prompt: 'another',
        parameters: {},
        inputs: [{ remoteAssetId: ref.remoteAssetId, role: 'reference' }],
      }),
    /missing or expired/,
  );
});

test('speech generation requires text-to-speech mode and parameters.voice, and rejects oversized responses', async () => {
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

test('video preserves omitted reference role as first_frame and strips Authorization on signed storage & redirects', async () => {
  let downloadHeaders: Record<string, string> = {};
  let videoPostBody: Record<string, unknown> = {};
  const gw = new OpenRouterModelGateway({
    apiUrl: 'https://openrouter.ai/api/v1',
    apiKey: 'sk-or-test',
    fetcher: async (url, init) => {
      if (String(url).endsWith('/videos')) {
        videoPostBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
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

  const frameRef = await gw.uploadReference(ctx, {
    bytes: Buffer.from('frame-img'),
    mimeType: 'image/png',
    idempotencyKey: 'frame-1',
  });
  const extraRef = await gw.uploadReference(ctx, {
    bytes: Buffer.from('extra-img'),
    mimeType: 'image/png',
    idempotencyKey: 'extra-1',
  });

  const { remoteTaskId } = await gw.submitTask(ctx, {
    jobId: 'job-vid-1',
    modality: 'video',
    mode: 'text-to-video',
    modelId: 'google/veo-3.1',
    prompt: 'a cloud',
    parameters: { ratio: '16:9', resolution: '480p', duration: 4 },
    inputs: [
      { remoteAssetId: frameRef.remoteAssetId }, // omitted role defaults to first_frame
      { remoteAssetId: extraRef.remoteAssetId, role: 'reference' },
    ],
  });
  assert.equal(remoteTaskId, 'vid-123');
  assert.deepEqual(
    (videoPostBody.frame_images as Array<{ frame_type: string }>).map((f) => f.frame_type),
    ['first_frame'],
  );
  assert.equal((videoPostBody.input_references as unknown[]).length, 1);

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

function imageRequest(jobId: string): GatewaySubmitInput {
  return {
    jobId,
    modality: 'image',
    mode: 'text-to-image',
    modelId: 'google/gemini-3.1-flash-lite-image',
    prompt: jobId,
    parameters: {},
    inputs: [],
  };
}

function imageResponse(bytes: string): Response {
  return Response.json({ data: [{ b64_json: Buffer.from(bytes).toString('base64') }] });
}

test('reserves synchronous byte capacity before concurrent paid POSTs and never displaces their results', async () => {
  const responses: Array<() => void> = [];
  const gw = new OpenRouterModelGateway({
    apiUrl: 'https://openrouter.ai/api/v1',
    apiKey: 'sk-or-test',
    fetcher: async (_url, init) => new Promise<Response>((resolve) => {
      const { prompt } = JSON.parse(String(init?.body));
      responses.push(() => resolve(imageResponse(prompt)));
    }),
  });
  // Default concurrency (20) allocates 20 * 16 MiB = 320 MiB so all 20 concurrent workers can reserve concurrently.
  const pending = Array.from({ length: 20 }, (_, i) => gw.submitTask(ctx, imageRequest(`active-${i}`)));
  const overflow = imageRequest('overflow');
  await assert.rejects(gw.submitTask(ctx, overflow), { code: 'openrouter_capacity' });
  assert.equal(responses.length, 20, 'capacity failure must not issue a POST');
  const firstId = 'or-img-active-0';
  assert.equal((await gw.pollTask(ctx, { modality: 'image', remoteTaskId: firstId })).status, 'running');
  for (const finish of responses) finish();
  const tasks = await Promise.all(pending);
  for (const [i, task] of tasks.entries()) {
    const result = await gw.pollTask(ctx, { modality: 'image', remoteTaskId: task.remoteTaskId });
    assert.equal(result.outputs?.[0]?.inlineBytes?.toString(), `active-${i}`);
  }
  const admitted = gw.submitTask(ctx, overflow);
  assert.equal(responses.length, 21, 'settlement returns unused reserved bytes');
  responses[20]();
  await admitted;
});

test('result and reference count pressure reject admission without evicting valid records', async () => {
  let postCount = 0;
  let sentBody: Record<string, unknown> = {};
  const gw = new OpenRouterModelGateway({
    apiUrl: 'https://openrouter.ai/api/v1',
    apiKey: 'sk-or-test',
    fetcher: async (_url, init) => {
      postCount += 1;
      sentBody = JSON.parse(String(init?.body));
      return imageResponse(String(sentBody.prompt));
    },
  });
  const upload = (index: number) => gw.uploadReference(ctx, {
    bytes: Buffer.from(`ref-${index}`), mimeType: 'image/png', idempotencyKey: `ref-${index}`,
  });
  const refs = await Promise.all(Array.from({ length: 80 }, (_, i) => upload(i)));
  await assert.rejects(upload(80), { code: 'openrouter_capacity' });
  assert.equal(postCount, 0);
  const first = await gw.submitTask(ctx, { ...imageRequest('first'), inputs: [refs[0]] });
  assert.deepEqual(sentBody.input_references, [{
    type: 'image_url', image_url: { url: `data:image/png;base64,${Buffer.from('ref-0').toString('base64')}` },
  }]);
  for (let i = 1; i < 40; i += 1) await gw.submitTask(ctx, imageRequest(`result-${i}`));
  await assert.rejects(gw.submitTask(ctx, imageRequest('full')), { code: 'openrouter_capacity' });
  assert.equal(postCount, 40);
  const poll = await gw.pollTask(ctx, { modality: 'image', remoteTaskId: first.remoteTaskId });
  assert.equal(poll.outputs?.[0]?.inlineBytes?.toString(), 'first');
  gw.releaseTaskResult(ctx, first.remoteTaskId);
  await gw.submitTask(ctx, { ...imageRequest('full'), inputs: [refs[1]] });
  assert.equal(postCount, 41);
});

test('active save claims and in-flight references survive TTL and capacity pressure', async () => {
  const realNow = Date.now;
  let now = realNow();
  Date.now = () => now;
  try {
    let finish!: () => void;
    let posts = 0;
    const gw = new OpenRouterModelGateway({
      apiUrl: 'https://openrouter.ai/api/v1',
      apiKey: 'sk-or-test',
      fetcher: async () => new Promise<Response>((resolve) => {
        posts += 1;
        finish = () => resolve(imageResponse('original'));
      }),
    });
    const ref = await gw.uploadReference(ctx, { bytes: Buffer.from('in-flight'), mimeType: 'image/png', idempotencyKey: 'one' });
    const pending = gw.submitTask(ctx, { ...imageRequest('active'), inputs: [ref] });
    now += 16 * 60_000;
    // The submitted reference remains in-flight even beyond its TTL.
    for (let i = 0; i < 79; i += 1) {
      await gw.uploadReference(ctx, { bytes: Buffer.from('x'), mimeType: 'image/png', idempotencyKey: `other-${i}` });
    }
    await assert.rejects(gw.uploadReference(ctx, { bytes: Buffer.from('x'), mimeType: 'image/png', idempotencyKey: 'full' }), { code: 'openrouter_capacity' });
    finish();
    const task = await pending;
    const pollInput = { modality: 'image', remoteTaskId: task.remoteTaskId } as const;
    const claim1 = { ...ctx, retentionToken: 'claim-1' };
    const claim2 = { ...ctx, retentionToken: 'claim-2' };
    await gw.pollTask(claim1, pollInput);
    await gw.pollTask(claim2, pollInput);
    gw.retainTaskResult(claim1, task.remoteTaskId);
    now += 11 * 60_000;
    assert.equal((await gw.pollTask(claim2, pollInput)).outputs?.[0]?.inlineBytes?.toString(), 'original');
    gw.retainTaskResult(claim2, task.remoteTaskId);
    now += 11 * 60_000;
    assert.equal((await gw.pollTask(ctx, pollInput)).error?.code, 'request_state_unknown');
    assert.equal(posts, 1);
  } finally {
    Date.now = realNow;
  }
});

test('worker-owned staged references stay pinned before submit and only their owner can release them', async () => {
  const realNow = Date.now;
  let now = realNow();
  Date.now = () => now;
  try {
    let posts = 0;
    let sentBody: Record<string, unknown> = {};
    const gw = new OpenRouterModelGateway({
      apiUrl: 'https://openrouter.ai/api/v1',
      apiKey: 'sk-or-test',
      fetcher: async (_url, init) => {
        posts += 1;
        sentBody = JSON.parse(String(init?.body));
        return imageResponse('image');
      },
    });
    const owner = { ...ctx, retentionToken: 'upload-owner' };
    const other = { ...ctx, retentionToken: 'other-claim' };
    const upload = (context: GatewayCallContext, name: string) => gw.uploadReference(context, {
      bytes: Buffer.from(name), mimeType: 'image/png', idempotencyKey: name,
    });
    const first = await upload(owner, 'first');
    now += 16 * 60_000;
    // An unrelated upload runs pruning while the owner is still staging later inputs.
    const otherRef = await upload(other, 'other');
    const second = await upload(owner, 'second');
    gw.releaseReferences(other, [first.remoteAssetId]);
    gw.releaseReferences({ ...owner, workspaceId: 'other-workspace' }, [first.remoteAssetId]);
    await assert.rejects(gw.submitTask(other, { ...imageRequest('other-job'), inputs: [first] }), /missing or expired/);
    assert.equal(posts, 0);
    await gw.submitTask(owner, { ...imageRequest('owned-job'), inputs: [first, second] });
    assert.deepEqual(sentBody.input_references, ['first', 'second'].map((value) => ({
      type: 'image_url', image_url: { url: `data:image/png;base64,${Buffer.from(value).toString('base64')}` },
    })));
    assert.equal(posts, 1);
    gw.releaseReferences(owner, [otherRef.remoteAssetId]);
    await gw.submitTask(other, { ...imageRequest('other-job'), inputs: [otherRef] });
    assert.equal(posts, 2);
  } finally {
    Date.now = realNow;
  }
});

test('confirmed save defers result release until every overlapping claim stops using it', async () => {
  const realNow = Date.now;
  let now = realNow();
  Date.now = () => now;
  try {
    let posts = 0;
    const gw = new OpenRouterModelGateway({
      apiUrl: 'https://openrouter.ai/api/v1',
      apiKey: 'sk-or-test',
      fetcher: async () => { posts += 1; return imageResponse('paid'); },
    });
    const task = await gw.submitTask(ctx, imageRequest('overlapping'));
    const input = { modality: 'image', remoteTaskId: task.remoteTaskId } as const;
    const claimA = { ...ctx, retentionToken: 'claim-A' };
    const claimB = { ...ctx, retentionToken: 'claim-B' };
    await gw.pollTask(claimA, input);
    await gw.pollTask(claimB, input);
    gw.releaseTaskResult(claimA, task.remoteTaskId);
    gw.retainTaskResult(claimA, task.remoteTaskId); // A's finally must not release B's pin.
    now += 11 * 60_000;
    assert.equal((await gw.pollTask(claimB, input)).outputs?.[0]?.inlineBytes?.toString(), 'paid');
    // B's local save fails after A committed cancellation. Its retry must still see the paid result.
    gw.retainTaskResult(claimB, task.remoteTaskId);
    const retry = { ...ctx, retentionToken: 'retry' };
    assert.equal((await gw.pollTask(retry, input)).outputs?.[0]?.inlineBytes?.toString(), 'paid');
    gw.releaseTaskResult(retry, task.remoteTaskId);
    assert.equal((await gw.pollTask(ctx, input)).error?.code, 'request_state_unknown');
    assert.equal(posts, 1);
  } finally {
    Date.now = realNow;
  }
});


test('tokenless polling does not extend an idle retained result lifetime', async () => {
  const realNow = Date.now;
  let now = realNow();
  Date.now = () => now;
  try {
    const gw = new OpenRouterModelGateway({
      apiUrl: 'https://openrouter.ai/api/v1',
      apiKey: 'sk-or-test',
      fetcher: async () => imageResponse('paid'),
    });
    const task = await gw.submitTask(ctx, imageRequest('tokenless'));
    const input = { modality: 'image', remoteTaskId: task.remoteTaskId } as const;
    const claim = { ...ctx, retentionToken: 'claim' };
    await gw.pollTask(claim, input);
    gw.retainTaskResult(claim, task.remoteTaskId);
    now += 9 * 60_000;
    assert.equal((await gw.pollTask(ctx, input)).outputs?.[0]?.inlineBytes?.toString(), 'paid');
    now += 2 * 60_000;
    assert.equal((await gw.pollTask(ctx, input)).error?.code, 'request_state_unknown');
  } finally {
    Date.now = realNow;
  }
});


test('unpolled sync results expire after TTL and pre-poll pins survive release until unpinned', async () => {
  const realNow = Date.now;
  let now = realNow();
  Date.now = () => now;
  try {
    const gw = new OpenRouterModelGateway({
      apiUrl: 'https://openrouter.ai/api/v1',
      apiKey: 'sk-or-test',
      fetcher: async () => imageResponse('paid'),
    });

    const unpolled = await gw.submitTask(ctx, imageRequest('unpolled'));
    now += 11 * 60_000;
    assert.equal(
      (await gw.pollTask(ctx, { modality: 'image', remoteTaskId: unpolled.remoteTaskId })).error?.code,
      'request_state_unknown',
    );

    const task = await gw.submitTask(ctx, imageRequest('pinned-before-poll'));
    const input = { modality: 'image', remoteTaskId: task.remoteTaskId } as const;
    const claimA = { ...ctx, retentionToken: 'claim-A' };
    const claimB = { ...ctx, retentionToken: 'claim-B' };
    await gw.pollTask(claimA, input);
    gw.pinTaskResult(claimB, { jobId: 'pinned-before-poll' });
    gw.releaseTaskResult(claimA, task.remoteTaskId);
    now += 11 * 60_000;
    assert.equal((await gw.pollTask(claimB, input)).outputs?.[0]?.inlineBytes?.toString(), 'paid');
    gw.retainTaskResult(claimB, '', { jobId: 'pinned-before-poll' });
    now += 11 * 60_000;
    assert.equal((await gw.pollTask(ctx, input)).error?.code, 'request_state_unknown');
  } finally {
    Date.now = realNow;
  }
});

test('createPlatformModelGateway scales sync capacity and stored refs from MEDIA_CONCURRENCY', async () => {
  const pending: Array<() => void> = [];
  const gw = createPlatformModelGateway(
    parseConfig({
      AUTH_MODE: 'dev',
      DATABASE_URL: 'postgres://localhost/test',
      REDIS_URL: 'redis://localhost:6379',
      S3_ENDPOINT: 'http://localhost:9000',
      S3_ACCESS_KEY_ID: 'key',
      S3_SECRET_ACCESS_KEY: 'secret',
      MODEL_GATEWAY_MODE: 'openrouter',
      OPENROUTER_API_KEY: 'sk-or-test',
      MEDIA_CONCURRENCY: '35',
    }),
    {
      openrouter: {
        fetcher: async (_url, init) => new Promise<Response>((resolve) => {
          const { prompt } = JSON.parse(String(init?.body));
          pending.push(() => resolve(imageResponse(prompt)));
        }),
      },
    },
  );
  // All 35 concurrent sync jobs must reserve concurrently without openrouter_capacity.
  const tasks = Array.from({ length: 35 }, (_, i) => gw.submitTask(ctx, imageRequest(`c-${i}`)));
  await assert.rejects(gw.submitTask(ctx, imageRequest('overflow')), { code: 'openrouter_capacity' });
  assert.equal(pending.length, 35);
  for (const finish of pending) finish();
  await Promise.all(tasks);
  // References scale to concurrency * 4 = 140.
  const refs = await Promise.all(
    Array.from({ length: 140 }, (_, i) =>
      gw.uploadReference(ctx, { bytes: Buffer.from(`r-${i}`), mimeType: 'image/png', idempotencyKey: `r-${i}` }),
    ),
  );
  assert.equal(refs.length, 140);
  await assert.rejects(
    gw.uploadReference(ctx, { bytes: Buffer.from('r-extra'), mimeType: 'image/png', idempotencyKey: 'r-extra' }),
    { code: 'openrouter_capacity' },
  );
});

test('default concurrency stages max-size multi-megabyte references and enforces per-job reference cap', async () => {
  const gw = createPlatformModelGateway(
    parseConfig({
      AUTH_MODE: 'dev',
      DATABASE_URL: 'postgres://localhost/test',
      REDIS_URL: 'redis://localhost:6379',
      S3_ENDPOINT: 'http://localhost:9000',
      S3_ACCESS_KEY_ID: 'key',
      S3_SECRET_ACCESS_KEY: 'secret',
      MODEL_GATEWAY_MODE: 'openrouter',
      OPENROUTER_API_KEY: 'sk-or-test',
    }),
    {
      openrouter: {
        fetcher: async (url) => {
          if (String(url).endsWith('/images/models')) {
            return Response.json({
              data: [{
                id: 'vendor/many-refs',
                name: 'Many Refs',
                supported_parameters: { input_references: { max: 12 } },
              }],
            });
          }
          if (String(url).endsWith('/videos/models')) {
            return Response.json({ data: [] });
          }
          if (String(url).endsWith('/audio/speech/models')) {
            return Response.json({ data: [] });
          }
          return imageResponse('ok');
        },
      },
    },
  );

  // Advertised max_input_images is capped to the per-job limit (4).
  const models = await gw.listMediaModels(ctx);
  assert.equal(models[0]?.maxInputImages, 4);

  // Source images above 4 MiB are rejected as asset_too_large.
  await assert.rejects(
    gw.uploadReference(ctx, {
      bytes: Buffer.alloc(4 * 1024 * 1024 + 1, 1),
      mimeType: 'image/png',
      idempotencyKey: 'too-big',
    }),
    { code: 'asset_too_large' },
  );

  // All 20 default-concurrency jobs can simultaneously stage 4 maximum-size (4 MiB) references (~853 MiB accounted).
  const fourMiB = Buffer.alloc(4 * 1024 * 1024, 7);
  const allRefs: Array<{ remoteAssetId: string }> = [];
  for (let i = 0; i < 80; i += 1) {
    allRefs.push(
      await gw.uploadReference(ctx, {
        bytes: fourMiB,
        mimeType: 'image/png',
        idempotencyKey: `mb-${i}`,
      }),
    );
  }
  assert.equal(allRefs.length, 80);

  // Submitting more than 4 references for a single job fails with invalid_request.
  await assert.rejects(
    gw.submitTask(ctx, { ...imageRequest('too-many-refs'), inputs: allRefs.slice(0, 5) }),
    { code: 'invalid_request' },
  );

  // All 20 jobs with 4 maximum-size references each submit without openrouter_capacity.
  await Promise.all(
    Array.from({ length: 20 }, (_, jobIdx) =>
      gw.submitTask(ctx, {
        ...imageRequest(`mb-job-${jobIdx}`),
        inputs: allRefs.slice(jobIdx * 4, jobIdx * 4 + 4),
      }),
    ),
  );
});

test('reserves retained capacity before sending a synchronous request that could exceed it', async () => {
  let posts = 0;
  const output = Buffer.alloc(15 * 1024 * 1024);
  const gw = new OpenRouterModelGateway({
    apiUrl: 'https://openrouter.ai/api/v1',
    apiKey: 'sk-or-test',
    workerConcurrency: 1,
    maxSyncTasks: 10,
    maxRetainedSyncTaskBytes: 128 * 1024 * 1024,
    fetcher: async () => {
      posts += 1;
      return new Response(output, { headers: { 'content-type': 'audio/mpeg' } });
    },
  });
  const speech = (i: number): GatewaySubmitInput => ({
    jobId: `retained-${i}`, modality: 'audio', mode: 'text-to-speech', modelId: 'test/tts',
    prompt: 'hello', parameters: { voice: 'alloy' }, inputs: [],
  });
  const retained = [];
  for (let i = 0; i < 8; i++) retained.push(await gw.submitTask(ctx, speech(i)));
  await assert.rejects(gw.submitTask(ctx, speech(8)), { code: 'openrouter_capacity' });
  assert.equal(posts, 8, 'the ninth result must not be paid for if it could exceed the budget');
  for (const { remoteTaskId } of retained) {
    const result = await gw.pollTask(ctx, { modality: 'audio', remoteTaskId });
    assert.equal(result.outputs?.[0]?.inlineBytes?.byteLength, output.byteLength);
  }
  gw.releaseTaskResult(ctx, retained[0].remoteTaskId);
  const { remoteTaskId } = await gw.submitTask(ctx, speech(8));
  assert.equal(posts, 9);
  assert.equal((await gw.pollTask(ctx, { modality: 'audio', remoteTaskId })).status, 'succeeded');
});

test('failed results use only their actual reserved bytes and are dropped when unpinned', async () => {
  const responses: Array<() => void> = [];
  let failNext = true;
  const gw = new OpenRouterModelGateway({
    apiUrl: 'https://openrouter.ai/api/v1',
    apiKey: 'sk-or-test',
    maxRetainedSyncTaskBytes: 321 * 1024 * 1024,
    fetcher: async (_url, init) => {
      if (failNext) {
        failNext = false;
        return Response.json({ data: [] }); // a paid response with no image settles as a small failed record
      }
      return new Promise<Response>((resolve) => {
        const { prompt } = JSON.parse(String(init?.body));
        responses.push(() => resolve(imageResponse(prompt)));
      });
    },
  });
  const claim = { ...ctx, retentionToken: 'claim-failed' };
  const failed = await gw.submitTask(claim, imageRequest('failed-0'));
  assert.equal((await gw.pollTask(claim, { modality: 'image', remoteTaskId: failed.remoteTaskId })).status, 'failed');

  // The small failed record fits alongside 20 full-size reservations, not as another 16 MiB reservation.
  const pending = Array.from({ length: 20 }, (_, i) => gw.submitTask(ctx, imageRequest(`active-${i}`)));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(responses.length, 20, 'a retained failed record must not block the 20th concurrent job');

  // Once its claim lets go, the failed record has nothing to save or retry, so it is dropped.
  gw.retainTaskResult(claim, failed.remoteTaskId, { jobId: 'failed-0' });
  assert.equal(
    (await gw.pollTask(ctx, { modality: 'image', remoteTaskId: failed.remoteTaskId })).error?.code,
    'request_state_unknown',
  );
  for (const finish of responses) finish();
  await Promise.all(pending);
});

test('video frame roles are validated from the cached catalogue when the worker passes no model', async () => {
  let videoPosts = 0;
  const gw = new OpenRouterModelGateway({
    apiUrl: 'https://openrouter.ai/api/v1',
    apiKey: 'sk-or-test',
    fetcher: async (url) => {
      if (String(url).endsWith('/videos/models')) {
        return Response.json({
          data: [{ id: 'test/first-frame-only', name: 'First frame only', supported_frame_images: ['first_frame'] }],
        });
      }
      if (String(url).endsWith('/models')) return Response.json({ data: [] });
      videoPosts += 1;
      return new Response(JSON.stringify({ id: 'vid-1' }), { status: 202 });
    },
  });
  const upload = (key: string) => gw.uploadReference(ctx, { bytes: Buffer.from('frame'), mimeType: 'image/png', idempotencyKey: key });
  const request = (jobId: string, role: 'first_frame' | 'last_frame', frame: { remoteAssetId: string }): GatewaySubmitInput => ({
    jobId,
    modality: 'video',
    mode: 'text-to-video',
    modelId: 'test/first-frame-only',
    prompt: 'clip',
    parameters: {},
    inputs: [{ remoteAssetId: frame.remoteAssetId, role }],
  });
  await assert.rejects(gw.submitTask(ctx, request('job-last', 'last_frame', await upload('f-1'))), {
    code: 'invalid_request',
    message: /does not support frame role 'last_frame'/,
  });
  assert.equal(videoPosts, 0, 'an unsupported frame role is rejected before the paid POST');
  await gw.submitTask(ctx, request('job-first', 'first_frame', await upload('f-2')));
  assert.equal(videoPosts, 1);
});

test('OpenRouter mode errors name the deployment key and OpenRouter, not OpenDesign', async () => {
  for (const [status, code, pattern] of [
    [402, 'insufficient_balance', /OpenRouter credits/],
    [401, 'unauthorized', /OPENROUTER_API_KEY/],
    [403, 'forbidden_api_key', /OPENROUTER_API_KEY/],
    [429, 'rate_limited', /OpenRouter rate limit/],
  ] as const) {
    const gw = new OpenRouterModelGateway({
      apiUrl: 'https://openrouter.ai/api/v1',
      apiKey: 'sk-or-test',
      fetcher: async (url) => {
        if (String(url).endsWith('/models')) return Response.json({ data: [] });
        return new Response(JSON.stringify({ error: { message: 'fixture' } }), { status });
      },
    });
    const video: GatewaySubmitInput = {
      jobId: `job-${status}`, modality: 'video', mode: 'text-to-video', modelId: 'test/video', prompt: 'clip', parameters: {}, inputs: [],
    };
    const err = await gw.submitTask(ctx, video).then(() => undefined, (e: unknown) => e as Error & { code?: string });
    assert.equal(err?.code, code, String(status));
    assert.match(err?.message ?? '', pattern, String(status));
    assert.doesNotMatch(err?.message ?? '', /OpenDesign/, String(status));

    const speech = await gw.submitTask(ctx, {
      jobId: `tts-${status}`, modality: 'audio', mode: 'text-to-speech', modelId: 'test/tts', prompt: 'hi', parameters: { voice: 'v' }, inputs: [],
    });
    const polled = await gw.pollTask(ctx, { modality: 'audio', remoteTaskId: speech.remoteTaskId });
    assert.equal(polled.error?.code, code, `speech ${status}`);
    assert.doesNotMatch(polled.error?.message ?? '', /OpenDesign/, `speech ${status}`);
  }
  const gw = new OpenRouterModelGateway({ apiUrl: 'https://openrouter.ai/api/v1', apiKey: 'sk-or-test', fetcher: async () => Response.json({}) });
  const missing = await gw.pollTask(ctx, { modality: 'image', remoteTaskId: 'or-img-unknown' });
  assert.match(missing.error?.message ?? '', /^OpenRouter could not confirm/);
  await assert.rejects(
    gw.uploadReference(ctx, { bytes: Buffer.alloc(5 * 1024 * 1024), mimeType: 'image/png', idempotencyKey: 'big' }),
    { code: 'asset_too_large', message: /OpenRouter gateway upload size limit/ },
  );
});
