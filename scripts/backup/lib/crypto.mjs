/**
 * Backup cryptography for the KERIFEM Backup & Recovery System.
 *
 * Format (`KERIFEMBK1`):
 *   [ 10-byte magic "KERIFEMBK1" ][ 12-byte IV ][ 16-byte GCM auth tag ][ ciphertext ]
 *
 * Hard rules (by design, not convention):
 *   - BACKUP_ENCRYPTION_KEY is MANDATORY. Missing/invalid key => throw.
 *   - Encryption failure => throw. There is NO plaintext fallback anywhere.
 *   - SHA-256 is computed on the plaintext bundle (recorded in the manifest)
 *     and on the encrypted artifact (sidecar .sha256 file).
 */
import crypto from 'node:crypto';

export const ENCRYPTION_ALGORITHM = 'AES-256-GCM';
export const CHECKSUM_ALGORITHM = 'SHA-256';

export const MAGIC = Buffer.from('KERIFEMBK1', 'ascii'); // 10 bytes
export const IV_BYTES = 12;
export const TAG_BYTES = 16;
export const KEY_BYTES = 32;

/** Parse the operator-provided key. Accepts 64-char hex or base64 (anywhere ≥ 32 bytes decoded exactly 32). Throws on anything else. */
export function parseEncryptionKey(raw) {
  if (!raw || typeof raw !== 'string' || raw.trim().length === 0) {
    throw new Error(
      'BACKUP_ENCRYPTION_KEY is not set. Refusing to back up without encryption (no plaintext fallback).',
    );
  }
  const trimmed = raw.trim();
  let key = null;
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    key = Buffer.from(trimmed, 'hex');
  } else {
    try {
      const decoded = Buffer.from(trimmed, 'base64');
      if (decoded.length === KEY_BYTES) key = decoded;
    } catch {
      key = null;
    }
  }
  if (!key || key.length !== KEY_BYTES) {
    throw new Error(
      'BACKUP_ENCRYPTION_KEY must be 64 hex characters (32 bytes) or base64 of exactly 32 bytes. Generate with: openssl rand -hex 32',
    );
  }
  return key;
}

/** True when the buffer looks like an encrypted KERIFEM backup artifact. */
export function isEncryptedArtifact(buffer) {
  return (
    Buffer.isBuffer(buffer) &&
    buffer.length > MAGIC.length + IV_BYTES + TAG_BYTES &&
    buffer.subarray(0, MAGIC.length).equals(MAGIC)
  );
}

/** Encrypt plaintext Buffer -> artifact Buffer. Throws on any failure. */
export function encryptBackup(plaintext, key) {
  if (!Buffer.isBuffer(plaintext)) throw new TypeError('plaintext must be a Buffer');
  if (!Buffer.isBuffer(key) || key.length !== KEY_BYTES) {
    throw new Error('encryptBackup requires a 32-byte key (see parseEncryptionKey)');
  }
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv, { authTagLength: TAG_BYTES });
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([MAGIC, iv, tag, ciphertext]);
}

/** Decrypt artifact Buffer -> plaintext Buffer. Throws on wrong key, truncation or tampering. */
export function decryptBackup(artifact, key) {
  if (!Buffer.isBuffer(artifact)) throw new TypeError('artifact must be a Buffer');
  if (!Buffer.isBuffer(key) || key.length !== KEY_BYTES) {
    throw new Error('decryptBackup requires a 32-byte key');
  }
  if (!isEncryptedArtifact(artifact)) {
    throw new Error('Not a KERIFEM encrypted backup (magic header KERIFEMBK1 missing)');
  }
  const iv = artifact.subarray(MAGIC.length, MAGIC.length + IV_BYTES);
  const tagStart = MAGIC.length + IV_BYTES;
  const tag = artifact.subarray(tagStart, tagStart + TAG_BYTES);
  const ciphertext = artifact.subarray(tagStart + TAG_BYTES);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv, { authTagLength: TAG_BYTES });
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]); // GCM auth failure throws here
}

export function sha256Hex(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

/** Streaming SHA-256 for large files. */
export async function sha256FileHex(path) {
  const { createHash } = await import('node:crypto');
  const { createReadStream } = await import('node:fs');
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    const stream = createReadStream(path);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}
