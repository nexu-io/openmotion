import type { Context } from 'hono';
import { CloudError } from '../contracts/errors.ts';

export function assertJsonObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new CloudError('INVALID_ARGUMENT', 'Request body must be a JSON object', {
      status: 400,
      applied: false,
    });
  }
  return value as Record<string, unknown>;
}

/**
 * Parse a JSON object from raw text. A completely empty body maps to `{}` so bodyless calls keep
 * working; whitespace-only text, malformed JSON or a non-object payload is rejected instead of
 * being silently defaulted. `c.req.json()` used to reject whitespace with a 400, so treating it as
 * an empty object would turn a malformed request into a successful default-options call.
 */
export function parseJsonObjectText(raw: string): Record<string, unknown> {
  if (raw === '') return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new CloudError('INVALID_ARGUMENT', 'Invalid JSON request body', { status: 400, applied: false });
  }
  return assertJsonObject(parsed);
}

export async function readJsonObject(c: Context): Promise<Record<string, unknown>> {
  return parseJsonObjectText(await c.req.text());
}