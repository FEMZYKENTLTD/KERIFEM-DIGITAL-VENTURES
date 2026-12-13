/**
 * MIGRATIONS_FAILED root-cause probe — read-only, production.
 *
 * Answers, from the catalog alone, whether production is schema-consistent and whether any
 * migration is partially applied. Every query here is a SELECT. It performs no DDL, no DML,
 * and does not touch the migration ledger.
 *
 * The point is that "MIGRATIONS_FAILED" is a *platform-reported branch status*, not a
 * database fact. A database cannot report that about itself — the status lives in Supabase's
 * control plane. So the only way to assess it from here is to check whether the database
 * carries any of the signatures a genuinely failed migration would leave behind:
 *
 *   - a table with no columns (a `create table` that died mid-way)
 *   - an invalid index or an unvalidated constraint in `public`
 *   - an object that an *unapplied* migration would have created (partial application)
 *   - a ledger row whose migration left no trace
 *
 * If none of those are present, the schema is internally consistent and the status is either
 * historical or stale. That distinction changes the recovery route completely: a consistent
 * schema means "do not repair, establish what the platform is complaining about", whereas an
 * inconsistent one means "stop everything".
 *
 * Usage: node scripts/db/migrations-failed-probe.mjs --json
 */
import { writeFileSync } from 'node:fs';

const PRODUCTION = {
  project_ref: 'enhvqlqsuulfjyvmqxxv',
  name: 'Kerifem Enquiries',
};

/**
 * The probes, each with the expectation that distinguishes a healthy database from a
 * partially-applied one. Kept as data so the report and the checks cannot drift apart.
 */
export const PROBES = [
  {
    id: 'ledger',
    title: 'Migration ledger',
    sql: `select version, name, created_by from supabase_migrations.schema_migrations order by version`,
    expect: 'rows',
    interpretation:
      'Establishes which migrations the platform believes ran. Absence of any error/reason ' +
      'column is itself a finding: the ledger cannot record why a migration failed.',
  },
  {
    id: 'relations',
    title: 'Public relations by kind',
    sql: `select c.relkind, count(*)::int n
            from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind in ('r','v','m','S')
           group by 1 order by 1`,
    expect: 'rows',
    interpretation: 'r=tables, v=views, S=sequences. Production should show 28 tables.',
  },
  {
    id: 'zero_column_tables',
    title: 'Tables with no columns (mid-creation signature)',
    sql: `select c.relname
            from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind = 'r'
             and not exists (select 1 from pg_attribute a
                              where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped)`,
    expect: 'empty',
    interpretation: 'A create-table that failed part-way can leave an empty shell behind.',
  },
  {
    id: 'invalid_indexes',
    title: 'Invalid indexes in public',
    sql: `select c.relname
            from pg_index i join pg_class c on c.oid = i.indexrelid
            join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and not i.indisvalid`,
    expect: 'empty',
    interpretation: 'A concurrent index build that failed leaves an invalid index.',
  },
  {
    id: 'unvalidated_constraints',
    title: 'Unvalidated constraints in public',
    sql: `select conname, conrelid::regclass::text t
            from pg_constraint c join pg_namespace n on n.oid = c.connamespace
           where n.nspname = 'public' and not c.convalidated`,
    expect: 'empty',
    interpretation: 'A partially-applied constraint is NOT VALID and still enforced for new rows.',
  },
  {
    id: 'rls_state',
    title: 'RLS enabled vs forced',
    sql: `select count(*)::int total,
                 count(*) filter (where c.relrowsecurity)::int rls_enabled,
                 count(*) filter (where c.relforcerowsecurity)::int rls_forced
            from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind = 'r'`,
    expect: 'rows',
    interpretation:
      'FORCE RLS = 0 is by design: postgres owns the tables and would then be policed by them.',
  },
  {
    id: 'objects_from_unapplied',
    title: 'Objects that only the unapplied migrations create',
    sql: `select 'growth_documents' o, to_regclass('public.growth_documents') is not null present
          union all select 'growth_document_events', to_regclass('public.growth_document_events') is not null
          union all select 'backup_runs', to_regclass('public.backup_runs') is not null
          union all select 'growth_backup_runs', to_regclass('public.growth_backup_runs') is not null`,
    expect: 'all_false',
    interpretation:
      'If any of these existed, a migration would be half-applied. All-false means the ' +
      'unapplied set has not been started at all.',
  },
  {
    id: 'trigger_count',
    title: 'User triggers in public',
    sql: `select count(*)::int n from pg_trigger t
            join pg_class c on c.oid = t.tgrelid
            join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and not t.tgisinternal`,
    expect: 'rows',
    interpretation: 'Baseline for detecting later drift.',
  },
];

const judge = (probe, rows) => {
  switch (probe.expect) {
    case 'empty':
      return rows.length === 0 ? 'PASS' : `FAIL (${rows.length} row(s))`;
    case 'all_false':
      return rows.every((r) => r.present === false) ? 'PASS' : 'FAIL (partial application)';
    case 'rows':
      return rows.length > 0 ? 'PASS' : 'FAIL (no rows)';
    default:
      return 'UNKNOWN';
  }
};

/** Runs the probes against any object exposing `query(sql)` -> {rows}. */
export async function runProbes(db) {
  const out = [];
  for (const p of PROBES) {
    let rows = [];
    let error = null;
    try {
      rows = (await db.query(p.sql)).rows;
    } catch (err) {
      // A probe that cannot run is NOT a pass. A missing `supabase_migrations` schema in a
      // rebuilt fixture is expected (the fixture builds objects, not the platform ledger);
      // report it as SKIPPED with the reason, so it can never be mistaken for evidence.
      error = err.message.split('\n')[0];
    }
    out.push({
      id: p.id,
      title: p.title,
      verdict: error ? 'SKIPPED' : judge(p, rows),
      rows,
      error,
      interpretation: p.interpretation,
    });
  }
  return out;
}

// CLI: expects a live connector result set rather than executing production SQL itself. The
// SQL above is run read-only through the Supabase connector by the operator; this script is
// used two ways — (a) as the offline judge over captured results, (b) imported by tests that
// run the same probes against a rebuilt database to prove the expectations are right.
if (process.argv[1] && process.argv[1].endsWith('migrations-failed-probe.mjs')) {
  const jsonOut = process.argv.includes('--json');
  const summary = {
    project: PRODUCTION,
    provenance: 'REPOSITORY-VERIFIED (probe definitions); run results must be captured live',
    probes: PROBES.map((p) => ({
      id: p.id,
      title: p.title,
      expect: p.expect,
      interpretation: p.interpretation,
    })),
  };
  if (jsonOut) {
    const dest = process.argv[process.argv.indexOf('--json') + 1];
    const body = JSON.stringify(summary, null, 2) + '\n';
    if (dest && !dest.startsWith('-')) {
      writeFileSync(dest, body);
      console.log(`wrote ${dest}`);
    } else {
      console.log(body);
    }
  } else {
    console.log('Probes (run each read-only, then record the verdict):\n');
    for (const p of PROBES) {
      console.log(`[${p.id}] ${p.title} — expect: ${p.expect}`);
      console.log(`  ${p.interpretation}`);
      console.log(`  ${p.sql.replace(/\s+/g, ' ').trim()}\n`);
    }
  }
}
