/**
 * Production fidelity harness, and the isolated environment for ordering proofs.
 *
 * Why this exists.
 *
 * The repository already has a "production-shaped" fixture (`productionShaped()` in
 * scripts/backup/lib/shaped-db.mjs`), but it applies the WHOLE repository migration set,
 * including later migrations absent from the archived production snapshot. Recorded in the
 * read-only 2026-12-12 evidence:
 *
 *     productionShaped()                 -> 34 tables, 2 tables with anon TRUNCATE
 *     archived production snapshot       -> 28 tables, 15 tables with anon TRUNCATE
 *
 * That is not a rounding error. `20261220125021_growthos_lifecycle_owner_policies` —
 * whose stated purpose is creating owner policies — also revokes ALL table privileges from
 * `anon` across thirteen tables. So the moment that migration is applied, every
 * anon-TRUNCATE measurement in the fixture collapses from 15 to 2. A preflight that
 * builds its "before" from the full repository set therefore does not reproduce the
 * archived 28-table snapshot and reports a smaller exposure than that capture.
 *
 * This harness builds the archived 17-entry production state: the Supabase-shaped scaffold
 * plus exactly the five Enquiries and twelve mapped migrations recorded in that snapshot.
 * The archived capture records 28 tables, 15 anon-TRUNCATE, 34 policies, 15 functions,
 * and 8 Enquiries columns. This test reproduces those saved metrics locally; it performs
 * no live query.
 *
 * It also provides the ordered-application environment used to prove that the pending
 * migrations can be applied, in order, without violating a dependency — and that the same
 * set applied out of order fails. A claim about ordering that has only been read from the
 * filenames has not been tested.
 *
 * Run: npm run test:production-fidelity
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { ENQUIRIES_HISTORY_MIGRATIONS } from './base-schema.mjs';

const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const MIGRATIONS = path.join(repoRoot, 'supabase/migrations');

/**
 * The 17 migrations recorded in the archived 2026-12-12 ledger snapshot, in exact version order.
 * The five Enquiries entries are ordinary canonical files now; the remaining twelve are the
 * earlier GrowthOS/site migrations.
 */
export const APPLIED_REPO_MIGRATIONS = [
  ...ENQUIRIES_HISTORY_MIGRATIONS.map((file) => path.basename(file, '.sql')),
  '20261123185421_growthos_foundation',
  '20261123185452_growthos_intelligence',
  '20261123185503_growthos_csv_import',
  '20261123185719_growthos_function_privileges',
  '20261123190625_growthos_restrict_service_role',
  '20261123222646_growthos_delete_prospect',
  '20261128164319_growthos_gmail_connection',
  '20261128182200_growthos_hunter_discovery_limiter',
  '20261128184655_growthos_hunter_contacts',
  '20261128194439_growthos_campaigns',
  '20261130173227_site_analytics',
  '20261130173246_growthos_lifecycle',
];

/** The 13 later repository files, in dependency/version order, for the disposable fixture. */
export const UNAPPLIED_MIGRATIONS = [
  '20261220124909_20261201000001_attribution_view_service_role',
  '20261220124951_task_assignment_notifications',
  '20261220125007_document_management',
  '20261220125021_growthos_lifecycle_owner_policies',
  '20261220130215_20261201000005_backup_runs',
  '20261220130230_20261201000006_document_event_identity',
  '20261220130253_20261201000007_audit_event_integrity',
  '20261220130311_20261201000008_site_analytics_purge_hardening',
  '20261220130325_20261201000009_anon_privilege_hardening',
  '20261220130352_20261201000010_default_privilege_hardening',
  '20261220130436_20261206000000_growthos_c1_actor_kind',
  '20261225181921_growthos_ads_campaign_management',
  '20261225181922_ads_credential_pattern_repair',
];

/** Archived read-only values recorded 2026-12-12; not a fresh live production query. */
export const PRODUCTION_TRUTH = {
  tables: 28,
  policies: 15,
  functions: 15,
  enquiries_columns: 8,
  anon_truncate_tables: 15,
  anon_executable_purge: true,
  rls_forced: 0,
};

/** Apply migrations one at a time, as a migration runner without wrapping would. */
async function applyFiles(db, files) {
  const failures = [];
  for (const f of files) {
    try {
      await db.exec(readFileSync(path.join(MIGRATIONS, `${f}.sql`), 'utf8'));
    } catch (err) {
      failures.push({ file: f, error: err.message.split('\n')[0] });
    }
  }
  return failures;
}

/** No extra loose SQL is needed: the recorded Enquiries history is in the canonical chain. */
export const LOOSE_BASE_SQL = [];

