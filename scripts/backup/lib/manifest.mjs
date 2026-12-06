/**
 * Backup manifest construction and verification.
 *
 * The manifest lives INSIDE the encrypted bundle (it describes the payload)
 * and its SHA-256 is additionally recorded in the run record. A backup is
 * "verified" only when: declared sizes/checksums match the payload AND a
 * decrypt round-trip succeeds against the stored artifact.
 */
import { sha256Hex, ENCRYPTION_ALGORITHM, CHECKSUM_ALGORITHM } from './crypto.mjs';

export const BACKUP_FORMAT_V1 = 'kerifem-backup/1';
export const BACKUP_FORMAT = 'kerifem-backup/2';
export const ENVIRONMENTS = Object.freeze(['local', 'staging', 'production']);
export const BACKUP_CLASSES = Object.freeze(['test', 'production']);
export const BACKUP_ID_PREFIX = 'kerifem-backup';

/** Normalize + validate BACKUP_ENVIRONMENT. Default is 'local' (fail-safe: never silently production). */
export function resolveEnvironment(raw = process.env.BACKUP_ENVIRONMENT) {
  const env = String(raw ?? 'local')
    .trim()
    .toLowerCase();
  if (!ENVIRONMENTS.includes(env)) {
    throw new Error(`BACKUP_ENVIRONMENT must be one of ${ENVIRONMENTS.join(' | ')} (got '${env}')`);
  }
  return env;
}

/**
 * Build the machine-readable provenance block embedded in every manifest.
 * backup_class is DERIVED deterministically: production iff environment === 'production'.
 * There is no way to label an environment=production backup as 'test', or vice versa.
 */
export function resolveProvenance({
  projectRef = process.env.BACKUP_PROJECT_REF ?? null,
  environment = process.env.BACKUP_ENVIRONMENT,
  finishedAt = null,
  startedAt = null,
  migrationVersion = null,
  workflowRunId = process.env.GITHUB_RUN_ID ?? process.env.BACKUP_WORKFLOW_RUN_ID ?? null,
  workflowRunAttempt = process.env.GITHUB_RUN_ATTEMPT ?? null,
} = {}) {
  const env = resolveEnvironment(environment);
  const ref = projectRef ? String(projectRef).trim() : null;
  if (env === 'production' && !ref) {
    throw new Error(
      'BACKUP_ENVIRONMENT=production requires an explicit project ref (BACKUP_PROJECT_REF) — refusing to encode an unlabelled production backup',
    );
  }
  return {
    project_ref: ref,
    environment: env,
    backup_class: env === 'production' ? 'production' : 'test',
    created_at_utc: new Date(finishedAt ?? new Date().toISOString()).toISOString(),
    workflow_run_id: workflowRunId ? String(workflowRunId) : null,
    workflow_run_attempt: workflowRunAttempt ? String(workflowRunAttempt) : null,
    migration_version: migrationVersion ? String(migrationVersion) : null,
    encryption: `${ENCRYPTION_ALGORITHM} (KERIFEMBK1)`,
    checksum: CHECKSUM_ALGORITHM,
  };
}

/**
 * Restore-side gate. Verifies the manifest's provenance against operator expectations
 * BEFORE any target interaction. Production-class artifacts require explicit,
 * matching expectations — a default restore of a production backup is refused.
 */
export function assertManifestExpectation(
  manifest,
  {
    expectEnvironment = 'any',
    expectBackupClass = 'any',
    expectProjectRef = undefined,
    allowLegacyManifest = false,
  } = {},
) {
  const prov = manifest?.provenance;
  if (!prov) {
    if (allowLegacyManifest) return { ok: true, legacy: true, provenance: null };
    throw new Error(
      'manifest carries no provenance block (pre-kerifem-backup/2 artifact) — pass --allow-legacy-manifest to restore it explicitly',
    );
  }
  const env = String(prov.environment ?? '').toLowerCase();
  const cls = String(prov.backup_class ?? '').toLowerCase();
  if (!ENVIRONMENTS.includes(env)) throw new Error(`provenance environment invalid: '${env}'`);
  if (!BACKUP_CLASSES.includes(cls)) throw new Error(`provenance backup_class invalid: '${cls}'`);
  if (cls !== (env === 'production' ? 'production' : 'test')) {
    throw new Error(
      `provenance inconsistent: environment=${env} but backup_class=${cls} — refusing to guess`,
    );
  }
  const expEnv = String(expectEnvironment ?? 'any').toLowerCase();
  if (expEnv !== 'any' && expEnv !== env) {
    throw new Error(
      `provenance environment mismatch: expected '${expEnv}', artifact says '${env}'`,
    );
  }
  const expCls = String(expectBackupClass ?? 'any').toLowerCase();
  if (expCls !== 'any' && expCls !== cls) {
    throw new Error(
      `provenance backup_class mismatch: expected '${expCls}', artifact says '${cls}'`,
    );
  }
  if (expectProjectRef && String(expectProjectRef) !== String(prov.project_ref)) {
    throw new Error(
      `provenance project ref mismatch: expected '${expectProjectRef}', artifact says '${prov.project_ref}'`,
    );
  }
  if (cls === 'production') {
    const envOk = expEnv === 'production';
    const refOk =
      Boolean(expectProjectRef) && String(expectProjectRef) === String(prov.project_ref);
    if (!envOk || !refOk) {
      throw new Error(
        `production backup: pass --expect-environment production --expect-project-ref ${prov.project_ref} to restore it (explicit human acknowledgement required; target itself must still be disposable)`,
      );
    }
  }
  return { ok: true, legacy: false, provenance: prov };
}

