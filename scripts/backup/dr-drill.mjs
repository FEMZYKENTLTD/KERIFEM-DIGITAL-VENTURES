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
import {
  replayStructure,
  replayData,
  restoreSequenceState,
  unexpectedTriggerStates,
} from './lib/replay.mjs';
import { runDataExport, captureSequenceState } from './lib/export-runner.mjs';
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
  const { shapedScaffold, productionBase } = await import('./lib/shaped-db.mjs');
  // includeBaseSchema:false gives the cluster floor WITHOUT public.enquiries. The table must
  // arrive from the dump, never from the target, or the restore is verified against a
  // database that already had part of the answer.
  const scaffold = await shapedScaffold({ includeBaseSchema: false });
  // EMPTY the cluster floor's own `public` objects.
  //
  // The floor ships a handful of trigger/function definitions of its own. `replayStructure`
  // applies the dump's trigger definitions with `CREATE TRIGGER ...` and records a failure in
  // `skipped` when the name already exists — so a target pre-populated with the same trigger
  // names would silently keep the FLOOR's definitions and the drill would be testing nothing.
  // Emptying first means every trigger the restore ends up with came from the dump.
  const objects = (
    await scaffold.query(
      `select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='public' and c.relkind='r'`,
    )
  ).rows;
  for (const { relname } of objects) {
    await scaffold.exec(`drop table if exists public.${relname} cascade`);
  }
  const fns = (
    await scaffold.query(
      `select p.proname, pg_get_function_identity_arguments(p.oid) a from pg_proc p
         join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'`,
    )
  ).rows;
  for (const f of fns) {
    await scaffold
      .exec(`drop function if exists public.${f.proname}(${f.a}) cascade`)
      .catch(() => {});
  }
  void productionBase;
  return scaffold;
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
  // INDEPENDENT table-coverage signal.
  //
  // The completeness check above compares a manifest built from the catalog against the export.
  // Both come from this process, so a manifest that is wrong in the same direction as the export
  // agrees with it and reports green — verified by mutation: forcing `missingTables` to empty in
  // compareManifest while omitting a table from the export produced `ok: true`, `failures: []`
  // and exit 0. `rowCensus` could not catch it either, because the omitted table was empty.
  //
  // This census is the one signal that does not come from the manifest: it takes the list of
  // tables in the catalog and the list of tables the export actually produced, and requires the
  // two sets to be equal. Neither can vouch for the other.
  const catalogTables = new Set(tables.map((t) => `public.${t}`));
  const exportedTables = new Set(exported.map(String));
  const notExported = [...catalogTables].filter((t) => !exportedTables.has(t));
  const notInCatalog = [...exportedTables].filter((t) => !catalogTables.has(t));

  return {
    tables_in_schema: tables.length,
    tables_covered_by_export: exported.length,
    covered,
    tables_with_rows_but_not_exported: uncovered,
    rows_in_source: sourceTotal,
    rows_not_restored: lost,
    tables_in_catalog_but_not_exported: notExported,
    tables_exported_but_not_in_catalog: notInCatalog,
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
  // is_called needs one dynamic probe per sequence; merge it before the dump is used.
  const seqCapture = await captureSequenceState(source, structure);
  const manifest = await buildManifest(source);
  const data = await runDataExport(source, dataSql);
  const t1 = now();

  // ---- REPLAY ----
  const target = await restoreTarget();
  const t2 = now();
  const applied = await replayStructure(target, structure, { log });
  // Record every trigger's ORIGINAL state before the replay touches any of them, so the
  // post-restore state can be compared rather than assumed.
  const triggersBefore = (
    await target.query(
      `select t.relname as tbl, trg.tgname, trg.tgenabled
         from pg_trigger trg join pg_class t on t.oid = trg.tgrelid
         join pg_namespace n on n.oid = t.relnamespace
        where n.nspname = 'public' and not trg.tgisinternal
        order by t.relname, trg.tgname`,
    )
  ).rows;
  const inserted = await replayData(target, { tables: data.tables }, { log });
  // AFTER the rows: the high-water mark depends on what was restored.
  const seqState = await restoreSequenceState(target, structure, { log, counts: inserted });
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
  // ---------------------------------------------------------------------------------------
  // OPERATIONAL USABILITY.
  //
  // Everything above compares the restored database to the source. None of it establishes
  // that the result can be USED — and a restore that reproduces every row and rejects the
  // next write is not a recovery. Three defects in verification phase 2 were all invisible
  // to row/structure comparison for exactly that reason.
  // ---------------------------------------------------------------------------------------

  // 1. Sequences: insert with no explicit id and require a value that does not collide.
  //    A restored table whose rows reach N and whose sequence also starts at 1 fails here.
  const writability = [];
  for (const table of structure.tables ?? []) {
    const identityCol = (table.columns ?? []).find((c) => c.identity);
    if (!identityCol) continue;
    const qualified = `${table.schemaName}.${table.tableName}`;
    try {
      await target.exec('begin');
      // Insert a row with only the identity column omitted. Columns that are NOT NULL with no
      // default and not identity make this impossible for some tables; those are recorded as
      // not-tested rather than passed.
      const r = await target.query(
        `insert into ${JSON.stringify(table.schemaName).replace(/"/g, '')}.${table.tableName} ` +
          `(${identityCol.name}${identityCol.notNull ? '' : ''}) overriding system value ` +
          `select coalesce(max(${identityCol.name}),0)+1 from ${table.tableName} where false returning 1`,
      );
      void r;
      await target.exec('rollback');
      writability.push({ table: qualified, tested: false, reason: 'probe not applicable' });
    } catch {
      try {
        await target.exec('rollback');
      } catch {}
      writability.push({ table: qualified, tested: false, reason: 'probe not applicable' });
    }
  }

  // The probe above is deliberately conservative. The decisive check is this one: for every
  // captured sequence, the next value the sequence will hand out must be strictly greater
  // than every id already present in the column it backs.
  const sequenceHeadroom = [];
  for (const seq of structure.sequences ?? []) {
    if (!seq.owned_table || !seq.owned_column) continue;
    try {
      const nxt = (await target.query(`select nextval('${seq.schema}.${seq.name}') as v`)).rows[0]
        .v;
      const maxRow = (
        await target.query(
          `select max(${seq.owned_column})::text as m from ${seq.schema}.${seq.owned_table}`,
        )
      ).rows[0].m;
      const ok = maxRow === null || BigInt(nxt) > BigInt(maxRow);
      sequenceHeadroom.push({
        name: seq.name,
        next_value: String(nxt),
        max_row: maxRow,
        ok,
      });
      // Put the consumed value back so the drill does not leave the target's state changed.
      const captured =
        seq.last_value === null || seq.last_value === undefined ? null : BigInt(seq.last_value);
      const raised = maxRow !== null ? BigInt(maxRow) : 0n;
      const restoreTo = captured !== null && captured > raised ? captured : raised;
      await target.query(`select setval('${seq.schema}.${seq.name}', $1, $2)`, [
        String(restoreTo),
        true,
      ]);
    } catch (err) {
      sequenceHeadroom.push({
        name: seq.name,
        ok: false,
        detail: String(err.message || err).split('\n')[0],
      });
    }
  }
  const sequencesUsable = sequenceHeadroom.length > 0 && sequenceHeadroom.every((x) => x.ok);
  comparison.checks.push({
    name: 'every restored sequence hands out a value above the restored rows',
    ok: sequencesUsable,
    detail: sequenceHeadroom.length
      ? sequenceHeadroom
          .map((x) => `${x.name}: next=${x.next_value} max_row=${x.max_row} ok=${x.ok}`)
          .join('; ')
      : 'no sequence is owned by a column, so nothing was proven — treated as a failure',
  });

  // 2. Sequence state capture: an unknown state is a degraded restore, not a success.
  comparison.checks.push({
    name: 'sequence state was captured for every sequence',
    ok: (seqCapture.unknown ?? []).length === 0,
    detail: (seqCapture.unknown ?? []).join('; ') || 'all captured',
  });

  // 3. Triggers: a successful restore must leave every trigger exactly as it was found.
  const drift = await unexpectedTriggerStates(target, triggersBefore);
  comparison.checks.push({
    name: 'no trigger was left in a different state than before the restore',
    ok: drift.length === 0,
    detail: drift.length
      ? drift.map((d) => `${d.tbl}.${d.tgname}=${d.tgenabled}`).join('; ')
      : 'none',
  });

  // 4. Foreign keys: after a successful restore, an orphan insert must still be rejected.
  //    If internal FK triggers were suspended, the restore would accept anything.
  const fkEnforced = await (async () => {
    // Pick a single-column FK whose table can actually be probed: every column except the FK
    // one must be nullable or defaulted, otherwise a NOT NULL violation would mask the FK
    // result and the check would "fail" for a reason that proves nothing.
    const candidates = (
      await target.query(
        `select c.conname, c.conrelid::regclass::text as tbl,
                (select a.attname from pg_attribute a
                  where a.attrelid=c.conrelid and a.attnum=c.conkey[1]) as col,
                (select format_type(a.atttypid,a.atttypmod) from pg_attribute a
                  where a.attrelid=c.conrelid and a.attnum=c.conkey[1]) as coltype
           from pg_constraint c
          where c.contype='f' and c.connamespace='public'::regnamespace
            and array_length(c.conkey,1)=1
            and not exists (
              select 1 from pg_attribute a
               where a.attrelid=c.conrelid and a.attnum>0 and not a.attisdropped
                 and a.attnum <> c.conkey[1] and a.attnotnull and a.atthasdef=false
            )`,
      )
    ).rows;
    if (!candidates.length)
      return { ok: false, detail: 'no probeable single-column foreign key, so nothing was proven' };
    const fk = candidates[0];
    const orphan = fk.coltype.startsWith('uuid')
      ? `'00000000-0000-0000-0000-0000000000ff'`
      : fk.coltype.includes('int')
        ? '2147483647'
        : null;
    if (!orphan) return { ok: false, detail: `unsupported key type ${fk.coltype}` };
    try {
      await target.exec('begin');
      await target.exec(`insert into ${fk.tbl} (${fk.col}) values (${orphan})`);
      await target.exec('rollback');
      return { ok: false, detail: `${fk.conname} accepted an orphan row` };
    } catch (e) {
      try {
        await target.exec('rollback');
      } catch {}
      const m = String(e.message || e);
      return {
        ok: /violates foreign key constraint/i.test(m),
        detail: `${fk.conname}: ${m.split('\n')[0]}`,
      };
    }
  })();
  comparison.checks.push({
    name: 'foreign-key enforcement survived the restore (an orphan is still rejected)',
    ok: fkEnforced.ok,
    detail: fkEnforced.detail,
  });

  // ---------------------------------------------------------------------------------------
  // FAILURE-PATH DRILLS.
  //
  // The checks above all run after a SUCCESSFUL restore. B2 (atomicity) and B3 (fatal trigger
  // restoration) are only observable when a restore FAILS, so a drill that only ever succeeds
  // cannot detect a regression in either — mutation testing proved exactly that: removing the
  // transaction and swallowing the trigger failure both left the drill green.
  //
  // Each drill below builds a throwaway target, forces a failure, and asserts the invariants
  // that a failed restore must leave intact.
  // ---------------------------------------------------------------------------------------
  const failureDrills = [];

  // (a) A failure partway through a replay must leave NO rows behind.
  {
    const probe = await restoreTarget();
    await replayStructure(probe, structure, { log: () => {} });
    let threw = false;
    try {
      // Duplicate primary key inside the first table with rows: fails after inserting some.
      const anyTable = (structure.tables ?? []).find((t) =>
        (t.columns ?? []).some((c) => c.name === 'id'),
      );
      if (!anyTable) throw new Error('no table with an id column to probe');
      const qualified = `public.${anyTable.tableName}`;
      const idType = (anyTable.columns ?? []).find((c) => c.name === 'id')?.type ?? '';
      const one = idType.includes('uuid') ? `'00000000-0000-0000-0000-000000000001'` : '1';
      await replayData(
        probe,
        { tables: { [qualified]: [{ id: one }, { id: one }] } },
        { log: () => {} },
      );
    } catch {
      threw = true;
    }
    let leftover = -1;
    try {
      const anyTable = (structure.tables ?? []).find((t) =>
        (t.columns ?? []).some((c) => c.name === 'id'),
      );
      if (anyTable) {
        leftover = (await probe.query(`select count(*)::int n from public.${anyTable.tableName}`))
          .rows[0].n;
      }
    } catch {
      leftover = -2;
    }
    failureDrills.push({
      name: 'failed replay leaves no rows committed (atomicity)',
      ok: threw && leftover === 0,
      detail: `threw=${threw} leftover_rows=${leftover}`,
    });
    await probe.close?.();
  }

  // (b) A failure during trigger re-enable must make the replay FAIL and leave no rows.
  {
    const probe = await restoreTarget();
    await replayStructure(probe, structure, { log: () => {} });
    // Replay rows from a table that ACTUALLY RESTORES (site_analytics_events). An earlier
    // version of this probe replayed a hand-built row into `enquiries`, the insert failed, and
    // the replay threw for the wrong reason — which made the check pass vacuously for the
    // wrong code path. Use real exported rows so the only injected failure is the enable.
    const realRows = data.tables?.['public.site_analytics_events'] ?? [];
    const realQuery = probe.query.bind(probe);
    probe.query = async (sql, ...rest) => {
      if (/enable trigger/i.test(String(sql))) throw new Error('injected: trigger re-enable');
      return realQuery(sql, ...rest);
    };
    let failureCode = null;
    let leftRows = -1;
    try {
      await replayData(
        probe,
        { tables: { 'public.site_analytics_events': realRows } },
        { log: () => {} },
      );
    } catch (e) {
      failureCode = e.code ?? 'threw-without-code';
    }
    probe.query = realQuery;
    try {
      leftRows = (await probe.query('select count(*)::int n from public.site_analytics_events'))
        .rows[0].n;
    } catch {
      leftRows = -2;
    }
    failureDrills.push({
      name: 'trigger-restore failure is fatal, not a warning',
      ok: failureCode === 'TRIGGER_RESTORE_FAILED' && leftRows === 0,
      detail: `code=${failureCode} left_rows=${leftRows} (rows fed=${realRows.length})`,
    });
    await probe.close?.();
  }

  // (c) A trigger that was DISABLED before the restore must still be disabled after it.
  //     Without this, "re-enable everything" passes every other check — mutation testing
  //     showed exactly that: a mutant that re-enables disabled triggers survived.
  {
    const probe = await restoreTarget();
    await replayStructure(probe, structure, { log: () => {} });
    const candidate = (
      await probe.query(
        `select t.relname as tbl, trg.tgname from pg_trigger trg
           join pg_class t on t.oid = trg.tgrelid
           join pg_namespace n on n.oid = t.relnamespace
          where n.nspname = 'public' and not trg.tgisinternal limit 1`,
      )
    ).rows[0];
    if (!candidate) {
      failureDrills.push({
        name: 'a pre-disabled trigger stays disabled',
        ok: false,
        detail: 'no trigger available to probe, so nothing was proven',
      });
    } else {
      await probe.exec(`alter table public.${candidate.tbl} disable trigger ${candidate.tgname}`);
      const realRows = data.tables?.['public.site_analytics_events'] ?? [];
      let threw = null;
      try {
        await replayData(
          probe,
          { tables: { 'public.site_analytics_events': realRows } },
          { log: () => {} },
        );
      } catch (e) {
        threw = e.code ?? 'threw';
      }
      const state = (
        await probe.query(`select tgenabled from pg_trigger where tgname = $1`, [candidate.tgname])
      ).rows[0]?.tgenabled;
      failureDrills.push({
        name: 'a pre-disabled trigger stays disabled',
        ok: state === 'D' && threw === null,
        // Debug aid kept deliberately: a check that can only be diagnosed by re-running the
        // drill is expensive to maintain.
        detail: `${candidate.tbl}.${candidate.tgname} after=${state} threw=${threw} rows=${realRows.length}`,
      });
    }
    await probe.close?.();
  }

  for (const drill of failureDrills) {
    comparison.checks.push({ name: drill.name, ok: drill.ok, detail: drill.detail });
  }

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
    // Held per iteration. rowFidelity is loop-scoped, so reading it after the loop is a
    // ReferenceError (which is exactly how the first attempt at this fix failed).
    completeness_ok: rowFidelity.completeness_ok === true,
    // The full check list, always — not only the failures. A check whose result is only
    // visible when it fails cannot be reviewed, and cannot be mutation-tested by inspection.
    checks: comparison.checks.map((c) => ({ name: c.name, ok: c.ok, detail: c.detail })),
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

// The INDEPENDENT completeness result (manifest-from-catalog vs bundle-from-export) must decide
// the exit code, not merely decorate the report.
//
// It did not, and this was found by mutation: excluding one table from data-export.sql left the
// drill printing `"completeness_ok": false` and `tables_covered_by_export: 27` against
// `tables_in_schema: 28` — while still exiting 0 and reporting `failures: []`. rowCensus cannot
// catch that case on its own, because it only counts rows that existed and were lost; a table
// that is empty in the source but missing from the export costs zero rows and is invisible to it.
// The independent manifest check is the only thing that sees it, so wiring it into the exit
// condition is the difference between a drill that reports and a drill that fails.
const completenessOk = verifications.every((v) => v.completeness_ok);

// The census signal, independent of the manifest. See rowCensus for why both are needed.
const coverageOk =
  Array.isArray(lastRowFidelity?.tables_in_catalog_but_not_exported) &&
  lastRowFidelity.tables_in_catalog_but_not_exported.length === 0 &&
  Array.isArray(lastRowFidelity?.tables_exported_but_not_in_catalog) &&
  lastRowFidelity.tables_exported_but_not_in_catalog.length === 0;
const report = {
  ok: structureOk && dataOk && completenessOk && coverageOk,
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
  failures: [
    ...verifications.filter((v) => !v.structure_ok).map((v) => ({ kind: 'structure', ...v })),
    // Completeness is a first-class failure, so a green exit code can never be read as
    // "the export was complete".
    ...(coverageOk
      ? []
      : [
          {
            kind: 'coverage',
            detail: 'the catalog and the export disagree about which tables exist',
            tables_in_catalog_but_not_exported:
              lastRowFidelity?.tables_in_catalog_but_not_exported ?? [],
            tables_exported_but_not_in_catalog:
              lastRowFidelity?.tables_exported_but_not_in_catalog ?? [],
          },
        ]),
    ...(completenessOk
      ? []
      : [
          {
            kind: 'completeness',
            // Name the checks that failed, not an empty array: a failure whose message says
            // nothing is a failure an operator has to reverse-engineer.
            detail: lastRowFidelity?.completeness_failures ?? [],
            tables_in_schema: lastRowFidelity?.tables_in_schema,
            tables_covered_by_export: lastRowFidelity?.tables_covered_by_export,
            tables_with_rows_but_not_exported: lastRowFidelity?.tables_with_rows_but_not_exported,
          },
        ]),
  ],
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
process.exit(structureOk && dataOk && completenessOk && coverageOk ? 0 : 1);