/** Rebuild the archived 17-entry production state from migration files only. */
export async function productionBase() {
  const { shapedScaffold } = await import('../backup/lib/shaped-db.mjs');
  const db = await shapedScaffold({ includeBaseSchema: false });
  const failures = await applyFiles(db, APPLIED_REPO_MIGRATIONS);
  return { db, failures };
}

/** A database in the real production state, then the pending migrations applied in order. */
export async function productionPlusPending() {
  const { db, failures } = await productionBase();
  const pendingFailures = await applyFiles(db, UNAPPLIED_MIGRATIONS);
  return { db, failures: [...failures, ...pendingFailures] };
}

const rows = async (db, sql) => (await db.query(sql)).rows;

/** The measurements this harness is built to reproduce. */
export async function measure(db) {
  const [tables] = await rows(
    db,
    `select count(*)::int n from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relkind='r'`,
  );
  const [policies] = await rows(
    db,
    `select count(*)::int n from pg_policies where schemaname='public'`,
  );
  const [functions] = await rows(
    db,
    `select count(*)::int n from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname='public'`,
  );
  const [enqCols] = await rows(
    db,
    `select count(*)::int n from information_schema.columns
      where table_schema='public' and table_name='enquiries'`,
  );
  const [anonTrunc] = await rows(
    db,
    `select count(*)::int n from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relkind='r'
        and has_table_privilege('anon', c.oid, 'TRUNCATE')`,
  );
  const [forced] = await rows(
    db,
    `select count(*)::int n from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relkind='r' and c.relforcerowsecurity`,
  );
  const [purge] = await rows(
    db,
    `select has_function_privilege('anon','public.purge_site_analytics(interval)','execute') as can`,
  );
  return {
    tables: tables.n,
    policies: policies.n,
    functions: functions.n,
    enquiries_columns: enqCols.n,
    anon_truncate_tables: anonTrunc.n,
    rls_forced: forced.n,
    anon_executable_purge: purge.can,
  };
}

