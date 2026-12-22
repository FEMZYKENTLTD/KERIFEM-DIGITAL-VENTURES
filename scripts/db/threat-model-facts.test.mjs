/**
 * Guard: the security threat model's reachability claims must stay true.
 *
 * `deliverables/.../02-security-remediation-matrix.md` §6 argues that the object-level `anon`
 * grants on 15 tables are LATENT rather than ACTIVE, because three things hold at once:
 * RLS is enabled, no policy admits `anon`, and `anon` cannot create objects in `public`.
 * It also argues that the one genuinely reachable capability is `anon`'s EXECUTE on the
 * unpinned SECURITY DEFINER `purge_site_analytics`.
 *
 * Every one of those is a fact about the REPOSITORY's migrations, and any of them could be
 * undone by a future migration — a policy added for `anon`, `CREATE` granted on `public`,
 * `EXECUTE` granted on the purge function. If one flips, the document is silently wrong and
 * an owner reading it would under-estimate the exposure.
 *
 * This suite rebuilds the schema from the production-shaped base and asserts the facts the
 * argument depends on. If it fails, the document needs revising — not the test.
 *
 * Scope note: this models the migrations AS REPOSITORY ARTEFACTS. It does not prove anything
 * about the live database's current state; that is what the read-only production queries in
 * the document record. Both are needed and they are not interchangeable.
 *
 * Run: npm run test:threat-model-facts
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { productionBase } from './production-fidelity.test.mjs';
import { shapedScaffold } from '../backup/lib/shaped-db.mjs';
import { stripComments } from './sql-normalise.mjs';
import { ENQUIRIES_HISTORY_MIGRATIONS } from './base-schema.mjs';

const repoRoot = new URL('../../', import.meta.url).pathname;
const MIGDIR = path.join(repoRoot, 'supabase/migrations');

const results = [];
const test = async (name, fn) => {
  try {
    await fn();
    results.push({ name, ok: true });
  } catch (err) {
    results.push({ name, ok: false, detail: err.message.split('\n')[0] });
  }
};

// productionBase() returns { db, failures } — the harness records migration failures rather
// than throwing, so they must be asserted here or a broken fixture would look like a clean run.
const { db, failures } = await productionBase();
if (failures.length) {
  console.error(JSON.stringify({ ok: false, stage: 'fixture', failures }, null, 2));
  process.exit(1);
}

const q = async (sql, params) => (await db.query(sql, params)).rows;

/** The 15 tables the document names. Kept explicit: a silent addition would be a finding. */
const AFFECTED_TABLES = [
  'growth_communications',
  'growth_contacts',
  'growth_milestones',
  'growth_notes',
  'growth_onboarding_checklist',
  'growth_opportunities',
  'growth_project_tasks',
  'growth_projects',
  'growth_proposal_revisions',
  'growth_proposals',
  'growth_prospect_tags',
  'growth_retention_reviews',
  'growth_tags',
  'site_analytics_events',
  'site_analytics_sessions',
];

// ---------------------------------------------------------------------------------------
// The three conditions that make finding (a) latent rather than active.
// ---------------------------------------------------------------------------------------

/**
 * Detection queries, extracted as functions so the negative controls below can run them
 * against a deliberately broken database. A guard that has never been seen to fire on a
 * dirty input is indistinguishable from a guard that cannot fire at all.
 */
const detectTablesWithoutRls = async (handle) =>
  (
    await handle.query(
      `select c.relname, c.relrowsecurity
       from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relkind='r'
        and c.relacl::text ~ 'anon=arwdDxtm'
      order by 1`,
    )
  ).rows;

const detectAnonPolicies = async (handle, tables) =>
  (
    await handle.query(
      `select c.relname, p.polname
       from pg_policy p join pg_class c on c.oid=p.polrelid
       join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public'
        and (c.relname = any($1) or $1 is null)
        and (p.polroles::oid[] = '{0}'::oid[] or 'anon'::regrole::oid = any(p.polroles))`,
      [tables],
    )
  ).rows;

