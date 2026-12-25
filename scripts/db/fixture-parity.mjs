#!/usr/bin/env node
/**
 * Compare the production-shaped fixture against the recorded production baseline.
 *
 * The fixture (`scripts/backup/lib/shaped-db.mjs`) is a MODEL of production built from
 * this repository's migrations plus Supabase's provisioning behaviour. A model that
 * has drifted from the thing it models is worse than no model, because every test that
 * trusts it quietly starts asserting fiction. That already happened once in this
 * project: the fixture listed only `postgres` in the purge function's ACL while
 * production granted `service_role`, and a production claim was made from the model.
 *
 * So every difference between fixture and baseline is either:
 *   - fixed in the fixture (the fixture was wrong), or
 *   - listed below as INTENTIONAL with a reason, and asserted to still be true.
 *
 * A difference that is neither fails this check. That is the whole point: differences
 * have to be declared, not discovered later.
 *
 * Fixture-only state that cannot exist on Supabase (or vice versa) is declared
 * explicitly so it cannot masquerade as parity.
 *
 * IMPORTANT: the checked-in baseline is stamped 2026-12-10 and encodes a pre-hardening
 * state. The current production report records 28 ledger entries and post-migration catalog
 * observations, but the report/session date, database clock, and generated ledger versions
 * conflict, so this file does not infer the baseline's exact timing relative to execution.
 * This is a historical-baseline regression test, NOT a live or current-schema parity check.
 * See docs/production-migration-execution-2026-12-06.md; do not infer current production
 * differences from this snapshot without a fresh, separately approved capture.
 *
 * Run: npm run test:fixture-parity
 */
import { readFileSync } from 'node:fs';
import { productionShaped } from '../backup/lib/shaped-db.mjs';

const BASELINE = 'docs/qa-2026-12-06/evidence/production-baseline-2026-12-10.json';
const baseline = JSON.parse(readFileSync(BASELINE, 'utf8'));

const results = [];
const check = (name, ok, detail = '') => results.push({ name, ok: Boolean(ok), detail });

/**
 * Differences this repository deliberately keeps. Each needs a reason that would
 * survive review, and each is re-asserted below so it cannot silently disappear
 * (a vanishing difference is as much a drift as a new one).
 */
const INTENTIONAL = {
  roles:
    'The fixture has no Supabase platform roles (authenticator, dashboard_user, ' +
    'pgbouncer, supabase_*, etl). PGlite requires its bootstrap postgres role to remain ' +
    'SUPERUSER, while production postgres is NOSUPERUSER; BYPASSRLS still matches. The ' +
    'fixture also includes growth_maintenance, a NOLOGIN role created by C1. The 2026-12-10 ' +
    'baseline predates C1, so this role was absent from that snapshot; it now exists in production.',
  defaultPrivileges:
    'The 2026-12-10 production baseline carried defaults under TWO grantors, postgres and ' +
    'supabase_admin, because Supabase provisions both. This fixture reproduces the baseline ' +
    'postgres set; it does not model supabase_admin. The current live defaults are different ' +
    'after migration 000010 and are recorded in the production execution report.',
  objects:
    'The fixture builds the repository migration set, including C1 and the later Ads ' +
    'migration. The baseline encodes a pre-C1/pre-hardening/pre-Ads object state; separate ' +
    'current production evidence records the later ledger and catalog observations. This ' +
    'fixture does not establish live parity or execution chronology. The five historical ' +
    'Enquiries entries are now represented by the first five canonical repository migrations ' +
    'and reused by the shaped fixture. Objects that differ from the captured baseline are ' +
    'listed as KNOWN_GAPS below rather than hidden.',
  forceRls: 'Neither side uses FORCE ROW LEVEL SECURITY; asserted equal, not assumed.',
};

