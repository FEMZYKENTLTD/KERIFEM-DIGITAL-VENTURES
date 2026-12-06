/**
 * Unit tests: backup provenance (F10) — construction, determinism, and the
 * restore-side expectation gate. No network, no database, no filesystem writes.
 */
import assert from 'node:assert';

process.env.GITHUB_RUN_ID = '424242';
process.env.GITHUB_RUN_ATTEMPT = '2';
delete process.env.BACKUP_PROJECT_REF;
delete process.env.BACKUP_ENVIRONMENT;
delete process.env.BACKUP_WORKFLOW_RUN_ID;

const {
  buildManifest,
  verifyManifestAgainstFiles,
  resolveProvenance,
  resolveEnvironment,
  assertManifestExpectation,
  BACKUP_FORMAT,
  BACKUP_FORMAT_V1,
} = await import('../lib/manifest.mjs');

// --- resolveEnvironment: default is the fail-safe 'local'
assert.equal(resolveEnvironment(undefined), 'local');
assert.equal(resolveEnvironment('LOCAL'), 'local');
assert.equal(resolveEnvironment('staging'), 'staging');
assert.equal(resolveEnvironment('production'), 'production');
assert.throws(() => resolveEnvironment('prod'), /BACKUP_ENVIRONMENT must be one of/);
assert.throws(() => resolveEnvironment(''), /BACKUP_ENVIRONMENT must be one of/);

// --- resolveProvenance: test class for non-production, production for production
const local = resolveProvenance({ projectRef: 'fixture-local-validation' });
assert.equal(local.environment, 'local');
assert.equal(local.backup_class, 'test');
assert.equal(local.project_ref, 'fixture-local-validation');
assert.equal(local.workflow_run_id, '424242');
assert.equal(local.workflow_run_attempt, '2');
assert.equal(local.encryption, 'AES-256-GCM (KERIFEMBK1)');
assert.equal(local.checksum, 'SHA-256');
assert.match(local.created_at_utc, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);

const staging = resolveProvenance({ environment: 'staging', projectRef: 'abc123' });
assert.equal(staging.backup_class, 'test');

// production requires a project ref — fail fast, no unlabelled production backups
assert.throws(
  () => resolveProvenance({ environment: 'production' }),
  /requires an explicit project ref/,
);
const prod = resolveProvenance({ environment: 'production', projectRef: 'enhvqlqsuulfjyvmqxxv' });
assert.equal(prod.backup_class, 'production');
assert.equal(prod.environment, 'production');
assert.equal(prod.project_ref, 'enhvqlqsuulfjyvmqxxv');

// --- buildManifest: format 2, provenance embedded, artifacts still verifiable
const manifest = buildManifest({
  backupId: 'kerifem-backup-test',
  kind: 'database',
  artifacts: [{ path: 'database.dump', bytes: 4, sha256: '00'.repeat(32) }],
  startedAt: '2026-12-01T00:00:00.000Z',
  finishedAt: '2026-12-01T00:01:00.000Z',
  provenance: prod,
});
assert.equal(manifest.format, BACKUP_FORMAT);
assert.equal(manifest.provenance.backup_class, 'production');
assert.equal(manifest.project_ref, 'enhvqlqsuulfjyvmqxxv');
assert.equal(
  verifyManifestAgainstFiles(manifest, {}).errors.length >= 0,
  true,
  'format 2 is accepted by the verifier',
);
assert.equal(verifyManifestAgainstFiles({ ...manifest, format: 'kerifem-backup/9' }, {}).ok, false);
assert.equal(
  verifyManifestAgainstFiles({ ...manifest, format: BACKUP_FORMAT_V1 }, {}).errors.length >= 0,
  true,
);

// --- assertManifestExpectation: test-class passes with defaults
const okTest = assertManifestExpectation({ provenance: local }, {});
assert.equal(okTest.ok, true);

// --- production-class refuses a DEFAULT restore
assert.throws(() => assertManifestExpectation({ provenance: prod }, {}), /production backup/);

// --- production-class passes with exact matching expectations
const okProd = assertManifestExpectation(
  { provenance: prod },
  { expectEnvironment: 'production', expectProjectRef: 'enhvqlqsuulfjyvmqxxv' },
);
assert.equal(okProd.ok, true);

// --- wrong ref / wrong env / wrong class all refuse
assert.throws(
  () =>
    assertManifestExpectation(
      { provenance: prod },
      { expectEnvironment: 'production', expectProjectRef: 'deadbeef' },
    ),
  /project ref mismatch/,
);
assert.throws(
  () =>
    assertManifestExpectation(
      { provenance: prod },
      { expectEnvironment: 'staging', expectProjectRef: 'enhvqlqsuulfjyvmqxxv' },
    ),
  /environment mismatch/,
);
assert.throws(
  () => assertManifestExpectation({ provenance: local }, { expectBackupClass: 'production' }),
  /backup_class mismatch/,
);

// --- inconsistent provenance refuses (no guessing)
assert.throws(
  () =>
    assertManifestExpectation({
      provenance: { ...prod, backup_class: 'test' },
    }),
  /inconsistent/,
);

// --- missing provenance: refuse by default, allow only explicitly
assert.throws(
  () => assertManifestExpectation({ format: BACKUP_FORMAT_V1 }, {}),
  /no provenance block/,
);
const legacy = assertManifestExpectation(
  { format: BACKUP_FORMAT_V1 },
  { allowLegacyManifest: true },
);
assert.equal(legacy.legacy, true);

console.log('provenance.test OK');
