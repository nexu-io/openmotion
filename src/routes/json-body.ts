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
 * Parse a JSON object from raw text. An empty body maps to `{}` so bodyless calls keep working;
 * malformed JSON or a non-object payload is rejected instead of being silently defaulted.
 */
export function parseJsonObjectText(raw: string): Record<string, unknown> {
  if (!raw.trim()) return {};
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