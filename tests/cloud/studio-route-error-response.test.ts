import assert from 'node:assert/strict';
import test from 'node:test';
import { Hono } from 'hono';
import { CloudError } from '../../src/contracts/errors.ts';
import { handleStudioError } from '../../src/studio/context.ts';

function appThrowing(error: unknown) {
  const app = new Hono();
  app.onError((thrown, c) => handleStudioError(c, thrown));
  app.get('/boom', () => {
    throw error;
  });
  return app;
}

test('studio route errors keep unexpected diagnostics server-side', async () => {
  const response = await appThrowing(new Error('ENOENT /srv/data/secret-project/index.html')).request('/boom');

  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), { code: 'INTERNAL_ERROR', error: 'Internal studio error' });
});

test('studio route errors still return CloudError payloads unchanged', async () => {
  const response = await appThrowing(
    new CloudError('VERSION_CONFLICT', 'Project changed. Reload the file and retry.', { status: 409, applied: false }),
  ).request('/boom');

  assert.equal(response.status, 409);
  assert.deepEqual(await response.json(), {
    code: 'VERSION_CONFLICT',
    error: 'Project changed. Reload the file and retry.',
    applied: false,
  });
});