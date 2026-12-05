import test from 'node:test';
import assert from 'node:assert/strict';
import { brandKitHttpError } from '../gateway/brand-http.ts';

test('brand kit errors return stable codes without leaking the raw message', () => {
  const missing = Object.assign(new Error('ENOENT: /srv/secret/brand-files/kit.json'), { code: 'ENOENT' });
  assert.deepEqual(brandKitHttpError(missing), { status: 404, error: 'Brand Kit resource not found' });

  assert.deepEqual(brandKitHttpError(new Error('BRAND_KIT_CHANGED: Read the current Brand Kit before retrying.')), {
    status: 409,
    error: 'BRAND_KIT_CHANGED',
  });
  assert.deepEqual(brandKitHttpError(new Error('REQUEST_ID_CONFLICT: This requestId belongs to another website.')), {
    status: 409,
    error: 'REQUEST_ID_CONFLICT',
  });

  const leak = new Error('fetch failed for https://internal.example/private');
  assert.deepEqual(brandKitHttpError(leak), { status: 400, error: 'Brand Kit request could not be completed' });
});
