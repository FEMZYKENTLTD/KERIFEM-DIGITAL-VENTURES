#!/usr/bin/env node
/**
 * Offline verification of the repository's reconstructed migration history.
 *
 * Safety properties:
 *   - Reads archived evidence and canonical migration sources only.
 *   - Applies SQL only to an in-memory PGlite database.
 *   - Does not connect to Supabase, edit a ledger, or change production.
 *
 * This proves the current local migration directory matches the archived version
 * map and replays on the disposable fixture. It does NOT prove the live Supabase
 * Branching runner will use the same matching/replay semantics or that a live
 * retry is safe.
 *
 * Run: npm run test:migration-history-rehearsal
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalise } from './sql-normalise.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const MIGRATIONS_DIR = path.join(ROOT, 'supabase/migrations');
const CAPTURE_FILE = path.join(
  ROOT,
  'docs/production-migration-execution-2026-12-06/evidence/current-readonly-capture.json',
);
const HISTORICAL_SQL_FILE = path.join(
  ROOT,
  'docs/production-reconciliation-2026-12-12/evidence/production-only-entries-2026-12-12.json',
);
const STORED_SQL_FILE = path.join(
  ROOT,
  'docs/production-reconciliation-2026-12-12/evidence/production-ledger-sql-2026-12-12.json',
);

const md5 = (value) => createHash('md5').update(value, 'utf8').digest('hex');
const sha256 = (value) => createHash('sha256').update(value).digest('hex');
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

function migrationDirectorySnapshot() {
  return readdirSync(MIGRATIONS_DIR)
    .filter((file) => file.endsWith('.sql'))
    .sort()
    .map((file) => `${file} ${sha256(readFileSync(path.join(MIGRATIONS_DIR, file)))}`);
}

function aclGrants(acl) {
  return acl
    .replace(/^\{|\}$/g, '')
    .split(',')
    .map((entry) => entry.split('/')[0])
    .sort();
}

const beforeMigrationSnapshot = migrationDirectorySnapshot();
const capture = readJson(CAPTURE_FILE);
const historical = readJson(HISTORICAL_SQL_FILE);
const storedSql = readJson(STORED_SQL_FILE);
const fingerprints = capture.ledger?.row_fingerprints;

assert.equal(capture.production_mutated, false, 'archived capture must be read-only');
assert.ok(Array.isArray(fingerprints), 'ledger row fingerprints must be present');
assert.equal(capture.ledger.row_count, fingerprints.length, 'ledger row count mismatch');
assert.equal(fingerprints.length, 28, 'this rehearsal expects the archived 28-row snapshot');
assert.equal(new Set(fingerprints.map((entry) => entry.version)).size, 28);

const mappedEvidence = [
  ...capture.ledger.normalized_sql_comparison.pre_existing_migrations,
  ...capture.ledger.normalized_sql_comparison.newer_migrations,
];
assert.equal(mappedEvidence.length, 23, 'expected 23 repository-mapped ledger entries');
const mappedByVersion = new Map(mappedEvidence.map((entry) => [entry.version, entry]));
assert.equal(mappedByVersion.size, mappedEvidence.length, 'duplicate mapped ledger version');

const historicalByVersion = new Map(historical.entries.map((entry) => [entry.version, entry]));
assert.equal(historicalByVersion.size, 5, 'expected five historical Enquiries entries');

// Replay exactly the historical files represented by the archived production ledger.
// New pending migrations may exist alongside this immutable 28-entry history.
const availableFiles = new Set(readdirSync(MIGRATIONS_DIR).filter((file) => file.endsWith('.sql')));
const migrationFiles = fingerprints.map((entry) => `${entry.version}_${entry.name}.sql`).sort();
assert.equal(migrationFiles.length, 28, 'archived migration manifest count mismatch');
assert.deepEqual(
  migrationFiles.filter((file) => !availableFiles.has(file)),
  [],
  'archived migration filenames must remain present in the repository',
);

let exactStoredMatches = 0;
const knownTextDifferences = [];
for (const fingerprint of fingerprints) {
  const file = `${fingerprint.version}_${fingerprint.name}.sql`;
  const sql = readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
  const historicalEntry = historicalByVersion.get(fingerprint.version);

  if (historicalEntry) {
    assert.equal(historicalEntry.name, fingerprint.name, `historical name mismatch in ${file}`);
    const expectedSql = historicalEntry.statements.join('\n').trimEnd() + '\n';
    assert.equal(sql, expectedSql, `historical SQL was not preserved verbatim in ${file}`);
    continue;
  }

  const evidence = mappedByVersion.get(fingerprint.version);
  assert.ok(evidence, `normalized SQL evidence missing for ${fingerprint.version}`);
  const normalized = normalise(sql);
  assert.equal(normalized.length, evidence.repo_chars, `${file}: repository SQL length drifted`);
  assert.equal(md5(normalized), evidence.repo_md5, `${file}: repository SQL fingerprint drifted`);

  if (normalized.length === evidence.stored_chars && md5(normalized) === evidence.stored_md5) {
    exactStoredMatches += 1;
  } else {
    knownTextDifferences.push(fingerprint.version);
  }
}

assert.equal(exactStoredMatches, 21, 'expected 21 normalized stored-body matches');
assert.deepEqual(
  knownTextDifferences.sort(),
  [storedSql.gmail_version, capture.document_event_gate.ledger_version].sort(),
  'only the documented Gmail grouping and document-event predicate differences are expected',
);
const gmailStored = storedSql.entries[storedSql.gmail_version];
assert.ok(gmailStored?.sql, 'archived Gmail stored SQL body is missing');
assert.equal(
  md5(normalise(gmailStored.sql)),
  gmailStored.normalised_md5,
  'archived Gmail stored body fingerprint changed',
);
assert.equal(capture.document_event_gate.ledger_version, '20261220130230');
assert.match(capture.document_event_gate.difference, /t\.tgenabled/);

const { shapedScaffold } = await import('../backup/lib/shaped-db.mjs');
const db = await shapedScaffold({ includeBaseSchema: false });
try {
  for (const file of migrationFiles) {
    await db.exec(readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8'));
  }

  const enquiryColumns = (
    await db.query(
      `select column_name from information_schema.columns
        where table_schema = 'public' and table_name = 'enquiries'
        order by ordinal_position`,
    )
  ).rows.map((row) => row.column_name);
  assert.deepEqual(
    enquiryColumns,
    historical.net_schema_captured_separately.column_names,
    'replayed Enquiries column names/order do not match the archived catalog capture',
  );

  const enquiryState = (
    await db.query(
      `select pg_get_userbyid(c.relowner) as owner,
              c.relacl::text as acl,
              c.relrowsecurity as rls_enabled
         from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = 'enquiries'`,
    )
  ).rows[0];
  assert.equal(enquiryState.owner, historical.net_schema_captured_separately.owner);
  assert.deepEqual(
    aclGrants(enquiryState.acl),
    aclGrants(historical.net_schema_captured_separately.acl),
    'Enquiries privileges do not match the archived catalog capture',
  );
  assert.equal(enquiryState.rls_enabled, historical.net_schema_captured_separately.rls_enabled);

  const enquiryDetails = (
    await db.query(
      `select
         (select count(*)::int from pg_constraint c
           join pg_class t on t.oid = c.conrelid
           join pg_namespace n on n.oid = t.relnamespace
          where n.nspname = 'public' and t.relname = 'enquiries') as constraints,
         (select count(*)::int from pg_indexes
          where schemaname = 'public' and tablename = 'enquiries') as indexes,
         (select count(*)::int from pg_policies
          where schemaname = 'public' and tablename = 'enquiries') as policies`,
    )
  ).rows[0];
  assert.equal(enquiryDetails.constraints, historical.net_schema_captured_separately.constraints);
  assert.equal(enquiryDetails.indexes, historical.net_schema_captured_separately.indexes);
  assert.equal(enquiryDetails.policies, historical.net_schema_captured_separately.policy_count);

  const metrics = (
    await db.query(
      `select p.prosecdef as security_definer,
              p.provolatile as volatility,
              p.proconfig::text as config,
              p.proacl::text as acl,
              pg_get_functiondef(p.oid) as definition
         from pg_proc p
         join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'enquiry_metrics'`,
    )
  ).rows[0];
  assert.ok(metrics, 'enquiry_metrics() missing after the five historical entries');
  assert.equal(metrics.security_definer, false);
  assert.equal(metrics.volatility, 's');
  assert.match(metrics.config, /search_path/);
  assert.match(metrics.definition, /Africa\/Lagos/);
  assert.match(metrics.definition, /'orders'/);
  assert.match(metrics.definition, /'months'/);
  assert.deepEqual(aclGrants(metrics.acl), ['postgres=X', 'service_role=X']);

  await db.exec('create table public.__migration_history_pending_smoke (id integer primary key);');
  const pendingSmoke = (
    await db.query(
      `select to_regclass('public.__migration_history_pending_smoke') is not null as exists`,
    )
  ).rows[0].exists;
  assert.equal(pendingSmoke, true);
} finally {
  await db.close();
}

assert.deepEqual(
  migrationDirectorySnapshot(),
  beforeMigrationSnapshot,
  'canonical supabase/migrations files changed during the rehearsal',
);

console.log(
  'PASS archived migration manifest: all 28 version/name pairs remain present in the repository',
);
console.log('PASS historical Enquiries SQL: all five files match the archived statements verbatim');
console.log('PASS mapped SQL: 23 repository fingerprints verified; 21 match stored hashes');
console.log(
  'PASS documented differences: Gmail statement grouping and document-event predicate only',
);
console.log('PASS disposable replay: all 28 archived migrations apply in order in PGlite');
console.log(
  'PASS Enquiries result: columns, constraints, indexes, RLS, ACL, and final metrics match the archived capture',
);
console.log(
  'PASS next-step smoke: a subsequent migration statement applies after the reconstructed history',
);
console.log('PASS canonical migration directory: unchanged by the test');
console.log(
  'LIMITATION: this is an offline rehearsal against archived evidence, not a live Supabase Branching test or proof of provider-side no-replay behavior.',
);