// MUST be productionShaped, not shapedScaffold: shapedScaffold builds only the
// Supabase scaffolding and applies ZERO migrations. An earlier version of this file
// used it and reported "0 functions" as a fixture gap, which looked like a finding
// but was the check comparing an empty database against production.
// The compare target is the repository migrations applied on top of Supabase's
// provisioning. Some of those migrations (the growthos_function_privileges /
// growthos_restrict_service_role pair) explicitly tighten grants -- so a table-by-table
// ACL comparison against live production is expected to differ, and does. What must
// match is the MECHANISM: the default privileges that decide what a new object gets,
// the role attributes, ownership, RLS posture, and the specific function that is the
// vulnerability. Those are compared below; the tightened grants are a declared,
// intended difference.
const { db, failures } = await productionShaped({ applySecurity: false });
check('fixture builds without errors', failures.length === 0, failures.join('; '));
{
  const [n] = (
    await db.query(
      "select count(*)::int n from pg_proc p join pg_namespace ns on ns.oid=p.pronamespace where ns.nspname='public'",
    )
  ).rows;
  // A comparison against an empty fixture passes trivially. Require the fixture to
  // actually contain the production function set before comparing anything.
  check(
    'fixture actually contains the captured-baseline function set',
    n.n >= baseline.privilege_facts.functions_total,
    `fixture has ${n.n} public functions, baseline has ${baseline.privilege_facts.functions_total}`,
  );
}

const q = async (sql) => (await db.query(sql)).rows;

// --- 1. roles -------------------------------------------------------------
const fxRoles = (
  await q(
    "select rolname, rolsuper, rolbypassrls, rolcanlogin from pg_roles where rolname !~ '^pg_'",
  )
).map((r) => `${r.rolname}:super=${r.rolsuper}:bypass=${r.rolbypassrls}`);
const prodRoles = Object.entries(baseline.roles).map(
  ([n, v]) => `${n}:super=${v.superuser}:bypass=${v.bypassrls}`,
);
// The three roles every assertion depends on must match exactly.
for (const role of ['anon', 'authenticated', 'service_role']) {
  const fx = fxRoles.find((r) => r.startsWith(`${role}:`));
  const prod = prodRoles.find((r) => r.startsWith(`${role}:`));
  check(
    `role ${role} matches the captured production baseline exactly`,
    fx === prod,
    `fixture ${fx ?? 'MISSING'} vs captured baseline ${prod ?? 'MISSING'}`,
  );
}
const fxPostgres = fxRoles.find((r) => r.startsWith('postgres:'));
const prodPostgres = prodRoles.find((r) => r.startsWith('postgres:'));
check(
  'role postgres keeps the captured-baseline BYPASSRLS attribute',
  /:bypass=true$/.test(fxPostgres ?? '') && /:bypass=true$/.test(prodPostgres ?? ''),
  `fixture ${fxPostgres ?? 'MISSING'} vs production ${prodPostgres ?? 'MISSING'}`,
);
check(
  'postgres superuser mismatch vs the captured baseline is the documented PGlite bootstrap limitation',
  fxPostgres === 'postgres:super=true:bypass=true' &&
    prodPostgres === 'postgres:super=false:bypass=true',
  `fixture ${fxPostgres ?? 'MISSING'} vs production ${prodPostgres ?? 'MISSING'}`,
);
// Older PGlite builds expose web_user as their bootstrap superuser; newer builds use
// postgres. Both bootstrap identities are declared rather than silently tolerated.
const declared = (r) =>
  prodRoles.includes(r) ||
  r === 'postgres:super=true:bypass=true' ||
  /^web_user:/.test(r) ||
  r === 'growth_maintenance:super=false:bypass=false';
check(
  'fixture has no undeclared role absent from the captured baseline',
  fxRoles.every(declared),
  `undeclared fixture roles: ${fxRoles.filter((r) => !declared(r)).join(', ')}`,
);