await test('the fixture actually contains the 15 tables the argument is about', async () => {
  // Closes the vacuity hole flagged in 10-adversarial-review.md §3.3. "All 15 have RLS
  // enabled" is vacuously true over an empty result set, so a fixture that stopped loading
  // these tables would look like a pass. Assert the population first, then the property.
  const present = (
    await db.query(
      `select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='public' and c.relkind='r' and c.relname = any($1) order by 1`,
      [AFFECTED_TABLES],
    )
  ).rows.map((r) => r.relname);
  const missing = AFFECTED_TABLES.filter((t) => !present.includes(t));
  if (missing.length) {
    throw new Error(
      `the fixture is missing ${missing.length} of the 15 tables the severity argument is ` +
        `about: ${missing.join(', ')}. Every check below would pass vacuously over them.`,
    );
  }
  if (present.length !== 15) {
    throw new Error(`expected exactly 15 tables in the population, found ${present.length}`);
  }
});

await test('all 15 tables wearing anon=arwdDxtm have RLS enabled', async () => {
  const rows = await detectTablesWithoutRls(db);
  const names = rows.map((r) => r.relname);
  // Guard the empty-set case explicitly: zero rows here would mean the detector found no
  // table with anon=arwdDxtm at all, which is either a real remediation or a broken query.
  if (rows.length === 0) {
    throw new Error(
      'no table carries anon=arwdDxtm. Either migration 09 has been applied to this ' +
        'reconstructed schema, or detectTablesWithoutRls() is broken. Both need a human.',
    );
  }
  if (rows.length !== 15) {
    throw new Error(`expected 15 tables with anon=arwdDxtm, found ${rows.length}`);
  }
  const unexpected = names.filter((n) => !AFFECTED_TABLES.includes(n));
  if (unexpected.length) {
    throw new Error(
      `tables carry anon=arwdDxtm but are not in the document's list of 15: ${unexpected.join(', ')}. ` +
        `The severity argument is scoped to a known set; update the document.`,
    );
  }
  const withoutRls = rows.filter((r) => r.relrowsecurity !== true).map((r) => r.relname);
  if (withoutRls.length) {
    throw new Error(
      `RLS is NOT enabled on ${withoutRls.join(', ')} — finding (a) is now an ACTIVE exposure, ` +
        `not a latent one. The matrix must be revised.`,
    );
  }
});

await test('no policy on those tables admits anon or PUBLIC', async () => {
  // `polroles = {0}` means PUBLIC (every role, including anon). Any such policy makes the
  // grant live.
  const rows = await detectAnonPolicies(db, AFFECTED_TABLES);
  if (rows.length) {
    throw new Error(
      `a policy now admits anon or PUBLIC on: ${rows.map((r) => `${r.relname}.${r.polname}`).join(', ')}. ` +
        `The object-level grants are reachable through it — finding (a) becomes ACTIVE.`,
    );
  }
});

await test('anon holds USAGE but not CREATE on the public schema', async () => {
  const [row] = await q(
    `select has_schema_privilege('anon','public','USAGE') as usage,
            has_schema_privilege('anon','public','CREATE') as create`,
  );
  if (row.usage !== true)
    throw new Error('anon lost USAGE on public; the documented baseline is wrong');
  if (row.create === true) {
    throw new Error(
      'anon can now CREATE in public — an unidentified route to object creation exists, and ' +
        'finding (d) no longer holds. Escalate before changing the document.',
    );
  }
});

await test('anon is not a login role and has no privileged attributes', async () => {
  const [row] = await q(
    `select rolcanlogin, rolsuper, rolcreaterole, rolbypassrls from pg_roles where rolname='anon'`,
  );
  if (!row) throw new Error('role anon does not exist in the reconstructed schema');
  for (const [k, v] of Object.entries(row)) {
    if (v === true)
      throw new Error(`anon.${k} is true — the "cannot connect directly" premise fails`);
  }
});

// ---------------------------------------------------------------------------------------
// Finding (e): the one reachable capability.
// ---------------------------------------------------------------------------------------

