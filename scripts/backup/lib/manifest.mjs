/**
 * Backup manifest construction and verification.
 *
 * The manifest lives INSIDE the encrypted bundle (it describes the payload)
 * and its SHA-256 is additionally recorded in the run record. A backup is
 * "verified" only when: declared sizes/checksums match the payload AND a
 * decrypt round-trip succeeds against the stored artifact.
 */
import { sha256Hex } from './crypto.mjs';

export const BACKUP_ID_PREFIX = 'kerifem-backup';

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
}) {
  const manifest = {
    format: 'kerifem-backup/1',
    backup_id: id,
    kind, // 'database' | 'storage' | 'full'
    project_ref: projectRef ?? null,
    created_at: finishedAt ?? new Date().toISOString(),
    started_at: startedAt ?? null,
    postgres_version: pgVersion ?? null,
    artifacts,
    database: dbEvidence ?? null,
    storage: storageEvidence ?? null,
    encryption: 'AES-256-GCM (KERIFEMBK1)',
    checksum: 'SHA-256',
    restore_target: 'disposable-supabase-project-only',
    note: 'auth schema intentionally excluded by owner decision 2026-12-01. Storage bytes are included under storage/. This file is inside the encrypted bundle.',
  };
  return manifest;
}

/** Verify manifest internal consistency against a file map { path: Buffer|Uint8Array }. Returns { ok, errors[] }. */
export function verifyManifestAgainstFiles(manifest, files) {
  const errors = [];
  if (!manifest || manifest.format !== 'kerifem-backup/1') {
    return { ok: false, errors: ['manifest format mismatch'] };
  }
  const artifacts = Array.isArray(manifest.artifacts) ? manifest.artifacts : [];
  if (artifacts.length === 0) errors.push('manifest declares zero artifacts');
  for (const entry of artifacts) {
    const data = files[entry.path];
    if (!data) {
      errors.push(`missing artifact: ${entry.path}`);
      continue;
    }
    if (typeof entry.bytes === 'number' && data.length !== entry.bytes) {
      errors.push(`size mismatch for ${entry.path}: manifest=${entry.bytes} actual=${data.length}`);
    }
    const actual = sha256Hex(Buffer.from(data));
    if (entry.sha256 && actual !== entry.sha256) {
      errors.push(`sha256 mismatch for ${entry.path}`);
    }
  }
  return { ok: errors.length === 0, errors };
}

/** Serialized manifest + its checksum (for the sidecar inside the bundle). */
export function serializeManifest(manifest) {
  const json = Buffer.from(JSON.stringify(manifest, null, 2), 'utf8');
  return { json, sha256: sha256Hex(json) };
}