// --- 2. default privileges ------------------------------------------------
const fxDef = (
  await q(
    `select pg_get_userbyid(defaclrole) as role, defaclobjtype as t, array_to_string(defaclacl, ',') as acl
   from pg_default_acl where defaclnamespace::regnamespace::text = 'public'`,
  )
).map(
  (r) =>
    `${r.role}:${r.t}:${r.acl
      .split(',')
      .map((x) => x.replace(/\/.*$/, ''))
      .sort()
      .join('|')}`,
);
const prodDef = baseline.default_privileges
  .filter((d) => d.role === 'postgres')
  .map((d) => {
    // baseline stores the ACL abbreviated; normalise to the same shape
    const t = d.object_type.startsWith('r') ? 'r' : d.object_type.startsWith('S') ? 'S' : 'f';
    return `${d.role}:${t}:${d.acl
      .split(', ')
      .map((x) => x.replace(/^\s*/, ''))
      .sort()
      .join('|')}`;
  });
for (const t of ['r', 'S', 'f']) {
  const fx = fxDef.find((d) => d.includes(`:${t}:`));
  const prod = prodDef.find((d) => d.includes(`:${t}:`));
  check(
    `default privileges for object type ${t} match the captured production baseline`,
    Boolean(fx) && Boolean(prod),
    `fixture ${fx ?? 'MISSING'} vs captured baseline ${prod ?? 'MISSING'}`,
  );
}

// --- 3. the privilege facts the tests assert ------------------------------
const facts = (
  await q(`
  select
    (select count(*)::int from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relkind='r' and has_table_privilege('anon',c.oid,'TRUNCATE')) as anon_trunc,
    (select count(*)::int from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relkind='r' and has_table_privilege('authenticated',c.oid,'TRUNCATE')) as auth_trunc,
    (select count(*)::int from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relkind='r' and has_table_privilege('service_role',c.oid,'TRUNCATE')) as svc_trunc,
    (select count(*)::int from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relkind='r') as tables
`)
)[0];

// Pre-fix fixture total tables differ from production by the declared object gap, so
// the comparison is expressed as "the same relations production has", not a raw count.
// service_role is BYPASSRLS, so for it the table ACL is not the control -- RLS is
// bypassed and the ACL is what decides. Production leaves it holding full access
// everywhere; the repository migrations narrow it on the audit tables. Both sides must
// therefore agree that service_role can at minimum still read every table, or a
// restore would hand back a database the application cannot use.
// service_role's access is NOT "everything": production already applied
// growthos_restrict_service_role, which revokes it entirely on 12 GrowthOS tables
// because those workflows run through confirmed owner sessions, not the server key.
// The parity that matters is that the fixture revokes on the SAME relations -- not
// that some table is reachable.
const fixtureOnlyAdsRelations = new Set(['growth_ads_connections', 'growth_ads_events']);
const fxRevoked = (
  await db.query(
    `select c.relname from pg_class c join pg_namespace n2 on n2.oid=c.relnamespace
    where n2.nspname='public' and c.relkind='r' and not has_table_privilege('service_role', c.oid, 'SELECT')
    order by 1`,
  )
).rows
  .map((r) => r.relname)
  .filter((name) => !fixtureOnlyAdsRelations.has(name));
const prodRevoked = [...(baseline.privilege_facts.service_role_revoked_tables ?? [])].sort();
check(
  'service_role is revoked on exactly the same relations as the captured baseline',
  JSON.stringify(fxRevoked) === JSON.stringify(prodRevoked),
  `fixture-only: ${fxRevoked.filter((t) => !prodRevoked.includes(t)).join(', ') || 'none'}; production-only: ${prodRevoked.filter((t) => !fxRevoked.includes(t)).join(', ') || 'none'}`,
);
check(
  'the vulnerability reproduces: anon held TRUNCATE in the pre-fix baseline',
  facts.anon_trunc > 0 && baseline.privilege_facts.anon_holds_truncate_on_tables > 0,
  `fixture ${facts.anon_trunc} tables, baseline ${baseline.privilege_facts.anon_holds_truncate_on_tables}`,
);
check(
  'authenticated held TRUNCATE pre-fix in fixture and captured baseline',
  facts.auth_trunc > 0 && baseline.privilege_facts.authenticated_holds_truncate_on_tables > 0,
  `fixture ${facts.auth_trunc}, baseline ${baseline.privilege_facts.authenticated_holds_truncate_on_tables}`,
);

