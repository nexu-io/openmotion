import type { Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { CloudError } from '../contracts/errors.ts';

/** JSON payloads on product routes are small; keep the shared API process from buffering more. */
export const MAX_PRODUCT_JSON_BYTES = 2 * 1024 * 1024;

export function jsonBodyLimit(maxSize = MAX_PRODUCT_JSON_BYTES) {
  return bodyLimit({
    maxSize,
    onError: (c: Context) =>
      c.json(
        new CloudError('INVALID_ARGUMENT', 'Payload Too Large', { status: 413, applied: false }).toJSON(),
        413,
      ),
  });
}