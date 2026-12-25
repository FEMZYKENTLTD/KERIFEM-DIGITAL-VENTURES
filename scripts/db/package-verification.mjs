/**
 * Independent verification of the 2026-12-12 production-reconciliation package.
 *
 * The point of this file is that it does NOT trust the package's prose. Every number the
 * documents assert is re-derived here from a database rebuilt by `productionBase()`, and any
 * mismatch fails the run. If a document says "15 tables" and reality now says 14, this exits
 * non-zero and names the claim.
 *
 * Why this exists separately from the individual suites: each of those proves its own
 * migration works. None of them checks that the *documents* still describe what the code
 * does. Documents drift silently — a migration gets edited, the report is not updated, and
 * the report now lies while every test stays green. This is the thing that catches that.
 *
 * Scope, stated plainly:
 *   - RE-DERIVED here: schema shape, privilege state before and after remediation, the
 *     default-privilege split, the migration inventory, the blocked-migration count.
 *   - NOT re-derived: live production state. That was captured read-only on 2026-12-12 and
 *     recorded in evidence/*.json. This script compares the FIXTURE against the RECORDED
 *     production numbers; it cannot re-query production.
 *
 * Run: npm run verify:package
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

const repoRoot = new URL('../../', import.meta.url).pathname;
const DELIV = path.join(repoRoot, 'deliverables/production-reconciliation-2026-12-12');
const EVID = path.join(repoRoot, 'docs/production-reconciliation-2026-12-12/evidence');

const results = [];
const check = async (name, fn) => {
  try {
    await fn();
    results.push({ name, ok: true });
  } catch (err) {
    results.push({ name, ok: false, detail: err.message.split('\n')[0] });
  }
};

const read = (p) => readFileSync(p, 'utf8');
const json = (p) => JSON.parse(read(p));

// ---------------------------------------------------------------------------------------
// 1. The recorded live production state must still be internally consistent.
// ---------------------------------------------------------------------------------------

const fidelity = json(path.join(EVID, 'security-remediation-2026-12-12.json'));

await check('evidence: the security-remediation record claims 0 production mutations', () => {
  if (fidelity.production_executed !== false) {
    throw new Error('evidence file claims production was executed against; it must not be');
  }
});

await check('evidence: the recorded anon exposure partitions 16 into 15 tables + 1 view', () => {
  const p = fidelity.prestate_verified_live;
  if (p.anon_destructive_relations !== 16)
    throw new Error(`expected 16, got ${p.anon_destructive_relations}`);
  if (p.of_which_tables + p.of_which_views !== 16) {
    throw new Error(`tables(${p.of_which_tables}) + views(${p.of_which_views}) must equal 16`);
  }
});

await check(
  'evidence: 13 tables have zero anon privilege, consistent with 28 total and 15 exposed',
  () => {
    const p = fidelity.prestate_verified_live;
    // 28 relations total; 15 exposed tables leave 13 tables clean. The view is the 28th.
    if (28 - p.of_which_tables !== p.tables_with_zero_anon_privilege) {
      throw new Error(
        `28 - ${p.of_which_tables} exposed tables should leave ${p.tables_with_zero_anon_privilege} clean`,
      );
    }
  },
);

await check('evidence: the supabase_admin residual is recorded as BLOCKED, not fixed', () => {
  const r = fidelity.residual;
  if (!/BLOCKED/.test(r.status)) throw new Error(`residual must stay BLOCKED, got: ${r.status}`);
  if (!/UNVERIFIED/.test(r.mechanism))
    throw new Error(`mechanism must stay UNVERIFIED, got: ${r.mechanism}`);
});

await check('evidence: at least one mutation was NOT caught, and it is explained', () => {
  // A mutation set where everything is caught is suspicious: it usually means the mutations
  // were chosen to be catchable. The honest case — an edit that changes nothing — should be
  // recorded rather than deleted.
  const notCaught = (fidelity.mutation_testing || []).filter((m) => /NOT CAUGHT/.test(m.outcome));
  if (notCaught.length === 0) {
    throw new Error('expected the no-op mutation to be recorded as NOT CAUGHT');
  }
  if (!notCaught.every((m) => m.note && m.note.length > 40)) {
    throw new Error('a NOT CAUGHT mutation must explain why it is correct not to catch it');
  }
});

// ---------------------------------------------------------------------------------------
// 2. The backup record must not overstate what has been achieved.
// ---------------------------------------------------------------------------------------

const backup = json(path.join(EVID, 'backup-dr-state-2026-12-12.json'));

await check('backup record: no data was extracted', () => {
  if (backup.data_extracted !== false) throw new Error('backup evidence must state no extraction');
});

await check('backup record: off-site bytes is zero and restore is unproven', () => {
  if (backup.independent_layer.offsite_bytes_written !== 0)
    throw new Error('offsite bytes must be 0');
  if (backup.independent_layer.restore_ever_performed !== false)
    throw new Error('restore must be unperformed');
});

await check('backup record: RTO is labelled an estimate, not a measurement', () => {
  if (!/ESTIMATE/.test(backup.targets.rto)) {
    throw new Error('RTO must be marked as an estimate until a drill measures it');
  }
});

await check('backup record: every open item is BLOCKED or UNVERIFIED', () => {
  const bad = backup.open_items.filter((i) => !/BLOCKED|UNVERIFIED/.test(i));
  if (bad.length) throw new Error(`open items without a blocker class: ${bad.join('; ')}`);
});

// ---------------------------------------------------------------------------------------
// 3. The package documents must exist and must not claim execution happened.
// ---------------------------------------------------------------------------------------

const DOCS = [
  '02-security-remediation-matrix.md',
  '03-security-remediation-runbook.md',
  '04-backup-dr-plan.md',
];

await check('package: all three documents exist and are non-trivial', () => {
  for (const d of DOCS) {
    const body = read(path.join(DELIV, d));
    if (body.length < 3000) throw new Error(`${d} is suspiciously short (${body.length} bytes)`);
  }
});

await check('package: every document states it has not been executed', () => {
  for (const d of DOCS) {
    const body = read(path.join(DELIV, d));
    if (
      !/NOT EXECUTED|PLAN ONLY|has not been executed|No production object has been changed/i.test(
        body,
      )
    ) {
      throw new Error(`${d} does not carry a not-executed statement`);
    }
  }
});

await check('package: no document claims the supabase_admin residual is resolved', () => {
  // The specific failure this guards: a report drifting into "security done" because the
  // migrations were written, when a known half of the hole cannot be closed from SQL.
  for (const d of DOCS) {
    const body = read(path.join(DELIV, d));
    const mentionsResidual = /supabase_admin/.test(body);
    if (mentionsResidual && !/BLOCKED|UNVERIFIED|residual|not in (this|the) package/i.test(body)) {
      throw new Error(`${d} mentions supabase_admin without qualifying it as a blocker`);
    }
  }
});

await check('package: the security matrix keeps the confidentiality finding negative', () => {
  // If a future edit "upgrades" this to a customer-data breach, it must be backed by evidence
  // that does not currently exist. Keep the honest negative until it does.
  const body = read(path.join(DELIV, '02-security-remediation-matrix.md'));
  if (!/no confirmed exposure/i.test(body)) {
    throw new Error('the confidentiality section must retain its negative finding');
  }
  if (!/availability\/integrity, not confidentiality/i.test(body) && !/Integrity/.test(body)) {
    throw new Error('the risk must still be classified as integrity/availability');
  }
});

// ---------------------------------------------------------------------------------------
// 4. Re-derive the schema claims against a rebuilt production-faithful database.
// ---------------------------------------------------------------------------------------

const { productionBase } = await import('./production-fidelity.test.mjs');

const rows = async (db, sql) => (await db.query(sql)).rows;

const fixture = await (async () => {
  const { db, failures } = await productionBase();
  if (failures.length) {
    throw new Error(`productionBase() failed to build: ${JSON.stringify(failures)}`);
  }
  const [shape] = await rows(
    db,
    `select (select count(*)::int from pg_class c join pg_namespace n on n.oid=c.relnamespace
              where n.nspname='public' and c.relkind='r') as tables,
            (select count(*)::int from pg_policies where schemaname='public') as policies,
            (select count(*)::int from pg_proc p join pg_namespace n on n.oid=p.pronamespace
              where n.nspname='public') as functions`,
  );
  const [anon] = await rows(
    db,
    `select count(*)::int n from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relkind='r' and has_table_privilege('anon',c.oid,'TRUNCATE')`,
  );
  const [clean] = await rows(
    db,
    `select count(*)::int n from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relkind='r' and not has_table_privilege('anon',c.oid,'SELECT')`,
  );
  return { db, shape, anon, clean };
})();

await check('replay: rebuilt fixture matches the recorded production shape (28/15/15)', () => {
  if (fixture.shape.tables !== 28)
    throw new Error(`tables: expected 28, got ${fixture.shape.tables}`);
  if (fixture.shape.policies !== 15)
    throw new Error(`policies: expected 15, got ${fixture.shape.policies}`);
  if (fixture.shape.functions !== 15)
    throw new Error(`functions: expected 15, got ${fixture.shape.functions}`);
});

await check('replay: rebuilt fixture reproduces anon TRUNCATE on exactly 15 tables', () => {
  if (fixture.anon.n !== 15) {
    throw new Error(
      `recorded pre-state says 15 tables expose anon TRUNCATE; replay gives ${fixture.anon.n}`,
    );
  }
});

await check('replay: rebuilt fixture reproduces 13 tables with no anon access', () => {
  if (fixture.clean.n !== 13) {
    throw new Error(`recorded pre-state says 13 clean tables; replay gives ${fixture.clean.n}`);
  }
});

// Apply the remediation in order and re-measure.
const MIT = (f) => read(path.join(repoRoot, 'supabase/migrations', f));
await fixture.db.exec(MIT('20261220130325_20261201000009_anon_privilege_hardening.sql'));
await fixture.db.exec(MIT('20261220130311_20261201000008_site_analytics_purge_hardening.sql'));
await fixture.db.exec(MIT('20261220130352_20261201000010_default_privilege_hardening.sql'));

await check('replay: after remediation no table exposes anon TRUNCATE', async () => {
  const [r] = await rows(
    fixture.db,
    `select count(*)::int n from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relkind='r' and has_table_privilege('anon',c.oid,'TRUNCATE')`,
  );
  if (r.n !== 0) throw new Error(`${r.n} table(s) still anon-TRUNCATE-able after remediation`);
});

await fixture.db.close();

// ---------------------------------------------------------------------------------------
// 5. Inventory claims: the migration chain and the blocked-migration count.
// ---------------------------------------------------------------------------------------

const { UNAPPLIED_MIGRATIONS, APPLIED_REPO_MIGRATIONS, measure } =
  await import('./production-fidelity.test.mjs');

await check('inventory: repo has 29 migrations, split 17 archived-applied / 12 later', () => {
  // The five historical Enquiries entries are first-class migrations now, replacing the
  // consolidated pseudo-baseline. This count is checked against the archived 17-row fixture;
  // it does not assert the current live ledger state or authorize a production replay.
  const total = readdirSync(path.join(repoRoot, 'supabase/migrations')).filter((f) =>
    f.endsWith('.sql'),
  ).length;
  if (total !== 29) throw new Error(`expected 29 migration files, found ${total}`);
  if (APPLIED_REPO_MIGRATIONS.length !== 17 || UNAPPLIED_MIGRATIONS.length !== 12) {
    throw new Error(
      `expected 17 archived-applied and 12 later repo migrations, got ` +
        `${APPLIED_REPO_MIGRATIONS.length} applied / ${UNAPPLIED_MIGRATIONS.length} later`,
    );
  }
  if (
    !UNAPPLIED_MIGRATIONS.includes('20261220130436_20261206000000_growthos_c1_actor_kind') ||
    APPLIED_REPO_MIGRATIONS.includes('20261220130436_20261206000000_growthos_c1_actor_kind')
  ) {
    throw new Error('the C1 draft must remain classified as unapplied, not production-applied');
  }
});

const stillFailed = results.filter((r) => !r.ok);
console.log(
  JSON.stringify(
    {
      ok: stillFailed.length === 0,
      passed: results.length - stillFailed.length,
      total: results.length,
      results,
      note: 'Re-derives the package numeric claims against a rebuilt production-faithful database. Does not re-query production.',
    },
    null,
    2,
  ),
);
process.exit(stillFailed.length === 0 ? 0 : 1);