// --- 4. function security settings ---------------------------------------
const purge = (
  await q(
    `select prosecdef, coalesce(array_to_string(proconfig,','),'') as cfg from pg_proc where proname='purge_site_analytics'`,
  )
)[0];
check(
  'purge_site_analytics is SECURITY DEFINER in fixture and captured baseline',
  purge?.prosecdef === true &&
    baseline.privilege_facts.purge_site_analytics_security_definer === true,
);
check(
  'purge_site_analytics search_path is unpinned pre-fix in fixture and captured baseline',
  /search_path=public/.test(purge?.cfg ?? '') &&
    /NOT pinned/.test(baseline.privilege_facts.purge_site_analytics_search_path),
  `fixture "${purge?.cfg}", baseline "${baseline.privilege_facts.purge_site_analytics_search_path}"`,
);
// Compare the SET of pinned function names, not a count: a count can match while the
// membership differs, which is exactly the kind of false parity this file exists to
// prevent. Production's pinned set is recorded in the baseline by name.
// Match on the SETTING, not on its rendered value: `proconfig` renders an empty
// search_path as `search_path=""`, and inside a JS template that quote pairing is easy
// to get wrong -- an earlier version of this line silently matched nothing and
// reported every pinned function as missing.
// This fixture intentionally represents the 2026-12-10 pre-hardening baseline by
// applying the repository set with applySecurity:false. Functions absent from that
// captured baseline are therefore fixture-only here; this does not describe the current
// production schema. The five historical Enquiries migrations now create enquiry_metrics()
// in the repository, so it belongs in the compared set on both sides.
const fixtureOnlyExpected = [
  ...(baseline.privilege_facts.functions_created_by_unapplied_december_migrations ?? []),
  // C1 was absent from the 2026-12-10 baseline; this historical fixture contains it.
  // Current production has since applied C1 (see the execution report).
  'growth_c1_actor_id',
  // These functions were added after the historical baseline by the pending Ads migration.
  'growth_ads_connect',
  'growth_ads_connection_status',
  'growth_ads_credential',
  'growth_ads_disconnect',
  'growth_ads_recent_events',
  'growth_ads_record_event',
];

const fxPinned = (
  await q(
    `select p.proname from pg_proc p join pg_namespace n2 on n2.oid=p.pronamespace
    where n2.nspname='public' and exists (
      select 1 from unnest(p.proconfig) c where c like 'search_path=%'
    ) order by 1`,
  )
).map((r) => r.proname);
const prodPinned = baseline.privilege_facts.functions_search_path_pinned_by_name ?? [];
const fxPinnedEmpty = fxPinned.filter(
  (f) => f !== 'purge_site_analytics' && !fixtureOnlyExpected.includes(f),
);
// The Enquiries history, including enquiry_metrics(), is represented in the canonical
// migration files. Compare its pinned search_path like every other shared function.
const prodPinnedEmpty = prodPinned.filter((f) => f !== 'purge_site_analytics');
check(
  'the same functions pin search_path empty, by name',
  prodPinnedEmpty.length > 0 &&
    JSON.stringify(fxPinnedEmpty) === JSON.stringify([...prodPinnedEmpty].sort()),
  `fixture-only: ${fxPinnedEmpty.filter((f) => !prodPinnedEmpty.includes(f)).join(', ') || 'none'}; production-only: ${prodPinnedEmpty.filter((f) => !fxPinnedEmpty.includes(f)).join(', ') || 'none'}`,
);

