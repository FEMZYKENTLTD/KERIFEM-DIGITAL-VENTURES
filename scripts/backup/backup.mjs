#!/usr/bin/env node
/**
 * KERIFEM Backup & Recovery System — backup orchestrator.
 *
 * Pipeline: pg_dump (schema+data, auth EXCLUDED by owner decision) -> evidence
 *   capture (psql probes) -> Storage snapshot -> encrypted bundle
 *   (KERIFEMBK1 AES-256-GCM) -> destination adapter upload -> read-back
 *   verification -> run record (best effort) -> retention report.
 *
 * Never prints credentials. Never falls back to plaintext — a missing or bad
 * BACKUP_ENCRYPTION_KEY aborts the run with stage=config and exit 1/2.
 *
 * Local usage (verification only; does NOT count as an off-site backup):
 *   BACKUP_ENCRYPTION_KEY=$(openssl rand -hex 32) \
 *   BACKUP_DATABASE_URL='postgresql://…/postgres' \
 *   node scripts/backup/backup.mjs --destination local
 */
import { execFileSync } from 'node:child_process';
import { checkCompatibility, readClientVersion, readServerVersion } from './lib/pg-compat.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  parseEncryptionKey,
  encryptBackup,
  decryptBackup,
  sha256FileHex,
  sha256Hex,
} from './lib/crypto.mjs';
import {
  backupId,
  artifactName,
  checksumSidecarName,
  buildManifest,
  serializeManifest,
  verifyManifestAgainstFiles,
  resolveProvenance,
  resolveEnvironment,
} from './lib/manifest.mjs';
import { snapshotStorage } from './lib/storage.mjs';
import { getDestination } from './lib/destinations.mjs';
import { classifyRetention, DEFAULT_POLICY } from './lib/retention.mjs';

function arg(name, fallback = undefined) {
  const idx = process.argv.indexOf(`--${name}`);
  if (idx !== -1 && process.argv[idx + 1] && !process.argv[idx + 1].startsWith('--')) {
    return process.argv[idx + 1];
  }
  const inline = process.argv.find((a) => a.startsWith(`--${name}=`));
  return inline ? inline.slice(name.length + 3) : fallback;
}
function flag(name) {
  return process.argv.includes(`--${name}`);
}

const DESTINATION = arg('destination', process.env.BACKUP_DESTINATION || 'local');
const RETENTION_APPLY = flag('retention-apply') || process.env.BACKUP_RETENTION_APPLY === 'true';
const NO_STORAGE = flag('no-storage');
const KEEP_STAGING = flag('keep-staging');
const WORK = arg('workdir', fs.mkdtempSync(path.join(os.tmpdir(), 'kerifem-backup-')));

/** Best-effort failure record to the ledger — never throws, never blocks. */
async function recordFailedRun(stage, message, extra = {}) {
  const recordUrl = process.env.BACKUP_RUNS_REST_URL;
  const recordKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
  if (!recordUrl || !recordKey) return 'skipped (ledger not configured)';
  try {
    const res = await fetch(recordUrl, {
      method: 'POST',
      headers: {
        apikey: recordKey,
        ...(!recordKey.startsWith('sb_secret_') ? { Authorization: `Bearer ${recordKey}` } : {}),
        'Content-Type': 'application/json',
        Prefer: 'return=minimal',
      },
      body: JSON.stringify({
        kind: 'database',
        status: 'failed',
        started_at: new Date().toISOString(),
        finished_at: new Date().toISOString(),
        destination: extra.destination ?? DESTINATION,
        verify_detail: `stage=${stage}: ${String(message).slice(0, 1000)}`,
        manifest: { stage },
      }),
      signal: AbortSignal.timeout(10000),
    });
    return res.ok ? 'growth_backup_runs' : `skipped (HTTP ${res.status})`;
  } catch (err) {
    return `skipped (${String(err.message).slice(0, 120)})`;
  }
}

async function fail(stage, message, extra = {}) {
  const recorded = await recordFailedRun(stage, message, extra).catch(() => 'skipped (error)');
  const summary = { ok: false, stage, error: message, recorded, ...extra };
  console.error(JSON.stringify(summary, null, 2));
  console.log(
    `::error title=Backup failed (${stage})::${String(message).replace(/\n/g, ' ').slice(0, 400)}`,
  );
  process.exit(stage === 'config' ? 2 : 1);
}

