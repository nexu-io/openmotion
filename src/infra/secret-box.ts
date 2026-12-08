import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
const AUTH_TAG_BYTES = 16;
const KEY_BYTES = 32;

export interface SecretKeyRing {
  readonly activeVersion: number;
  readonly keys: ReadonlyMap<number, Buffer>;
}

function decodeRawKeyMaterial(raw: string): Buffer {
  const trimmed = raw.trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, 'hex');
  }
  const b64 = Buffer.from(trimmed, 'base64');
  if (b64.byteLength === KEY_BYTES && b64.toString('base64').replace(/=+$/, '') === trimmed.replace(/=+$/, '')) {
    return b64;
  }
  throw new Error(
    'GATEWAY_CREDENTIAL_ENCRYPTION_KEY entries must be a 32-byte key encoded as 64 hex chars or standard base64.',
  );
}

/**
 * Parses `GATEWAY_CREDENTIAL_ENCRYPTION_KEY`:
 * - Single key: `<64-hex>` or `<base64-32-bytes>` (assigned key version 1)
 * - Versioned key ring for zero-downtime rotation: `1:<key1>,2:<key2>` (highest version is active)
 */
export function parseEncryptionKeyRing(raw: string): SecretKeyRing {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error('GATEWAY_CREDENTIAL_ENCRYPTION_KEY must not be empty.');
  }

  const keys = new Map<number, Buffer>();
  const parts = trimmed.split(',').map((part) => part.trim()).filter(Boolean);
  if (parts.length === 0) {
    throw new Error('GATEWAY_CREDENTIAL_ENCRYPTION_KEY must contain at least one key.');
  }

  let activeVersion = 0;
  for (const part of parts) {
    const colonIdx = part.indexOf(':');
    let version = 1;
    let material = part;
    if (colonIdx !== -1) {
      const verStr = part.slice(0, colonIdx).trim();
      if (!/^[1-9]\d{0,3}$/.test(verStr)) {
        throw new Error(`Invalid encryption key version "${verStr}" in GATEWAY_CREDENTIAL_ENCRYPTION_KEY.`);
      }
      version = Number(verStr);
      material = part.slice(colonIdx + 1).trim();
    } else if (parts.length > 1) {
      throw new Error('Multi-key GATEWAY_CREDENTIAL_ENCRYPTION_KEY entries must use "<version>:<key>" syntax.');
    }

    if (keys.has(version)) {
      throw new Error(`Duplicate encryption key version ${version} in GATEWAY_CREDENTIAL_ENCRYPTION_KEY.`);
    }
    keys.set(version, decodeRawKeyMaterial(material));
    if (version > activeVersion) {
      activeVersion = version;
    }
  }

  return { activeVersion, keys };
}

export function encryptSecret(
  plaintext: string,
  keyRing: SecretKeyRing,
  aad?: string,
): { ciphertext: string; keyVersion: number } {
  const version = keyRing.activeVersion;
  const key = keyRing.keys.get(version);
  if (!key || key.byteLength !== KEY_BYTES) {
    throw new Error(`Missing active encryption key version ${version}.`);
  }

  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_BYTES });
  if (aad) {
    cipher.setAAD(Buffer.from(aad, 'utf8'));
  }
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  return {
    keyVersion: version,
    ciphertext: `v${version}:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`,
  };
}

export function decryptSecret(
  envelope: string,
  keyRing: SecretKeyRing,
  aad?: string,
): string {
  const parts = envelope.split(':');
  if (parts.length !== 4 || !parts[0].startsWith('v')) {
    throw new Error('Malformed encrypted credential envelope.');
  }

  const version = Number(parts[0].slice(1));
  if (!Number.isInteger(version) || version <= 0) {
    throw new Error('Invalid key version in encrypted credential envelope.');
  }

  const key = keyRing.keys.get(version);
  if (!key || key.byteLength !== KEY_BYTES) {
    throw new Error(`Encryption key version ${version} is not available in key ring.`);
  }

  const iv = Buffer.from(parts[1], 'base64');
  const tag = Buffer.from(parts[2], 'base64');
  const ciphertext = Buffer.from(parts[3], 'base64');
  if (iv.byteLength !== IV_BYTES || tag.byteLength !== AUTH_TAG_BYTES) {
    throw new Error('Corrupt IV or auth tag in encrypted credential envelope.');
  }

  const decipher = createDecipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_BYTES });
  if (aad) {
    decipher.setAAD(Buffer.from(aad, 'utf8'));
  }
  decipher.setAuthTag(tag);
  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return plaintext.toString('utf8');
}

export function maskSecretPrefix(secret: string): string {
  const trimmed = secret.trim();
  if (trimmed.length <= 7) return '***';
  return `${trimmed.slice(0, 7)}...`;
}