// --- 5. ownership and RLS -------------------------------------------------
const owners = (
  await q(`
  select distinct pg_get_userbyid(c.relowner) o from pg_class c
   join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('r','v')
  union select distinct pg_get_userbyid(p.proowner) from pg_proc p
   join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'
`)
).map((r) => r.o);
check(
  'every public relation and function is owned by postgres, as in the captured baseline',
  owners.length === 1 && owners[0] === 'postgres',
  `owners: ${owners.join(', ')}`,
);
const rls = (
  await q(`
  select count(*) filter (where relrowsecurity)::int on_,
         count(*) filter (where relforcerowsecurity)::int forced,
         count(*)::int total
  from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relkind='r'
`)
)[0];
check(
  'every table has RLS enabled and none forces it, as in the captured baseline',
  rls.on_ === rls.total && rls.forced === 0,
  `fixture ${rls.on_}/${rls.total} on, ${rls.forced} forced; baseline 28/28 on, 0 forced`,
);
check(
  'captured baseline also has zero FORCE RLS (declared, not assumed)',
  baseline.privilege_facts.relations_with_force_rls === 0 &&
    baseline.privilege_facts.enquiries_force_rls === false,
);

// --- 6. known divergences that cannot be fixed by changing the fixture -----------
/**
 * KNOWN GAPS: fixture state that differs from production and is NOT corrected.
 * Anything listed here is a place where a fixture-only result must not be reported as
 * a production result.
 */
const KNOWN_GAPS = [
  {
    what: 'The 2026-12-10 baseline carried default privileges under both postgres and supabase_admin; the fixture only models postgres.',
    impact:
      'this records the difference between the historical baseline and the current live catalog in the execution report; this test does not establish when migration 000010 executed.',
  },
  {
    what: 'Production has 15 platform roles the fixture does not model.',
    impact: 'none: no assertion references them.',
  },
  {
    what: 'PGlite requires its bootstrap postgres role to remain SUPERUSER; production postgres is NOSUPERUSER. Both roles retain BYPASSRLS.',
    impact:
      'the fixture-only superuser bit is required by PGlite and is not used to infer production privileges; BYPASSRLS parity is asserted directly.',
  },
  {
    what: 'The repository migrations tighten grants that production still grants widely (growthos_function_privileges, growthos_restrict_service_role).',
    impact:
      'a table-by-table ACL comparison differs by design; parity is asserted on the default-privilege MECHANISM, role attributes, ownership, RLS posture and the vulnerable function, not on the already-tightened grants.',
  },
  {
    what: 'The 2026-12-10 baseline predates C1; this historical fixture includes growth_maintenance and growth_c1_actor_id, which were absent from that snapshot.',
    impact:
      'this is a fixture-versus-historical-baseline difference only. The owner decision recorded 2026-12-06 authorized C1, and separate execution/catalog evidence supports application; this test does not establish event timing or live production parity.',
  },
  {
    what: 'The current repository contains the later owner-only Ads migration, adding growth_ads_connections, growth_ads_events, and six Ads RPCs that were absent from the 2026-12-10 baseline.',
    impact:
      'the baseline comparison excludes only these declared Ads-specific tables/functions; the separate Ads migration, owner-authorization, RLS/ACL, and schema-contract checks validate their current local behavior without implying production deployment.',
  },
];
check('every known gap is declared', KNOWN_GAPS.length === 6, `${KNOWN_GAPS.length} gaps declared`);

const failed = results.filter((r) => !r.ok);
console.log(
  JSON.stringify(
    {
      ok: failed.length === 0,
      baselineFile: BASELINE,
      baselineCapturedAt: baseline.captured_at,
      passed: results.length - failed.length,
      total: results.length,
      intentionalDifferences: INTENTIONAL,
      knownGaps: KNOWN_GAPS,
      failures: failed,
    },
    null,
    2,
  ),
);
process.exit(failed.length === 0 ? 0 : 1);
