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
  console.log(
    'restore process rejects checksum, wrong-key, ciphertext and incomplete manifest failures; staging cleaned',
  );
} finally {
  fs.rmSync(work, { recursive: true, force: true });
}
