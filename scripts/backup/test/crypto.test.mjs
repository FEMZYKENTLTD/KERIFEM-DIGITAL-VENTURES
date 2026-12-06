/** Unit tests: backup cryptography (KERIFEMBK1 / AES-256-GCM). No I/O. */
import assert from 'node:assert';
import {
  parseEncryptionKey,
  encryptBackup,
  decryptBackup,
  sha256Hex,
  isEncryptedArtifact,
  MAGIC,
} from '../lib/crypto.mjs';

const key = parseEncryptionKey('a'.repeat(64));
assert.equal(key.length, 32);
assert.equal(parseEncryptionKey(Buffer.alloc(32, 7).toString('base64')).length, 32);
for (const bad of [undefined, '', 'xyz', 'a'.repeat(63), Buffer.alloc(16).toString('base64')]) {
  assert.throws(() => parseEncryptionKey(bad), /BACKUP_ENCRYPTION_KEY/);
}

const plaintext = Buffer.from(
  'KERIFEM secret payload — enquiries, proposals, milestones ✓ unicode',
  'utf8',
);
const artifact = encryptBackup(plaintext, key);
assert.ok(isEncryptedArtifact(artifact));
assert.equal(artifact.subarray(0, MAGIC.length).toString(), 'KERIFEMBK1');
assert.deepEqual(decryptBackup(artifact, key), plaintext);

for (const flip of [
  0,
  MAGIC.length - 1,
  MAGIC.length + 3,
  MAGIC.length + 13,
  artifact.length - 1,
]) {
  const tampered = Buffer.from(artifact);
  tampered[flip] ^= 0xff;
  assert.throws(
    () => decryptBackup(tampered, key),
    undefined,
    `flip at byte ${flip} must fail auth`,
  );
}
assert.throws(() => decryptBackup(artifact, parseEncryptionKey('b'.repeat(64))));
assert.throws(() => decryptBackup(plaintext, key), /magic/);

assert.equal(
  sha256Hex(Buffer.from('abc')),
  'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
);

// Every encryption uses a fresh IV — same plaintext encrypts differently.
const twice = encryptBackup(plaintext, key);
assert.notDeepEqual(twice, artifact);
assert.deepEqual(decryptBackup(twice, key), plaintext);

console.log('crypto.test OK');
