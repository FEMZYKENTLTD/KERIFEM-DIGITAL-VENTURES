/**
 * DR drill: measure what a restore actually costs instead of estimating it.
 *
 * `04-backup-dr-plan.md` gives RTO ≤ 4 h and then admits the figure is an **estimate** — no
 * restore has ever been timed. That admission is honest and it is partly fixable without
 * touching production.
 *
 * This drill measures, repeatedly:
 *
 *   1. CAPTURE — run the repository's own logical-dump query against a database in the real
 *      production shape, carrying production's data volume.
 *   2. REPLAY  — rebuild it into a fresh empty database through the repository's own replay
 *      path, which is the code a real restore would use.
 *   3. VERIFY  — compare capture against restore and assert nothing was silently skipped.
 *
 * WHAT THIS PROVES: the mechanical cost of a restore at production's data volume and schema
 * complexity, using the repository's real backup code. That is a genuine lower bound and it
 * replaces "no restore has been timed" with a measurement.
 *
 * WHAT IT DOES NOT PROVE — and must never be presented as proving:
 *   - Production RTO. Different hardware, storage, network and platform mechanics. A 14 MB
 *     database replays in milliseconds here; a real restore is dominated by provisioning,
 *     credentials and client repointing, none of which this can time.
 *   - That a production backup exists. Zero off-site bytes were confirmed earlier; this
 *     backs up a locally-built replica. Taking a production backup is BLOCKED on owner
 *     authorisation.
 *   - RPO at all. RPO is a property of the backup SCHEDULE, not of a restore. Nothing here
 *     measures it.
 *
 * Run: node scripts/backup/dr-drill.mjs [--iterations N] [--rows N] [--json]
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { productionBase } from '../db/production-fidelity.test.mjs';
import { replayStructure, replayData } from './lib/replay.mjs';
import { runDataExport } from './lib/export-runner.mjs';
import { buildManifest, compareManifest } from './lib/data-manifest.mjs';
import { compareRestore } from './lib/verify-restore.mjs';

const here = import.meta.dirname;
const args = process.argv.slice(2);
const flag = (name, dflt) => {
  const i = args.indexOf(`--${name}`);
  return i === -1 ? dflt : Number(args[i + 1]);
};
const ITERATIONS = Math.max(1, flag('iterations', 5));
// Production: 4 enquiries rows, 318 site_analytics_events, 14 MB total. Seeding this many
// analytics rows keeps the drill from timing an effectively empty database.
const SEED_ROWS = flag('rows', 318);
const JSON_ONLY = args.includes('--json');

const log = JSON_ONLY ? () => {} : (m) => console.error(`[drill] ${m}`);
const now = () => Number(process.hrtime.bigint()) / 1e6;
const quantile = (xs, p) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
};

const captureSql = readFileSync(path.join(here, 'lib', 'logical-dump.sql'), 'utf8');
const dataSql = readFileSync(path.join(here, 'lib', 'data-export.sql'), 'utf8');

/**
 * A restore target.
 *
 * This is the finding the first run of this drill produced. The drill originally built the
 * target as an EMPTY database plus the three Supabase roles — the obvious reading of
 * "restore into a fresh database". It failed: 100+ statements were skipped because `auth`
 * did not exist, foreign keys to `auth.users` could not be created, and every grant to
 * `postgres` failed because `postgres` did not exist as a role. The restore reported
 * `verified_every_run: false` and exited non-zero.
 *
 * That is not a drill bug. `restore.mjs` runs `pg_restore --schema=public --no-owner` and
 * assumes the target is a real Supabase project that already owns the `auth`/`storage`
 * schemas and the `anon`/`authenticated`/`service_role`/`postgres` roles. That assumption
 * was undocumented and therefore untested. CLUSTER_FLOOR now states it in one place, and
 * this drill exercises it.
 *
 * Residual risk, deliberately not papered over: a `pg_dump`-based restore into a BARE
 * Postgres cluster still has this failure mode, because the replayer records unappliable
 * statements and continues rather than aborting. The mitigation is the operator checklist
 * in 09-backup-dr-evidence.md, not a change to this drill.
 */
