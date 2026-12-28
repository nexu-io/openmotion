import test from 'node:test';
import assert from 'node:assert/strict';
import { brandKitHttpError } from '../gateway/brand-http.ts';

test('brand kit errors keep curated guidance without leaking the raw message', () => {
  const missing = Object.assign(new Error('ENOENT: /srv/secret/brand-files/kit.json'), { code: 'ENOENT' });
  assert.deepEqual(brandKitHttpError(missing), { status: 404, error: 'Brand Kit resource not found' });

  assert.deepEqual(brandKitHttpError(new Error('BRAND_KIT_CHANGED: Read the current Brand Kit before retrying.')), {
    status: 409,
    error: 'BRAND_KIT_CHANGED: Read the current Brand Kit before retrying.',
  });
  assert.deepEqual(brandKitHttpError(new Error('REQUEST_ID_CONFLICT: This requestId belongs to another website.')), {
    status: 409,
    error: 'REQUEST_ID_CONFLICT: This requestId belongs to another Brand Kit website.',
  });

  const safe = [
    'Enter a public HTTPS website',
    'Five Brand Kits are already queued. Wait for one to finish.',
    'This Brand Kit is still processing',
    'Enter a brand name of 1–100 characters',
    'Use up to 40 brand rules, each under 2,000 characters',
    'Unsupported brand file type',
    'A Brand Kit supports 32 files and 32 MB of context',
    'Unknown brand context file',
    'Wait for this Brand Kit to stop before deleting',
  ];
  for (const message of safe) {
    assert.deepEqual(brandKitHttpError(new Error(message)), { status: 400, error: message });
  }

  const leak = new Error('fetch failed for https://internal.example/private');
  assert.deepEqual(brandKitHttpError(leak), { status: 400, error: 'Brand Kit request could not be completed' });
});