function findBinary(name) {
  const explicit = process.env[`${name.toUpperCase().replace(/[^A-Z0-9]/g, '_')}_BIN`];
  if (explicit && fs.existsSync(explicit)) return explicit;
  if (process.env.PGBIN && fs.existsSync(path.join(process.env.PGBIN, name)))
    return path.join(process.env.PGBIN, name);
  return name; // rely on PATH
}

const psql = findBinary('psql');
const pgDump = findBinary('pg_dump');

const dbUrl = process.env.BACKUP_DATABASE_URL;
if (!dbUrl)
  await fail(
    'config',
    'BACKUP_DATABASE_URL is not set (use the Supabase Session pooler URL, not the IPv6 direct host — see runbook)',
    { destination: DESTINATION },
  );

let key;
try {
  key = parseEncryptionKey(process.env.BACKUP_ENCRYPTION_KEY);
} catch (err) {
  await fail('config', err.message, { destination: DESTINATION });
}
// Fail fast on an invalid BACKUP_ENVIRONMENT — never discover it after dumping.
try {
  resolveEnvironment(process.env.BACKUP_ENVIRONMENT);
} catch (err) {
  await fail('config', err.message, { destination: DESTINATION });
}

const id = backupId(new Date());
const staging = path.join(WORK, id);
fs.mkdirSync(staging, { recursive: true });
const startedAt = new Date().toISOString();
const log = (...args) => console.log(`[${id}]`, ...args);
const dbEvidence = {
  schemas: {},
  tables: [],
  counts: {},
  policies: null,
  functions: null,
  indexes: null,
  constraints: null,
  migrationHistory: null,
  rlsEnabledTables: null,
  serverVersion: null,
};