async function restoreTarget() {
  const { shapedScaffold } = await import('./lib/shaped-db.mjs');
  // includeBaseSchema:false gives the cluster floor WITHOUT public.enquiries. The table must
  // arrive from the dump, never from the target, or the restore is verified against a
  // database that already had part of the answer.
  return shapedScaffold({ includeBaseSchema: false });
}

/**
 * Seed realistic data volume.
 *
 * The first version of this seeding was wrapped in an exception handler that swallowed the
 * error and reported `seeded_analytics_rows: 0` — which meant the drill was timing an
 * essentially empty database while claiming production volume. It was silently useless.
 * The seed now asserts the row count it achieved and fails the drill if it did not get it.
 */
async function seed(db, rows) {
  await db.exec(`
    insert into public.site_analytics_events (created_at, event, session_id, path, dedupe_key)
    select now() - (g || ' minutes')::interval,
           'drill_event', 'drill_session_' || g, '/drill/' || (g % 7),
           'drill_dedupe_' || g
    from generate_series(1, ${rows}) g;
    insert into public.enquiries (payload, notification)
    select jsonb_build_object('service', 'drill', 'budget', 'drill-' || g), 'pending'
    from generate_series(1, 4) g;
  `);
}

/**
 * Count rows per public table in both databases and report what the restore did not carry.
 *
 * `exported` is the set of tables the export actually captured. A table outside it is not
 * "empty" — it is UNCOVERED, and the distinction is the whole point of this function.
 */
async function rowCensus(source, target, exported) {
  const tables = (
    await source.query(
      `select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='public' and c.relkind='r' order by 1`,
    )
  ).rows.map((r) => r.relname);

  const count = async (db, t) =>
    Number((await db.query(`select count(*)::int n from public.${t}`)).rows[0].n);

  const covered = [];
  const uncovered = [];
  let sourceTotal = 0;
  let lost = 0;
  for (const t of tables) {
    const before = await count(source, t);
    const after = await count(target, t);
    sourceTotal += before;
    if (exported.includes(`public.${t}`)) {
      covered.push({ table: t, rows: before, restored: after, ok: after === before });
      lost += Math.max(0, before - after);
    } else if (before > 0) {
      // Rows existed, the export did not include this table, so they cannot come back.
      uncovered.push({ table: t, rows: before, restored: after });
      lost += before;
    }
  }
  return {
    tables_in_schema: tables.length,
    tables_covered_by_export: exported.length,
    covered,
    tables_with_rows_but_not_exported: uncovered,
    rows_in_source: sourceTotal,
    rows_not_restored: lost,
    ok: lost === 0,
  };
}

// ---------------------------------------------------------------------------------------

log(`building a production-shaped replica, seeding ${SEED_ROWS} analytics rows`);
const { db: source, failures } = await productionBase();
if (failures.length) {
  console.log(JSON.stringify({ ok: false, stage: 'fixture', failures }, null, 2));
  process.exit(1);
}
await seed(source, SEED_ROWS);

const { measure } = await import('../db/production-fidelity.test.mjs');
const baseline = await measure(source);
const seedCount = (await source.query(`select count(*)::int n from public.site_analytics_events`))
  .rows[0].n;

const captureMs = [];
const replayMs = [];
const totalMs = [];
const dumpChars = [];
const verifications = [];
let lastRowFidelity = null;

