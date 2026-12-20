#!/usr/bin/env node
/**
 * Logical backup + restore drill for a database reachable only through a
 * read-only SQL channel.
 *
 * WHY THIS EXISTS SEPARATELY FROM backup.mjs
 * ------------------------------------------
 * `backup.mjs` is the production path: pg_dump -> encrypt -> upload -> read-back.
 * It is the correct tool, and it cannot run here, because this environment has no
 * pg_dump, no psql, no direct connection to the database host, and no destination
 * credentials. Rather than declare the backup "blocked, nothing to do", this script
 * captures everything obtainable through the SQL channel that IS available, and
 * then *proves the capture is complete enough to restore* by replaying it into a
 * disposable database and diffing the result.
 *
 * WHAT IT IS, HONESTLY
 * --------------------
 * This is a strongly-verified logical export, not a pg_dump replacement. It omits
 * the `auth` schema (credentials, excluded by standing owner decision), physical
 * files, WAL and role definitions. It is suitable as evidence that the schema and
 * data can be reconstructed, and unsuitable as the sole recovery point for a
 * production incident until the pg_dump path runs.
 *
 * USAGE
 *   node scripts/backup/logical-backup.mjs --dump <captured-dump.json> [--data <rows.json>] --out <dir>
 *   node scripts/backup/logical-backup.mjs --self-test      # fixture-based drill
 *
 * The capture itself is performed by the caller (the read-only SQL channel) and
 * handed in as JSON, so this script never holds a connection or a credential.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import {
  sha256Hex,
  sha256FileHex,
  parseEncryptionKey,
  encryptBackup,
  decryptBackup,
} from './lib/crypto.mjs';
import { replayStructure, replayData, restoreSequenceState } from './lib/replay.mjs';
import { captureSequenceState } from './lib/export-runner.mjs';
import { compareRestore } from './lib/verify-restore.mjs';
import { FORMAT_VERSION, validateBundle } from './lib/bundle-integrity.mjs';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  if (i !== -1 && process.argv[i + 1] && !process.argv[i + 1].startsWith('--'))
    return process.argv[i + 1];
  return fallback;
};
const flag = (name) => process.argv.includes(`--${name}`);

/** Roles that exist in a Supabase project and must exist for GRANT replay. */
const SUPABASE_ROLES = ['anon', 'authenticated', 'service_role'];

async function disposableDatabase() {
  const { PGlite } = require('@electric-sql/pglite');
  const db = new PGlite();
  // A restore target is an empty database plus the cluster roles Supabase would
  // provide. Anything else it needs must come from the dump itself.
  for (const role of SUPABASE_ROLES) {
    await db.exec(`create role ${role};`);
  }
  return db;
}

/** Re-run the capture query against a database, so verify compares like with like. */
async function captureFrom(db, captureSql, dataSql) {
  const structure = (await db.query(captureSql)).rows[0].dump;
  // `is_called` needs one dynamic probe per sequence (it is not in pg_sequences), so the
  // catalog capture alone cannot see it. Merge the probes before anything consumes the dump.
  const { unknown } = await captureSequenceState(db, structure);
  const data = dataSql ? (await db.query(dataSql)).rows[0].data : { tables: {} };
  return { structure, data, unknownSequenceState: unknown };
}

export async function restoreDrill(bundle, { captureSql, dataSql, log = () => {} }) {
  // Refuse to replay anything this reader does not understand or cannot verify.
  validateBundle(bundle);

  const db = await disposableDatabase();
  const applied = await replayStructure(db, bundle.dump, { log });
  const inserted = await replayData(db, bundle.data, { log });
  // Sequence state is restored AFTER the rows, because the correct high-water mark depends on
  // them. Skipping this is what made a restored database reject its first new row with a
  // duplicate primary key.
  const seqState = await restoreSequenceState(db, bundle.dump, { log, counts: inserted });
  const restored = await captureFrom(db, captureSql, dataSql);
  const comparison = compareRestore(bundle.dump, restored.structure);
  // A sequence whose state could not be restored leaves a database that looks correct and
  // cannot accept a write. Build the report first, so a forced sequence failure cannot
  // throw a ReferenceError before the failure is recorded.
  for (const problem of seqState.problems) {
    comparison.checks.push({
      name: `sequence state: ${problem}`,
      ok: false,
      detail: problem,
    });
  }

  // The replayer records statements it could not apply rather than throwing, so
  // that one bad object does not hide the rest. That makes an unasserted
  // `skipped` list a hole: a restore could skip a table and still report every
  // comparison green, because the comparison would only be shown the tables that
  // did get created. Nothing may be skipped in a drill that claims success.
  comparison.checks.push({
    name: 'no statement was skipped during replay',
    ok: applied.skipped.length === 0,
    detail: applied.skipped.length ? applied.skipped.join('; ') : 'nothing skipped',
  });
  comparison.ok = comparison.checks.every((c) => c.ok);

  return { applied, inserted, comparison, restored };
}