// ---------------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------------
const isMain = process.argv[1]?.endsWith('production-fidelity.test.mjs');
if (isMain) {
  const results = [];
  const test = async (name, fn) => {
    try {
      await fn();
      results.push({ name, ok: true });
    } catch (err) {
      results.push({ name, ok: false, detail: err.message.split('\n')[0] });
    }
  };

  await test('the 17 migrations in the archived applied set all apply cleanly', async () => {
    const { db, failures } = await productionBase();
    await db.close();
    assert.deepEqual(failures, [], `migrations failed: ${JSON.stringify(failures)}`);
  });

  await test('the base state reproduces the archived production snapshot metrics', async () => {
    const { db } = await productionBase();
    const m = await measure(db);
    await db.close();
    assert.equal(m.tables, PRODUCTION_TRUTH.tables, 'table count');
    assert.equal(m.policies, PRODUCTION_TRUTH.policies, 'policy count');
    assert.equal(m.functions, PRODUCTION_TRUTH.functions, 'function count');
    assert.equal(m.enquiries_columns, PRODUCTION_TRUTH.enquiries_columns, 'enquiries columns');
    assert.equal(
      m.anon_truncate_tables,
      PRODUCTION_TRUTH.anon_truncate_tables,
      'the 15-table anon TRUNCATE exposure must be reproducible, or every safety ' +
        'measurement taken against this harness is understated',
    );
    assert.equal(m.rls_forced, PRODUCTION_TRUTH.rls_forced, 'FORCE RLS count');
    assert.equal(m.anon_executable_purge, PRODUCTION_TRUTH.anon_executable_purge, 'anon purge');
  });

  await test('the whole-repository fixture understates the exposure, which is why this exists', async () => {
    // Guards the reason for this file. If someone "fixes" the fixture by making the
    // December migrations harmless, this test still passes and the harness stays valid;
    // if someone deletes this harness and goes back to productionShaped(), the number
    // below is what they would be measuring against.
    const { productionShaped } = await import('../backup/lib/shaped-db.mjs');
    const { db } = await productionShaped({ applySecurity: false });
    const m = await measure(db);
    await db.close();
    assert.ok(
      m.anon_truncate_tables < PRODUCTION_TRUTH.anon_truncate_tables,
      `expected the full-repository fixture to show FEWER anon-TRUNCATE tables than ` +
        `production (${PRODUCTION_TRUTH.anon_truncate_tables}); it showed ` +
        `${m.anon_truncate_tables}. If this now equals production, the fixture has been ` +
        `fixed and this harness can be reconsidered -- but do not delete it without ` +
        `checking that test:security-remediation still measures a realistic base.`,
    );
  });

  await test('all thirteen later migrations apply, in order, with no failures', async () => {
    const { db, failures } = await productionPlusPending();
    await db.close();
    assert.deepEqual(
      failures,
      [],
      `pending migrations failed against the production base: ${JSON.stringify(failures)}`,
    );
  });

  await test('audit readiness requires every enabled lifecycle and document trigger', async () => {
    const { db, failures } = await productionPlusPending();
    try {
      assert.deepEqual(failures, [], 'the readiness fixture migrations must apply cleanly');
      await db.exec(`
        insert into auth.users(id,email,email_confirmed_at)
        values ('c4bc43b2-d5bd-448e-bac8-02f87df9dcc8','femzykenterprisesltd@gmail.com',now())
        on conflict (id) do nothing;
        set role authenticated;
        select set_config('request.jwt.claim.sub','c4bc43b2-d5bd-448e-bac8-02f87df9dcc8',false);
      `);
      assert.equal(
        (await db.query('select public.growth_lifecycle_audit_ready() as ready')).rows[0].ready,
        true,
        'complete lifecycle trigger set should be ready for the owner',
      );
      assert.equal(
        (await db.query('select public.growth_document_audit_ready() as ready')).rows[0].ready,
        true,
        'both document audit ledgers should be ready for the owner',
      );

      await db.exec(
        'reset role; alter table public.growth_evidence disable trigger growth_evidence_audit;',
      );
      await db.exec(
        `set role authenticated; select set_config('request.jwt.claim.sub','c4bc43b2-d5bd-448e-bac8-02f87df9dcc8',false);`,
      );
      assert.equal(
        (await db.query('select public.growth_lifecycle_audit_ready() as ready')).rows[0].ready,
        false,
        'a disabled trigger anywhere in the lifecycle set must fail readiness',
      );
      await db.exec(
        'reset role; alter table public.growth_evidence enable trigger growth_evidence_audit;',
      );

      await db.exec(
        'alter table public.growth_documents disable trigger growth_document_audit_change;',
      );
      await db.exec(
        `set role authenticated; select set_config('request.jwt.claim.sub','c4bc43b2-d5bd-448e-bac8-02f87df9dcc8',false);`,
      );
      assert.equal(
        (await db.query('select public.growth_document_audit_ready() as ready')).rows[0].ready,
        false,
        'disabled document-event trigger must fail readiness',
      );
      await db.exec(
        'reset role; alter table public.growth_documents enable trigger growth_document_audit_change;',
      );

      await db.exec(
        'alter table public.growth_documents disable trigger growth_documents_activity_audit;',
      );
      await db.exec(
        `set role authenticated; select set_config('request.jwt.claim.sub','c4bc43b2-d5bd-448e-bac8-02f87df9dcc8',false);`,
      );
      assert.equal(
        (await db.query('select public.growth_document_audit_ready() as ready')).rows[0].ready,
        false,
        'disabled lifecycle document trigger must fail readiness',
      );
      await db.exec(
        'reset role; alter table public.growth_documents enable trigger growth_documents_activity_audit;',
      );
    } finally {
      await db.close();
    }
  });

  await test('applying 06 before 03 fails, proving the ordering constraint is real', async () => {
    // 06 depends on growth_document_events, which 03 creates. If this passes, the
    // ordering claim in the reconciliation report is not actually a constraint.
    const { db } = await productionBase();
    let failed = null;
    try {
      await db.exec(
        readFileSync(
          path.join(MIGRATIONS, '20261220130230_20261201000006_document_event_identity.sql'),
          'utf8',
        ),
      );
    } catch (err) {
      failed = err.message;
    }
    await db.close();
    assert.ok(
      failed,
      'applying 06 before 03 succeeded — either the dependency was removed or this test ' +
        'no longer models the real constraint',
    );
    assert.match(
      String(failed),
      /growth_document_events|does not exist/i,
      `expected a missing-object error, got: ${failed}`,
    );
  });

  await test('the pending set actually removes the anon exposure', async () => {
    // The point of the whole exercise: not "the migrations ran" but "the exposure is gone".
    const { db, failures } = await productionPlusPending();
    const m = await measure(db);
    await db.close();
    assert.deepEqual(failures, [], 'pending migrations must not fail');
    assert.equal(
      m.anon_truncate_tables,
      0,
      `still ${m.anon_truncate_tables} tables anon-TRUNCATEable`,
    );
    assert.equal(m.anon_executable_purge, false, 'anon must not execute the purge function');
  });

  const failed = results.filter((r) => !r.ok);
  console.log(
    JSON.stringify(
      {
        ok: failed.length === 0,
        passed: results.length - failed.length,
        total: results.length,
        results,
      },
      null,
      2,
    ),
  );
  process.exit(failed.length === 0 ? 0 : 1);
}