await test('exactly one SECURITY DEFINER function in public is executable by anon', async () => {
  const rows = await q(
    `select p.proname, p.proconfig::text as config
       from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname='public' and p.prosecdef
        and has_function_privilege('anon', p.oid, 'EXECUTE')
      order by 1`,
  );
  if (rows.length !== 1) {
    throw new Error(
      `expected exactly one anon-executable SECURITY DEFINER in public, found ${rows.length}: ` +
        rows.map((r) => r.proname).join(', '),
    );
  }
  if (rows[0].proname !== 'purge_site_analytics') {
    throw new Error(`the anon-executable definer is ${rows[0].proname}, not purge_site_analytics`);
  }
  // It must still be UNPINNED, otherwise finding (e) is already fixed and the document is stale.
  const cfg = rows[0].config || '';
  if (/search_path=(""|'')/.test(cfg.replace(/\s/g, ''))) {
    throw new Error(
      'purge_site_analytics now pins search_path — finding (e) is remediated. The matrix must ' +
        'be revised to show it closed, and this assertion inverted.',
    );
  }
});

await test('the document still classifies (c) as latent, not as an active TRUNCATE vuln', async () => {
  // A documentation guard. The whole point of this revision was to stop (c) being restated as
  // an active anon TRUNCATE vulnerability. This fails if the wording comes back.
  const doc = readFileSync(
    path.join(
      repoRoot,
      'deliverables/production-reconciliation-2026-12-12/02-security-remediation-matrix.md',
    ),
    'utf8',
  );
  if (!/## 6\. Threat model, corrected/.test(doc)) {
    throw new Error('the corrected threat-model section was removed');
  }
  if (/supabase_admin[^.]*\bactive\b[^.]*\bTRUNCATE\b[^.]*vulnerab/i.test(doc)) {
    throw new Error('the document again describes (c) as an active TRUNCATE vulnerability');
  }
  if (!/latent/i.test(doc)) throw new Error('the latent/active distinction was dropped');
});

await test('the historical Enquiries migrations remain free of anon grants', async () => {
  const sql = stripComments(
    ENQUIRIES_HISTORY_MIGRATIONS.map((file) =>
      readFileSync(path.join(repoRoot, file), 'utf8'),
    ).join('\n'),
  );
  if (/\bgrant\b[^;]*\banon\b/i.test(sql)) {
    throw new Error('an Enquiries history migration grants something to anon');
  }
});

// ---------------------------------------------------------------------------------------
// Negative controls: run the detectors against a database that HAS the violations.
// ---------------------------------------------------------------------------------------

const dirty = await shapedScaffold({ includeBaseSchema: false });
await dirty.exec(`
  create table public.probe_table (id int);
  alter table public.probe_table enable row level security;
  grant all on public.probe_table to anon;
  create table public.probe_rls_off (id int);
  grant all on public.probe_rls_off to anon;
  create policy probe_anon_read on public.probe_table for select to anon using (true);
`);
await test('NEGATIVE CONTROL: the RLS detector reports a table whose RLS is off', async () => {
  const rows = await detectTablesWithoutRls(dirty);
  const off = rows.filter((r) => r.relrowsecurity !== true).map((r) => r.relname);
  if (!off.includes('probe_rls_off')) {
    throw new Error('the RLS detector did not flag a table with RLS disabled and anon=arwdDxtm');
  }
});
await test('NEGATIVE CONTROL: the policy detector finds a policy that names anon', async () => {
  const rows = await detectAnonPolicies(dirty, null);
  if (!rows.some((r) => r.polname === 'probe_anon_read')) {
    throw new Error('the policy detector did not find a policy granted TO anon');
  }
});
await test('NEGATIVE CONTROL: the policy detector finds a policy granted to PUBLIC', async () => {
  await dirty.exec(
    `create policy probe_public_read on public.probe_table for select using (true);`,
  );
  const rows = await detectAnonPolicies(dirty, null);
  if (!rows.some((r) => r.polname === 'probe_public_read')) {
    throw new Error('the policy detector did not find a policy granted to PUBLIC (polroles={0})');
  }
});
await dirty.close?.();

await db.close?.();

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