function psqlProbe(sql) {
  try {
    return execFileSync(psql, [dbUrl, '-At', '-v', 'ON_ERROR_STOP=1', '-c', sql], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  } catch (err) {
    return `__probe_failed__: ${String(err.message).slice(0, 200)}`;
  }
}

// -------------------------------------------------- version compatibility
// Production runs PostgreSQL 17.12. A pg_dump older than the server's major version does not
// degrade gracefully -- it aborts and writes a 0-byte file. Detecting that here fails the run
// before anything is dumped, instead of at recovery time or against production. See
// lib/pg-compat.mjs and evidence/pg-compat-2026-12-06/ for the measured matrix.
{
  let sourceServer = null;
  let dumpClient = null;
  try {
    sourceServer = readServerVersion(psql, dbUrl);
    dumpClient = readClientVersion(pgDump);
  } catch (err) {
    log('stage=compat could not read versions:', err.message);
  }
  if (sourceServer && dumpClient) {
    const compat = checkCompatibility({ sourceServer, dumpClient });
    for (const w of compat.warnings) log('stage=compat warning:', w);
    if (!compat.ok) {
      await fail(
        'compat',
        `pg_dump/pg_restore are not compatible with this server: ${compat.failures.join('; ')}`,
        {
          destination: DESTINATION,
        },
      );
    }
    log(
      `stage=compat ok server=${sourceServer.major}.${sourceServer.minor} pg_dump=${dumpClient.major}.${dumpClient.minor}`,
    );
  } else {
    log('stage=compat skipped (could not determine both versions)');
  }
}

// ---------------------------------------------------------------- database
log('stage=database pg_dump →', staging);
try {
  execFileSync(
    pgDump,
    [
      '--format=custom',
      '--exclude-schema=auth',
      '--file',
      path.join(staging, 'database.dump'),
      dbUrl,
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
  execFileSync(
    pgDump,
    [
      '--schema-only',
      '--exclude-schema=auth',
      '--file',
      path.join(staging, 'schema-only.sql'),
      dbUrl,
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
} catch (err) {
  await fail('database', `pg_dump failed: ${String(err.message).slice(0, 300)}`, {
    destination: DESTINATION,
  });
}

dbEvidence.serverVersion = psqlProbe('show server_version;');
const pgDumpVersion = readClientVersion(pgDump);
dbEvidence.pgDumpVersion = pgDumpVersion ? `${pgDumpVersion.major}.${pgDumpVersion.minor}` : null;
dbEvidence.rlsEnabledTables = Number(
  psqlProbe(
    "select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and c.relrowsecurity;",
  ),
);
dbEvidence.policies = Number(
  psqlProbe("select count(*) from pg_policies where schemaname = 'public';"),
);
dbEvidence.functions = Number(
  psqlProbe(
    "select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname = 'public';",
  ),
);
dbEvidence.indexes = Number(
  psqlProbe("select count(*) from pg_indexes where schemaname = 'public';"),
);
dbEvidence.constraints = Number(
  psqlProbe("select count(*) from pg_constraint where connamespace = 'public'::regnamespace;"),
);
const migrations = psqlProbe('select count(*) from supabase_migrations.schema_migrations;');
dbEvidence.migrationHistory = migrations.startsWith('__probe_failed__')
  ? 'unavailable (hook not visible to this role)'
  : Number(migrations);
const migrationVersion = psqlProbe(
  'select version from supabase_migrations.schema_migrations order by version desc limit 1',
);
dbEvidence.migrationVersion = migrationVersion.startsWith('__probe_failed__')
  ? 'unknown'
  : migrationVersion.trim();
const tableList = psqlProbe(
  "select 'public.'||table_name from information_schema.tables where table_schema = 'public' and table_type='BASE TABLE' order by 1;",
);
dbEvidence.tables =
  tableList && !tableList.startsWith('__probe_failed__')
    ? tableList.split('\n').filter(Boolean)
    : [];
for (const t of dbEvidence.tables) {
  const [schema, name] = t.split('.');
  const c = psqlProbe(`select count(*) from "${schema}"."${name}";`);
  dbEvidence.counts[t] = c.startsWith('__probe_failed__') ? null : Number(c);
}
fs.writeFileSync(path.join(staging, 'db-evidence.json'), JSON.stringify(dbEvidence, null, 2));
log(
  `stage=database done — ${dbEvidence.tables.length} tables, RLS tables:`,
  dbEvidence.rlsEnabledTables,
);

// ---------------------------------------------------------------- storage
let storageEvidence = {
  status: 'skipped',
  reason: 'storage snapshot disabled (--no-storage)',
  buckets: [],
  objects: 0,
  bytes: 0,
};
const storageConfigured = Boolean(
  (process.env.BACKUP_STORAGE_BASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    process.env.SUPABASE_URL) &&
  (process.env.BACKUP_STORAGE_SERVICE_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SECRET_KEY),
);
if (!NO_STORAGE && storageConfigured) {
  try {
    const snap = await snapshotStorage({ log });
    fs.mkdirSync(path.join(staging, 'storage'), { recursive: true });
    let bytes = 0;
    const manifestObjects = [];
    for (const obj of snap.objects) {
      const dest = path.join(staging, 'storage', obj.bucket, obj.path);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, obj._bytes);
      bytes += obj._bytes.length;
      manifestObjects.push({
        bucket: obj.bucket,
        path: obj.path,
        bytes: obj._bytes.length,
        sha256: obj.sha256,
        mimetype: obj.mimetype,
        etag: obj.etag,
        created_at: obj.createdAt,
        updated_at: obj.updatedAt,
      });
    }
    storageEvidence = {
      status: 'ok',
      buckets: snap.bucketConfig,
      objects: manifestObjects.length,
      bytes,
    };
    fs.writeFileSync(
      path.join(staging, 'storage', 'storage-manifest.json'),
      JSON.stringify({ buckets: snap.bucketConfig, objects: manifestObjects }, null, 2),
    );
    log(`stage=storage done — ${manifestObjects.length} object(s), ${bytes} bytes`);
  } catch (err) {
    storageEvidence = {
      status: 'failed',
      reason: String(err.message).slice(0, 300),
      buckets: [],
      objects: 0,
      bytes: 0,
    };
    log('stage=storage FAILED:', storageEvidence.reason);
    await fail('storage', storageEvidence.reason, { destination: DESTINATION });
  }
} else if (!NO_STORAGE) {
  storageEvidence = {
    status: 'skipped-not-configured',
    reason: 'SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY not set',
    buckets: [],
    objects: 0,
    bytes: 0,
  };
  log('stage=storage skipped — not configured');
}

// ---------------------------------------------------------------- bundle + encrypt
const finishedAt = new Date().toISOString();
const artifacts = [];
const walk = (dir, prefix = '') => {
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    const rel = prefix ? `${prefix}/${name}` : name;
    const stat = fs.statSync(full);
    if (stat.isDirectory()) walk(full, rel);
    else artifacts.push({ path: rel, bytes: stat.size, sha256: null });
  }
};
walk(staging);
// fill sha256 for files present so far
for (const a of artifacts) a.sha256 = await sha256FileHex(path.join(staging, a.path));

const provenance = resolveProvenance({
  projectRef: process.env.BACKUP_PROJECT_REF || null,
  environment: process.env.BACKUP_ENVIRONMENT,
  finishedAt,
  startedAt,
  migrationVersion: dbEvidence.migrationVersion,
});
const manifest = buildManifest({
  backupId: id,
  kind: NO_STORAGE ? 'database' : storageEvidence.status === 'ok' ? 'full' : 'database',
  projectRef: provenance.project_ref,
  pgVersion: dbEvidence.serverVersion,
  artifacts,
  dbEvidence,
  storageEvidence:
    storageEvidence.status === 'ok'
      ? {
          buckets: storageEvidence.buckets,
          objects: storageEvidence.objects,
          bytes: storageEvidence.bytes,
        }
      : storageEvidence,
  startedAt,
  finishedAt,
  provenance,
});
log(
  `stage=manifest provenance — environment=${manifest.provenance.environment} backup_class=${manifest.provenance.backup_class} project_ref=${manifest.provenance.project_ref ?? 'null'} migration_version=${manifest.provenance.migration_version ?? 'unknown'} workflow_run_id=${manifest.provenance.workflow_run_id ?? 'local'}`,
);
const { json: manifestJson, sha256: manifestSha } = serializeManifest(manifest);
fs.writeFileSync(path.join(staging, 'MANIFEST.json'), manifestJson);
fs.writeFileSync(path.join(staging, 'MANIFEST.sha256'), `${manifestSha}  MANIFEST.json\n`);
fs.writeFileSync(
  path.join(staging, 'recovery-manual.txt'),
  [
    'KERIFEM BACKUP & RECOVERY — how to restore',
    '===========================================',
    `Backup id: ${id}`,
    `Created:   ${finishedAt}`,
    '',
    'This archive is AES-256-GCM encrypted. You need BACKUP_ENCRYPTION_KEY.',
    '1. Provision an EMPTY disposable Supabase project (never production).',
    '2. Follow docs/backup-recovery-runbook-2026-12-01.md in this repository.',
    '3. Verify with scripts/backup/restore.mjs + the verification checklist.',
    '4. auth schema is EXCLUDED by owner decision: recreate the owner auth user after restore (see runbook).',
    '5. Delete the disposable project when the drill completes.',
  ].join('\n'),
);

const tarPath = path.join(WORK, `${id}.tar.gz`);
execFileSync('tar', ['-czf', tarPath, '-C', WORK, id], { stdio: ['ignore', 'pipe', 'pipe'] });
const tarBytes = fs.readFileSync(tarPath);
const plaintextSha = sha256Hex(tarBytes);
log(`stage=bundle tar.gz ${tarBytes.length} bytes sha256=${plaintextSha.slice(0, 16)}…`);

let artifactBytes;
try {
  artifactBytes = encryptBackup(tarBytes, key);
} catch (err) {
  await fail('encryption', `refusing to upload plaintext: ${err.message}`, {
    destination: DESTINATION,
  });
}
const artifact = artifactName(id);
const artifactDir = path.join(WORK, 'out');
fs.mkdirSync(artifactDir, { recursive: true });
const artifactPath = path.join(artifactDir, artifact);
fs.writeFileSync(artifactPath, artifactBytes);
const artifactSha = await sha256FileHex(artifactPath);
fs.writeFileSync(path.join(artifactDir, checksumSidecarName(id)), `${artifactSha}  ${artifact}\n`);
log(`stage=encrypt done — ${artifactBytes.length} bytes, sha256=${artifactSha.slice(0, 16)}…`);

// ---------------------------------------------------------------- upload
const destination = getDestination(DESTINATION);
log(`stage=upload destination=${DESTINATION} (configured: ${destination.configured()})`);
if (!destination.configured()) {
  await fail(
    'upload',
    `destination "${DESTINATION}" is not configured (missing credentials/env). Refusing to claim success.`,
    { destination: DESTINATION },
  );
}
// F9 security gate (owner decision 2026-12-01): before ANY upload is permitted,
// prove the backup repository is separate, private and not anonymously
// reachable. Fail-closed — the run stops here on any doubt.
if (typeof destination.assertBackupRepoSafe === 'function') {
  try {
    const gate = await destination.assertBackupRepoSafe();
    log(
      `stage=upload repo-gate ok — ${gate.repo} private (unauthenticated HTTP ${gate.unauthenticatedStatus})`,
    );
  } catch (err) {
    await fail(
      'upload',
      `backup repository safety gate refused: ${String(err.message).slice(0, 300)}`,
      { destination: DESTINATION },
    );
  }
}
try {
  await destination.put(artifact, artifactPath);
  await destination.put(checksumSidecarName(id), path.join(artifactDir, checksumSidecarName(id)));
} catch (err) {
  await fail('upload', String(err.message).slice(0, 300), { destination: DESTINATION });
}
log('stage=upload ok');

// ---------------------------------------------------------------- verify (read-back)
let verified = false;
let verifyDetail = '';
try {
  const readBack = await destination.get(artifact);
  const readBackSha = sha256Hex(readBack);
  if (readBackSha !== artifactSha)
    throw new Error('sha256 of read-back artifact does not match the uploaded sidecar');
  const plain = decryptBackup(readBack, key);
  if (sha256Hex(plain) !== plaintextSha) throw new Error('decrypted payload sha256 mismatch');
  const unpack = path.join(WORK, 'verify');
  fs.mkdirSync(unpack, { recursive: true });
  const tarCheck = path.join(unpack, 'check.tar.gz');
  fs.writeFileSync(tarCheck, plain);
  execFileSync('tar', ['-xzf', tarCheck, '-C', unpack], { stdio: ['ignore', 'pipe', 'pipe'] });
  const verifyDir = path.join(unpack, id);
  const fileMap = {};
  const walkVerify = (dir, prefix = '') => {
    for (const name of fs.readdirSync(dir)) {
      const full = path.join(dir, name);
      const rel = prefix ? `${prefix}/${name}` : name;
      const stat = fs.statSync(full);
      if (stat.isDirectory()) walkVerify(full, rel);
      else fileMap[rel] = fs.readFileSync(full);
    }
  };
  walkVerify(verifyDir);
  const manifestOnDisk = JSON.parse(fs.readFileSync(path.join(verifyDir, 'MANIFEST.json'), 'utf8'));
  const check = verifyManifestAgainstFiles(manifestOnDisk, fileMap);
  if (!check.ok) throw new Error(`manifest verification failed: ${check.errors.join('; ')}`);
  verified = true;
  verifyDetail = `read-back sha256 ok; decrypt round-trip ok; manifest verified (${Object.keys(fileMap).length} files)`;
  log('stage=verify ok —', verifyDetail);
} catch (err) {
  verifyDetail = `VERIFICATION FAILED: ${String(err.message).slice(0, 300)}`;
  console.error(`[${id}] stage=verify FAILED:`, verifyDetail);
}
// F9 post-upload verification: prove the stored artifact is NOT publicly
// downloadable. Fail-closed — verification is revoked on any doubt.
if (verified && typeof destination.verifyAssetNotPublic === 'function') {
  try {
    const probe = await destination.verifyAssetNotPublic(artifact);
    verifyDetail += `; unauthenticated asset fetch: HTTP ${probe.status} (not publicly readable)`;
    log(`stage=verify public-access probe ok — unauthenticated HTTP ${probe.status}`);
  } catch (err) {
    verified = false;
    verifyDetail = String(err.message).slice(0, 300);
    console.error(`[${id}] stage=verify FAILED (public-access probe):`, verifyDetail);
  }
}

// ---------------------------------------------------------------- retention (dry-run unless --retention-apply)
let retention;
try {
  const listed = await destination.list();
  const backups = listed
    .filter((f) => f.key.endsWith('.kern'))
    .map((f) => {
      const m = f.key.match(/kerifem-backup-(\d{8})T(\d{6})Z\.kern$/);
      const createdAt = m
        ? new Date(
            Date.UTC(
              +m[1].slice(0, 4),
              +m[1].slice(4, 6) - 1,
              +m[1].slice(6, 8),
              +m[2].slice(0, 2),
              +m[2].slice(2, 4),
              +m[2].slice(4, 6),
            ),
          )
        : new Date(f.createdAt ?? Date.now());
      return { name: f.key, createdAt, verified: f.key === artifact && verified };
    });
  retention = classifyRetention(backups, DEFAULT_POLICY, new Date());
  // Safety invariant (owner mandate): retention must never delete the latest
  // verified recovery point. This run only knows its own verification state,
  // so when NO listed artifact is known-verified we refuse to delete anything,
  // even with --retention-apply.
  if (RETENTION_APPLY) {
    if (typeof destination.assertBackupRepoSafe === 'function') {
      await destination.assertBackupRepoSafe(); // throws → caught below → no deletes (fail-closed)
    }
    const anyVerified = backups.some((b) => b.verified);
    if (!anyVerified) {
      log(
        'stage=retention REFUSED — no verified backup in the listing; nothing deleted (protects the latest verified recovery point). Produce a verified backup before applying retention.',
      );
      retention = { ...retention, applied: false, refusal: 'no verified backup in listing' };
    } else {
      for (const expired of retention.expire) {
        await destination.delete(expired.name, { apply: true });
        await destination.delete(expired.name.replace(/\.kern$/, '.kern.sha256'), {
          apply: true,
        });
      }
      retention = { ...retention, applied: true };
    }
  } else {
    retention = { ...retention, applied: false };
  }
  log(
    `stage=retention ${RETENTION_APPLY ? 'APPLIED' : 'dry-run'} — keep ${retention.keep.length}, expire ${retention.expire.length}, protected=${retention.protected}`,
  );
} catch (err) {
  retention = { error: String(err.message).slice(0, 200) };
  log('stage=retention error:', retention.error);
}

// ---------------------------------------------------------------- run record (best effort; table may not exist)
const runRecord = {
  backup_id: id,
  kind: manifest.kind,
  status: verified ? 'verified' : 'uploaded-unverified',
  destination: DESTINATION,
  started_at: startedAt,
  finished_at: finishedAt,
  size_bytes: artifactBytes.length,
  sha256: artifactSha,
  plaintext_sha256: plaintextSha,
  storage: storageEvidence,
  verified,
  verify_detail: verifyDetail,
  retention: retention ?? null,
};
const recordUrl = process.env.BACKUP_RUNS_REST_URL; // e.g. https://<ref>.supabase.co/rest/v1/growth_backup_runs
const recordKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
if (recordUrl && recordKey) {
  try {
    const res = await fetch(recordUrl, {
      method: 'POST',
      headers: {
        apikey: recordKey,
        ...(!recordKey.startsWith('sb_secret_') ? { Authorization: `Bearer ${recordKey}` } : {}),
        'Content-Type': 'application/json',
        Prefer: 'return=minimal',
      },
      body: JSON.stringify({
        kind: manifest.kind,
        status: verified ? 'verified' : 'uploaded',
        started_at: startedAt,
        finished_at: finishedAt,
        size_bytes: artifactBytes.length,
        sha256: artifactSha,
        destination: DESTINATION,
        verify_detail: verifyDetail,
        manifest: {
          backup_id: id,
          plaintext_sha256: plaintextSha,
          storage: storageEvidence,
          tables: dbEvidence.tables.length,
          rls_enabled_tables: dbEvidence.rlsEnabledTables,
          provenance: manifest.provenance,
        },
      }),
      signal: AbortSignal.timeout(15000),
    });
    runRecord.recorded = res.ok
      ? 'growth_backup_runs'
      : `skipped (HTTP ${res.status}${res.status === 404 ? ' — migration 20261220130215_20261201000005_backup_runs not applied' : ''})`;
  } catch (err) {
    runRecord.recorded = `skipped (${String(err.message).slice(0, 120)})`;
  }
} else {
  runRecord.recorded = 'skipped (BACKUP_RUNS_REST_URL or service key unset)';
}

if (!KEEP_STAGING) {
  try {
    fs.rmSync(WORK, { recursive: true, force: true });
  } catch {
    /* best effort */
  }
}

const summary = {
  ok: verified,
  backup_id: id,
  destination: DESTINATION,
  kind: manifest.kind,
  artifact,
  size_bytes: artifactBytes.length,
  sha256: artifactSha,
  environment: manifest.provenance.environment,
  backup_class: manifest.provenance.backup_class,
  project_ref: manifest.provenance.project_ref,
  migration_version: manifest.provenance.migration_version,
  workflow_run_id: manifest.provenance.workflow_run_id,
  verified,
  verify_detail: verifyDetail,
  storage: storageEvidence,
  retention,
  run_record: runRecord.recorded,
  staging_kept: KEEP_STAGING ? WORK : undefined,
};
console.log(JSON.stringify(summary, null, 2));
process.exit(verified ? 0 : 1);