/** UTC stamp safe for filenames: 20261201T023017Z */
export function utcStamp(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return (
    `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}` +
    `T${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`
  );
}

export function backupId(date = new Date()) {
  return `${BACKUP_ID_PREFIX}-${utcStamp(date)}`;
}

export function artifactName(id) {
  return `${id}.kern`;
}

export function checksumSidecarName(id) {
  return `${id}.kern.sha256`;
}

/** Build the manifest object. `artifacts`: [{ path, bytes, sha256 }]. */
export function buildManifest({
  backupId: id,
  kind,
  projectRef,
  pgVersion,
  artifacts,
  dbEvidence,
  storageEvidence,
  startedAt,
  finishedAt,
  provenance,
}) {
  const prov =
    provenance ?? resolveProvenance({ projectRef, startedAt, finishedAt: finishedAt ?? null });
  const manifest = {
    format: BACKUP_FORMAT,
    backup_id: id,
    kind, // 'database' | 'storage' | 'full'
    project_ref: prov.project_ref,
    created_at: finishedAt ?? new Date().toISOString(),
    started_at: startedAt ?? null,
    postgres_version: pgVersion ?? null,
    artifacts,
    database: dbEvidence ?? null,
    storage: storageEvidence ?? null,
    encryption: prov.encryption,
    checksum: prov.checksum,
    provenance: prov,
    restore_target: 'disposable-supabase-project-only',
    note: 'auth schema intentionally excluded by owner decision 2026-12-01. Storage bytes are included under storage/. This file is inside the encrypted bundle.',
  };
  return manifest;
}

/** Verify manifest internal consistency against a file map { path: Buffer|Uint8Array }. Returns { ok, errors[] }. */
export function verifyManifestAgainstFiles(manifest, files) {
  const errors = [];
  if (!manifest || (manifest.format !== BACKUP_FORMAT && manifest.format !== BACKUP_FORMAT_V1)) {
    return { ok: false, errors: ['manifest format mismatch'] };
  }
  const artifacts = Array.isArray(manifest.artifacts) ? manifest.artifacts : [];
  if (artifacts.length === 0) errors.push('manifest declares zero artifacts');
  const seen = new Set();
  for (const entry of artifacts) {
    const name = entry?.path;
    if (
      typeof name !== 'string' ||
      !name ||
      name.startsWith('/') ||
      name.includes('\\') ||
      name.split('/').some((segment) => !segment || segment === '.' || segment === '..')
    ) {
      errors.push('invalid artifact path');
      continue;
    }
    if (seen.has(name)) {
      errors.push(`duplicate artifact: ${name}`);
      continue;
    }
    seen.add(name);
    if (!Number.isSafeInteger(entry.bytes) || entry.bytes < 0) {
      errors.push(`invalid size for ${name}`);
    }
    if (typeof entry.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(entry.sha256)) {
      errors.push(`invalid sha256 for ${name}`);
    }
    const data = Object.hasOwn(files, name) ? files[name] : undefined;
    if (!data) {
      errors.push(`missing artifact: ${name}`);
      continue;
    }
    if (data.length !== entry.bytes) {
      errors.push(`size mismatch for ${name}: manifest=${entry.bytes} actual=${data.length}`);
    }
    const actual = sha256Hex(Buffer.from(data));
    if (actual !== entry.sha256) errors.push(`sha256 mismatch for ${name}`);
  }
  if ((manifest.kind === 'database' || manifest.kind === 'full') && !seen.has('database.dump')) {
    errors.push('database dump is not declared');
  }
  if (manifest.kind === 'full' && !seen.has('storage/storage-manifest.json')) {
    errors.push('storage manifest is not declared');
  }
  return { ok: errors.length === 0, errors };
}

/** Serialized manifest + its checksum (for the sidecar inside the bundle). */
export function serializeManifest(manifest) {
  const json = Buffer.from(JSON.stringify(manifest, null, 2), 'utf8');
  return { json, sha256: sha256Hex(json) };
}
