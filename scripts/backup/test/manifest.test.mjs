/** Unit tests: manifest build/serialize/verify. Uses tmpdir only. */
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { sha256Hex } from '../lib/crypto.mjs';
import {
  buildManifest,
  serializeManifest,
  verifyManifestAgainstFiles,
  backupId,
  artifactName,
  checksumSidecarName,
} from '../lib/manifest.mjs';

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'kerifem-test-manifest-'));
const fileA = { path: 'database.dump', bytes: 11, sha256: sha256Hex(Buffer.from('hello dump!')) };
const manifest = buildManifest({
  backupId: 'kerifem-backup-20261201T000000Z',
  kind: 'database',
  projectRef: 'testref',
  pgVersion: '16.2',
  artifacts: [fileA],
  dbEvidence: {
    tables: ['public.growth_contacts'],
    counts: { 'public.growth_contacts': 42 },
    policies: 26,
  },
  storageEvidence: null,
  startedAt: '2026-12-01T00:00:00.000Z',
  finishedAt: '2026-12-01T00:00:01.000Z',
});
assert.equal(manifest.format, 'kerifem-backup/2');
assert.equal(manifest.provenance.backup_class, 'test');
assert.equal(manifest.provenance.environment, 'local');
assert.equal(manifest.project_ref, 'testref');
assert.equal(manifest.encryption, 'AES-256-GCM (KERIFEMBK1)');
const { json, sha256 } = serializeManifest(manifest);
assert.equal(sha256Hex(json), sha256);

const good = verifyManifestAgainstFiles(manifest, { 'database.dump': Buffer.from('hello dump!') });
assert.equal(good.ok, true, good.errors.join('; '));

const missing = verifyManifestAgainstFiles(manifest, {});
assert.equal(missing.ok, false);
assert.ok(missing.errors.some((e) => e.includes('missing artifact')));

const wrongSha = verifyManifestAgainstFiles(manifest, {
  'database.dump': Buffer.from('hello DUMP!'),
});
assert.equal(wrongSha.ok, false);

// Incomplete or ambiguous metadata must never be considered verified.
for (const entry of [
  { path: 'database.dump', bytes: 11 },
  { path: 'database.dump', sha256: fileA.sha256 },
  { path: '../database.dump', bytes: 11, sha256: fileA.sha256 },
  null,
]) {
  assert.equal(
    verifyManifestAgainstFiles(
      { ...manifest, artifacts: [entry] },
      { 'database.dump': Buffer.from('hello dump!') },
    ).ok,
    false,
  );
}
assert.equal(
  verifyManifestAgainstFiles(
    { ...manifest, artifacts: [fileA, fileA] },
    { 'database.dump': Buffer.from('hello dump!') },
  ).ok,
  false,
);
assert.equal(
  verifyManifestAgainstFiles(
    { ...manifest, kind: 'full' },
    { 'database.dump': Buffer.from('hello dump!') },
  ).ok,
  false,
);

// Unknown manifest versions are rejected (format/1 and format/2 are accepted).
assert.equal(
  verifyManifestAgainstFiles(
    { ...manifest, format: 'kerifem-backup/9' },
    { 'database.dump': Buffer.from('hello dump!') },
  ).ok,
  false,
);
// Legacy format/1 manifests remain restorable.
assert.equal(
  verifyManifestAgainstFiles(
    { ...manifest, format: 'kerifem-backup/1' },
    { 'database.dump': Buffer.from('hello dump!') },
  ).ok,
  true,
);

// ID helpers
assert.match(backupId(new Date('2026-12-01T02:30:17Z')), /^kerifem-backup-20261201T023017Z$/);
assert.equal(artifactName('kerifem-backup-x'), 'kerifem-backup-x.kern');
assert.equal(checksumSidecarName('kerifem-backup-x'), 'kerifem-backup-x.kern.sha256');

fs.rmSync(work, { recursive: true, force: true });
console.log('manifest.test OK');