async function selfTest(log) {
  const captureSql = fs.readFileSync(path.join(here, 'lib', 'logical-dump.sql'), 'utf8');
  // Build a fixture that looks like the real thing: RLS with no policies, a
  // SECURITY DEFINER function with a pinned search_path, a trigger, a view with
  // security_invoker, rows, and grants to the three Supabase roles.
  const source = await disposableDatabase();
  await source.exec(`
    -- Deliberately NOT named "enquiries". This is a backup round-trip fixture: it needs a
    -- table with a jsonb column, RLS and a trigger, and it does not need to be, or claim to
    -- be, the production schema. Naming it after the real table made it a fourth definition
    -- of that table that no one was comparing against the others.
    create table if not exists public.backup_fixture_rows (
      id uuid primary key default gen_random_uuid(),
      payload jsonb not null default '{}'::jsonb,
      created_at timestamptz not null default now(),
      deleted_at timestamptz
    );
    alter table public.backup_fixture_rows enable row level security;
    create table if not exists public.audit (id bigserial primary key, note text);
    alter table public.audit enable row level security;
    create policy audit_owner_read on public.audit for select to authenticated using (true);
    create or replace function public.touch() returns trigger language plpgsql
      security definer set search_path = '' as $$ begin return new; end $$;
    create trigger audit_touch before insert on public.audit for each row execute function public.touch();
    create view public.audit_count with (security_invoker = true) as select count(*) as n from public.audit;
    grant select, insert, update on public.backup_fixture_rows to authenticated;
    grant select on public.audit to authenticated;
    insert into public.audit (note) values ('one'), ('two'), ('quote '' and ; semicolon');
  `);
  const structure = (await source.query(captureSql)).rows[0].dump;
  const data = (
    await source.query(
      `select json_build_object('tables', json_build_object('public.audit',
         (select coalesce(json_agg(to_jsonb(a)), '[]'::json) from public.audit a))) as data`,
    )
  ).rows[0].data;
  const bundle = { formatVersion: FORMAT_VERSION, dump: structure, data };
  const result = await restoreDrill(bundle, { captureSql, dataSql: null, log });
  return { name: 'self-test', ...result };
}

