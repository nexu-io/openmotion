import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import { createStudioFileMutationsRoutes } from '../../src/studio/routes/file-mutations.ts';
import { createStudioGsapRoutes } from '../../src/studio/routes/gsap.ts';
import { SEMANTIC_EDIT_BODY_LIMIT } from '../../src/studio/routes/semantic-edit-body-limit.ts';
import { MAX_TEXT_FILE_BYTES } from '../../src/services/project-files-service.ts';
import type { DisklessStudioDeps, StudioVariables } from '../../src/studio/context.ts';

// The deps object is intentionally empty: an oversized request must be rejected by the body limit
// before any handler runs, so the handlers never touch it.
type StudioRouter = Hono<{ Variables: StudioVariables }>;

function createApp(factory: (deps: DisklessStudioDeps) => StudioRouter): StudioRouter {
  const app = new Hono<{ Variables: StudioVariables }>();
  // The empty deps object cannot serve a request; map that handler failure to 500 so the test
  // asserts on the status instead of a thrown error.
  app.onError((_error, c) => c.text('handler reached', 500));
  app.route('/', factory({} as DisklessStudioDeps));
  return app;
}

function oversizedStream(totalBytes: number): ReadableStream<Uint8Array> {
  const chunk = new Uint8Array(1024 * 1024);
  let sent = 0;
  return new ReadableStream({
    pull(controller) {
      if (sent >= totalBytes) {
        controller.close();
        return;
      }
      const remaining = totalBytes - sent;
      const slice = remaining >= chunk.byteLength ? chunk : chunk.subarray(0, remaining);
      sent += slice.byteLength;
      controller.enqueue(slice);
    },
  });
}

const projectId = randomUUID();

/** A declared `content-length` over the limit exercises Hono's header pre-check. */
const oversizedDeclaredRequest = (path: string) => {
  const total = SEMANTIC_EDIT_BODY_LIMIT + 1;
  return new Request(`http://studio.test${path}`, {
    method: 'POST',
    headers: { 'content-length': String(total), 'content-type': 'application/json' },
    body: oversizedStream(total),
    duplex: 'half',
  } as RequestInit & { duplex: 'half' });
};

/**
 * A chunked body carries no `content-length`, so the limit is only enforced while the stream is
 * read. The handlers wrap the parse in `c.req.json().catch(() => null)`, so this also proves the
 * read failure surfaces as a 413 rather than being swallowed into a null body.
 */
const oversizedChunkedRequest = (path: string) =>
  new Request(`http://studio.test${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: oversizedStream(SEMANTIC_EDIT_BODY_LIMIT + 1),
    duplex: 'half',
  } as RequestInit & { duplex: 'half' });

const smallRequest = (path: string) =>
  new Request(`http://studio.test${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ target: { id: 'layer' }, operations: [] }),
  });

const assertOversizedRejected = async (
  app: StudioRouter,
  path: string,
  build = oversizedDeclaredRequest,
) => {
  const response = await app.fetch(build(path));
  assert.equal(response.status, 413, `expected 413 for ${path}`);
  const payload = (await response.json()) as { error?: string; maxBytes?: number };
  assert.equal(payload.maxBytes, SEMANTIC_EDIT_BODY_LIMIT);
  assert.match(payload.error ?? '', /exceeds/i);
};

test('the semantic edit limit stays above the accepted document text size', () => {
  // Semantic edit bodies carry no document text, but the constant must not fall below the text
  // write limit the sibling Studio routes accept, or a legitimate edit could be refused before
  // validation. Comparing against MAX_TEXT_FILE_BYTES keeps the invariant meaningful.
  assert.ok(
    SEMANTIC_EDIT_BODY_LIMIT > MAX_TEXT_FILE_BYTES,
    'the semantic edit request limit must exceed the accepted text size',
  );
});

test('file-mutation routes reject an oversized body before reading it', async () => {
  const app = createApp(createStudioFileMutationsRoutes);
  await assertOversizedRejected(app, `/api/projects/${projectId}/file-mutations/patch-element/index.html`);
  await assertOversizedRejected(app, `/api/projects/${projectId}/file-mutations/batch`);
  await assertOversizedRejected(app, `/api/projects/${projectId}/file-mutations/split-element/index.html`);
});

test('gsap mutation and rollback routes reject an oversized body before reading it', async () => {
  const app = createApp(createStudioGsapRoutes);
  await assertOversizedRejected(app, `/api/projects/${projectId}/gsap-mutations`);
  await assertOversizedRejected(app, `/api/projects/${projectId}/gsap-mutation-batch`);
  await assertOversizedRejected(app, `/api/projects/${projectId}/gsap-mutation-rollback`);
});

test('the limit is enforced while a chunked body is read, without a content-length header', async () => {
  const gsap = createApp(createStudioGsapRoutes);
  await assertOversizedRejected(gsap, `/api/projects/${projectId}/gsap-mutations`, oversizedChunkedRequest);

  const mutations = createApp(createStudioFileMutationsRoutes);
  await assertOversizedRejected(
    mutations,
    `/api/projects/${projectId}/file-mutations/batch`,
    oversizedChunkedRequest,
  );
});

test('the file-suffixed GSAP routes Studio calls are covered too', async () => {
  const app = createApp(createStudioGsapRoutes);
  await assertOversizedRejected(app, `/api/projects/${projectId}/gsap-mutations/index.html`);
  await assertOversizedRejected(app, `/api/projects/${projectId}/gsap-mutation-rollback/index.html`);
});

test('a normal-sized body still reaches the handler instead of being refused', async () => {
  const gsap = createApp(createStudioGsapRoutes);
  const gsapResponse = await gsap.fetch(smallRequest(`/api/projects/${projectId}/gsap-mutations`));
  assert.equal(gsapResponse.status, 500, 'the empty deps stub should reach the handler error mapping');

  const mutations = createApp(createStudioFileMutationsRoutes);
  const mutationResponse = await mutations.fetch(
    smallRequest(`/api/projects/${projectId}/file-mutations/batch`),
  );
  assert.equal(mutationResponse.status, 500, 'the empty deps stub should reach the handler error mapping');
});