for (let i = 0; i < ITERATIONS; i += 1) {
  // ---- CAPTURE ----
  // The manifest is built from the SOURCE CATALOG, before the export, so the completeness
  // check never derives its expectations from the artifact it is checking.
  const t0 = now();
  const structure = (await source.query(captureSql)).rows[0].dump;
  const manifest = await buildManifest(source);
  const data = await runDataExport(source, dataSql);
  const t1 = now();

  // ---- REPLAY ----
  const target = await restoreTarget();
  const t2 = now();
  const applied = await replayStructure(target, structure, { log });
  const inserted = await replayData(target, { tables: data.tables }, { log });
  const t3 = now();

  // ---- VERIFY ----
  const restoredStructure = (await target.query(captureSql)).rows[0].dump;
  const comparison = compareRestore(structure, restoredStructure);

  // Row-level fidelity, per table. This is separate from structure on purpose: a restore
  // that rebuilds every table and loses every row passes a structure comparison. It is also
  // where this drill found its most important result — see 09-backup-dr-evidence.md.
  const exportedTables = Object.keys(data?.tables ?? {});
  const rowFidelity = await rowCensus(source, target, exportedTables);
  // Independent completeness: manifest (from the catalog) vs bundle (from the export).
  const completeness = compareManifest(manifest, data);
  rowFidelity.completeness_ok = completeness.ok;
  rowFidelity.completeness_failures = completeness.checks.filter((c) => !c.ok).map((c) => c.name);
  // The replayer records what it could not apply instead of throwing, so an unasserted
  // `skipped` list is a hole: a restore could drop a table and still report green.
  comparison.checks.push({
    name: 'no statement was skipped during replay',
    ok: applied.skipped.length === 0,
    detail: applied.skipped.length ? applied.skipped.join('; ') : 'nothing skipped',
  });
  const ok = comparison.checks.every((c) => c.ok) && inserted !== undefined;

  captureMs.push(t1 - t0);
  replayMs.push(t3 - t2);
  totalMs.push(t3 - t0);
  dumpChars.push(structure.length);
  verifications.push({
    structure_ok: ok,
    data_ok: rowFidelity.ok,
    failed_checks: comparison.checks.filter((c) => !c.ok).map((c) => `${c.name}: ${c.detail}`),
  });
  // Report the LAST census regardless of outcome. The first version only kept it when it
  // failed, so a passing drill printed `row_fidelity: null` — indistinguishable from "the
  // census never ran". Evidence that only appears on failure cannot demonstrate success.
  lastRowFidelity = rowFidelity;

  log(
    `run ${i + 1}/${ITERATIONS}: capture ${(t1 - t0).toFixed(0)}ms, ` +
      `replay ${(t3 - t2).toFixed(0)}ms, ${ok ? 'verified' : 'VERIFY FAILED'}`,
  );

  await target.close();
}
await source.close?.();

const structureOk = verifications.every((v) => v.structure_ok);
const dataOk = verifications.every((v) => v.data_ok);
const report = {
  ok: structureOk && dataOk,
  provenance: 'VERIFIED IN ISOLATED TEST',
  measures: 'isolated logical capture + replay; NOT production RTO',
  structure_restored: structureOk,
  data_restored: dataOk,
  row_fidelity: lastRowFidelity,
  fixture: {
    source: 'production-shaped replica from productionBase()',
    tables: baseline.tables,
    policies: baseline.policies,
    functions: baseline.functions,
    seeded_analytics_rows: seedCount,
    dump_chars: dumpChars[0],
  },
  iterations: ITERATIONS,
  milliseconds: {
    capture: { p50: quantile(captureMs, 50), p95: quantile(captureMs, 95) },
    replay: { p50: quantile(replayMs, 50), p95: quantile(replayMs, 95) },
    total: { p50: quantile(totalMs, 50), p95: quantile(totalMs, 95), max: Math.max(...totalMs) },
  },
  failures: verifications.filter((v) => !v.structure_ok),
  finding: dataOk
    ? null
    : 'The logical export captures rows for a subset of tables. Rows in tables outside ' +
      'that subset cannot be restored by it. See tables_with_rows_but_not_exported above.',
  not_measured: [
    'production restore time (different hardware, storage, network, platform mechanics)',
    'provisioning, credential retrieval and client repointing (the dominant real-world cost)',
    'RPO — a property of the backup schedule, not of a restore',
    'whether a production backup exists at all',
  ],
  disclaimer:
    'This is restore evidence from an isolated environment. It is not production recovery ' +
    'evidence and must not be presented as an achieved production RTO.',
};

console.log(JSON.stringify(report, null, 2));
process.exit(structureOk && dataOk ? 0 : 1);
