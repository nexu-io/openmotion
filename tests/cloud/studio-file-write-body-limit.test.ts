import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import { createStudioFilesRoutes, PROJECT_FILE_WRITE_BODY_LIMIT } from '../../src/studio/routes/files.ts';
import { MAX_TEXT_FILE_BYTES } from '../../src/services/project-files-service.ts';

// The deps object is intentionally empty: an oversized request must be rejected by the body limit
// before any handler runs, so the handlers never touch it.
function createApp(): Hono {
  const app = new Hono();
  // The empty deps object cannot serve a request; map that handler failure to 500 so the test
  // asserts on the status instead of a thrown error.
  app.onError((_error, c) => c.text('handler reached', 500));
  app.route('/', createStudioFilesRoutes({} as never));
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

const projectId = '00000000-0000-4000-8000-0000000000aa';

test('the raw file write limit stays above the text file limit so legitimate writes are unaffected', () => {
  assert.ok(
    PROJECT_FILE_WRITE_BODY_LIMIT > MAX_TEXT_FILE_BYTES,
    'the request limit must exceed the accepted text size to allow JSON escaping overhead',
  );
});

test('project file writes reject an oversized body before reading it into memory', async () => {
  const app = createApp();
  const total = PROJECT_FILE_WRITE_BODY_LIMIT + 1;
  const response = await app.request(`/api/projects/${projectId}/files/index.html`, {
    method: 'PUT',
    headers: { 'content-length': String(total), 'content-type': 'text/html' },
    body: oversizedStream(total),
    duplex: 'half',
  } as RequestInit & { duplex: 'half' });

  assert.equal(response.status, 413);
  const payload = (await response.json()) as { error?: string; maxBytes?: number };
  assert.equal(payload.maxBytes, PROJECT_FILE_WRITE_BODY_LIMIT);
  assert.match(payload.error ?? '', /exceeds/i);
});

test('project file creation rejects an oversized body with the same limit', async () => {
  const app = createApp();
  const total = PROJECT_FILE_WRITE_BODY_LIMIT + 1;
  const response = await app.request(`/api/projects/${projectId}/files/new.html`, {
    method: 'POST',
    headers: { 'content-length': String(total), 'content-type': 'text/html' },
    body: oversizedStream(total),
    duplex: 'half',
  } as RequestInit & { duplex: 'half' });

  assert.equal(response.status, 413);
});

test('project file rename rejects an oversized JSON body', async () => {
  const app = createApp();
  const total = PROJECT_FILE_WRITE_BODY_LIMIT + 1;
  const response = await app.request(`/api/projects/${projectId}/files/index.html`, {
    method: 'PATCH',
    headers: { 'content-length': String(total), 'content-type': 'application/json' },
    body: oversizedStream(total),
    duplex: 'half',
  } as RequestInit & { duplex: 'half' });

  assert.equal(response.status, 413);
});

test('project file writes reject an oversized streamed body without a content-length header', async () => {
  const app = createApp();
  // A chunked client sends no content-length, so this exercises the counting path in the body limit
  // rather than its header pre-check. The stream stops as soon as the limit is exceeded.
  const total = PROJECT_FILE_WRITE_BODY_LIMIT + 1;
  const response = await app.request(`/api/projects/${projectId}/files/streamed.html`, {
    method: 'PUT',
    headers: { 'content-type': 'text/html' },
    body: oversizedStream(total),
    duplex: 'half',
  } as RequestInit & { duplex: 'half' });

  assert.equal(response.status, 413);
  const payload = (await response.json()) as { maxBytes?: number };
  assert.equal(payload.maxBytes, PROJECT_FILE_WRITE_BODY_LIMIT);
});

test('a request inside the limit still reaches the handler', async () => {
  const app = createApp();
  const response = await app.request(`/api/projects/${randomUUID()}/files/index.html`, {
    method: 'PUT',
    headers: { 'content-type': 'text/html' },
    body: '<html></html>',
  });

  // The empty deps object cannot serve the request, but reaching the handler (instead of a 413)
  // is what this test pins: the limit must not swallow normal-sized writes.
  assert.equal(response.status, 500);
});