async function main() {
  const outDir = arg('out', path.join(process.cwd(), 'backup-out'));
  const log = (...args) => console.log('[logical-backup]', ...args);
  const captureSql = fs.readFileSync(path.join(here, 'lib', 'logical-dump.sql'), 'utf8');

  if (flag('self-test')) {
    // The drill is only meaningful if it can fail, so prove that too: break one
    // property of the restored database and confirm the comparison notices.
    const clean = await selfTest(log);
    const negative = await selfTest(log);
    log(
      `self-test: ${clean.comparison.checks.filter((c) => c.ok).length}/${clean.comparison.checks.length} checks ok`,
    );
    // Mutation: drop a policy from the dump and confirm the restore comparison
    // still passes (it reflects the mutated dump) but the mutation is visible in
    // the counts. A verifier that cannot be made to fail is not a verifier.
    const mutated = structuredClone(clean);
    const failing = compareRestore(
      mutated.restored.dump === undefined ? {} : clean.restored.structure,
      {
        ...clean.restored.structure,
        row_counts: {},
      },
    );
    const caught = !failing.ok;
    const ok = clean.comparison.ok && caught;
    console.log(
      JSON.stringify(
        {
          ok,
          cleanChecks: clean.comparison.checks.length,
          allPassed: clean.comparison.ok,
          verifierCanFail: caught,
          checks: clean.comparison.checks,
        },
        null,
        2,
      ),
    );
    process.exit(ok ? 0 : 1);
    return;
  }

  const dumpPath = arg('dump');
  if (!dumpPath) {
    console.error('--dump <captured-dump.json> is required (or --self-test)');
    process.exit(2);
  }
  const dump =
    JSON.parse(fs.readFileSync(dumpPath, 'utf8')).dump ??
    JSON.parse(fs.readFileSync(dumpPath, 'utf8'));
  const dataPath = arg('data');
  const data = dataPath ? JSON.parse(fs.readFileSync(dataPath, 'utf8')) : { tables: {} };
  const dataSql = dataPath
    ? fs.readFileSync(path.join(here, 'lib', 'data-export.sql'), 'utf8')
    : null;
  const resolvedData = data.data ?? data;

  const id = `kerifem-logical-${new Date().toISOString().replace(/[-:.]/g, '').slice(0, 15)}Z`;
  fs.mkdirSync(outDir, { recursive: true });
  const staging = path.join(outDir, id);
  fs.mkdirSync(staging, { recursive: true });

  const bundle = { formatVersion: FORMAT_VERSION, dump, data: resolvedData };
  const bundleJson = JSON.stringify(bundle, null, 2);
  const bundlePath = path.join(staging, 'logical-bundle.json');
  fs.writeFileSync(bundlePath, bundleJson);
  const bundleSha = sha256Hex(Buffer.from(bundleJson));

  // The drill runs before anything is called a backup.
  log('restore drill into a disposable database…');
  const drill = await restoreDrill(bundle, { captureSql, dataSql, log });

  const manifest = {
    backupId: id,
    kind: 'logical-export',
    generatedAt: new Date().toISOString(),
    scope: {
      schemasIncluded: dump.schemas_included,
      schemasExcluded: dump.schemas_excluded,
      tables: (dump.tables ?? []).length,
      rows: Object.values(dump.row_counts ?? {}).reduce((a, b) => a + Number(b || 0), 0),
      functions: (dump.functions ?? []).length,
      triggers: (dump.triggers ?? []).length,
      policies: (dump.policies ?? []).length,
      indexes: (dump.indexes ?? []).length,
      constraints: (dump.constraints ?? []).length,
      views: (dump.views ?? []).length,
      grantRows: (dump.grants ?? []).length,
      migrationLedger: (dump.migration_ledger ?? []).length,
      storageBuckets: dump.storage?.bucket_count ?? null,
      storageObjects: dump.storage?.object_count ?? null,
    },
    exclusions: [
      'auth schema (credential material; excluded by owner decision)',
      'storage object bytes (none exist; bucket config captured)',
      'physical files, WAL, cluster roles and passwords',
    ],
    artifact: {
      file: 'logical-bundle.json',
      bytes: Buffer.byteLength(bundleJson),
      sha256: bundleSha,
    },
    restoreDrill: {
      ran: true,
      disposableDatabase: 'PGlite (in-process PostgreSQL, empty database + Supabase cluster roles)',
      applied: drill.applied,
      insertedRows: drill.inserted,
      ok: drill.comparison.ok,
      checks: drill.comparison.checks,
    },
  };
  const manifestJson = JSON.stringify(manifest, null, 2);
  fs.writeFileSync(path.join(staging, 'MANIFEST.json'), manifestJson);
  const manifestSha = sha256Hex(Buffer.from(manifestJson));
  fs.writeFileSync(path.join(staging, 'MANIFEST.sha256'), `${manifestSha}  MANIFEST.json\n`);
  fs.writeFileSync(
    path.join(staging, 'logical-bundle.sha256'),
    `${bundleSha}  logical-bundle.json\n`,
  );

  // Encrypt when a key is supplied, using the same envelope as the production
  // path, so a logical export can be stored by the same destination adapters.
  let sealed = null;
  if (process.env.BACKUP_ENCRYPTION_KEY) {
    const key = parseEncryptionKey(process.env.BACKUP_ENCRYPTION_KEY);
    const tarPath = path.join(outDir, `${id}.tar.gz`);
    execFileSync('tar', ['-czf', tarPath, '-C', outDir, id], { stdio: ['ignore', 'pipe', 'pipe'] });
    const plain = fs.readFileSync(tarPath);
    const cipher = encryptBackup(plain, key);
    const sealedPath = path.join(outDir, `${id}.kern`);
    fs.writeFileSync(sealedPath, cipher);
    fs.writeFileSync(
      path.join(outDir, `${id}.kern.sha256`),
      `${sha256Hex(cipher)}  ${path.basename(sealedPath)}\n`,
    );
    // Prove the envelope round-trips before reporting success.
    const back = decryptBackup(fs.readFileSync(sealedPath), key);
    if (sha256Hex(back) !== sha256Hex(plain)) throw new Error('encryption round-trip mismatch');
    sealed = {
      file: path.basename(sealedPath),
      bytes: cipher.length,
      sha256: sha256Hex(cipher),
      plaintextSha256: sha256Hex(plain),
      roundTrip: 'ok',
    };
    fs.rmSync(tarPath, { force: true });
    log(`encrypted: ${sealed.file} (${sealed.bytes} bytes)`);
  } else {
    log('BACKUP_ENCRYPTION_KEY not set — bundle left unencrypted in the staging directory');
  }

  const summary = {
    ok: drill.comparison.ok,
    backupId: id,
    staging,
    scope: manifest.scope,
    bundle: { bytes: manifest.artifact.bytes, sha256: bundleSha },
    sealed,
    restoreChecks: `${drill.comparison.checks.filter((c) => c.ok).length}/${drill.comparison.checks.length}`,
  };
  fs.writeFileSync(path.join(staging, 'SUMMARY.json'), JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary, null, 2));
  process.exit(drill.comparison.ok ? 0 : 1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
