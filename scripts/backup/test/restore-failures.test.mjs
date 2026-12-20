/** Process-level negative tests, all artifacts and targets synthetic. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';
import { encryptBackup, sha256Hex } from '../lib/crypto.mjs';
import { buildManifest } from '../lib/manifest.mjs';

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'kerifem-negative-'));
const stage = path.join(work, 'temp');
fs.mkdirSync(stage);
const key = Buffer.alloc(32, 17);
const root = path.join(work, 'kerifem-backup-synthetic');
fs.mkdirSync(root);
const dump = Buffer.from('synthetic dump');
fs.writeFileSync(path.join(root, 'database.dump'), dump);
const manifest = buildManifest({
  backupId: 'kerifem-backup-synthetic',
  kind: 'database',
  artifacts: [{ path: 'database.dump', bytes: dump.length, sha256: sha256Hex(dump) }],
});
const artifactPath = path.join(work, 'test.kern');
const sidecar = `${artifactPath}.sha256`;
const script = path.resolve('scripts/backup/restore.mjs');
const makeBundle = (m) => {
  fs.writeFileSync(path.join(root, 'MANIFEST.json'), JSON.stringify(m));
  const archive = path.join(work, 'bundle.tgz');
  execFileSync('tar', ['-czf', archive, '-C', work, path.basename(root)]);
  const encrypted = encryptBackup(fs.readFileSync(archive), key);
  fs.writeFileSync(artifactPath, encrypted);
  fs.writeFileSync(sidecar, `${sha256Hex(encrypted)}  test.kern\n`);
  return encrypted;
};
const run = (password = key.toString('hex')) => {
  const result = spawnSync(
    process.execPath,
    [
      script,
      '--artifact',
      artifactPath,
      '--target-url',
      'postgresql://invalid:1/unused',
      '--confirm',
      'disposable',
    ],
    {
      encoding: 'utf8',
      env: { PATH: process.env.PATH, HOME: work, TMPDIR: stage, BACKUP_ENCRYPTION_KEY: password },
    },
  );
  assert.notEqual(result.status, 0, 'invalid artifact must fail');
  assert.deepEqual(fs.readdirSync(stage), [], 'failed restore must remove staging data');
  return result.stderr;
};
try {
  const good = makeBundle(manifest);
  fs.writeFileSync(sidecar, `${'0'.repeat(64)}  test.kern\n`);
  assert.match(run(), /artifact sha256 mismatch/);
  assert.deepEqual(
    fs.readFileSync(artifactPath),
    good,
    'restore must not mutate the input artifact',
  );
  fs.writeFileSync(sidecar, `${sha256Hex(good)}  test.kern\n`);
  assert.match(run(Buffer.alloc(32, 18).toString('hex')), /FAILED/);
  const corrupt = Buffer.from(good);
  corrupt[corrupt.length - 1] ^= 1;
  fs.writeFileSync(artifactPath, corrupt);
  fs.writeFileSync(sidecar, `${sha256Hex(corrupt)}  test.kern\n`);
  assert.match(run(), /FAILED/);
  makeBundle({ ...manifest, artifacts: [{ path: 'database.dump', bytes: dump.length }] });
  assert.match(run(), /manifest verification failed:.*invalid sha256/);
  makeBundle({ ...manifest, kind: 'full' });
  assert.match(run(), /manifest verification failed:.*storage manifest is not declared/);
  // The storage index can refer to bytes not declared by the outer manifest.
  // These failures must happen before the deliberately unreachable target is contacted.
  const storageDir = path.join(root, 'storage');
  fs.mkdirSync(storageDir, { recursive: true });
  const content = Buffer.from('synthetic object');
  const object = {
    bucket: 'documents',
    path: 'missing.txt',
    bytes: content.length,
    sha256: sha256Hex(content),
  };
  const storageManifest = (objects) => {
    const bytes = Buffer.from(JSON.stringify({ buckets: [{ id: 'documents' }], objects }));
    fs.writeFileSync(path.join(storageDir, 'storage-manifest.json'), bytes);
    return buildManifest({
      backupId: 'kerifem-backup-synthetic',
      kind: 'full',
      artifacts: [
        { path: 'database.dump', bytes: dump.length, sha256: sha256Hex(dump) },
        { path: 'storage/storage-manifest.json', bytes: bytes.length, sha256: sha256Hex(bytes) },
      ],
    });
  };
  let frozen = makeBundle(storageManifest([object]));
  assert.match(run(), /missing referenced storage artifact/);
  assert.deepEqual(fs.readFileSync(artifactPath), frozen);
  frozen = makeBundle(storageManifest([object, object]));
  // Missing data is detected before duplicate in this case; build a declared object below.
  assert.match(run(), /missing referenced storage artifact/);
  fs.mkdirSync(path.join(storageDir, 'documents'));
  fs.writeFileSync(path.join(storageDir, 'documents', 'missing.txt'), content);
  const full = storageManifest([object, object]);
  full.artifacts.push({
    path: 'storage/documents/missing.txt',
    bytes: content.length,
    sha256: sha256Hex(content),
  });
  frozen = makeBundle(full);
  assert.match(run(), /duplicate storage target/);
  assert.deepEqual(fs.readFileSync(artifactPath), frozen);
  const invalid = storageManifest([{ ...object, path: '../escape' }]);
  frozen = makeBundle(invalid);
  assert.match(run(), /invalid storage object reference/);
  assert.deepEqual(fs.readFileSync(artifactPath), frozen);
  const badHash = storageManifest([{ ...object, sha256: '0'.repeat(64) }]);
  badHash.artifacts.push({
    path: 'storage/documents/missing.txt',
    bytes: content.length,
    sha256: sha256Hex(content),
  });
  frozen = makeBundle(badHash);
  assert.match(run(), /invalid storage object size or checksum/);
  assert.deepEqual(fs.readFileSync(artifactPath), frozen);
  console.log(
    'restore process rejects missing, duplicate, unsafe and inconsistent storage references before database access; input and staging preserved',
  );
} finally {
  fs.rmSync(work, { recursive: true, force: true });
}
