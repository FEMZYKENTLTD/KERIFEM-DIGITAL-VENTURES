/**
 * Verify the production security remediation actually does what the release package says.
 *
 * `deliverables/21-production-security-release-package-2026-12-10.md` claims a specific
 * before/after for the two hardening migrations. Those claims were prose. This turns them
 * into assertions against a database shaped like production, so a later edit to either
 * migration cannot silently weaken the remediation while the document still reads as
 * though it happened.
 *
 * What this can and cannot prove:
 *   - CAN: the migrations change the grant state exactly as documented, on a database
 *     built from the repository's own migrations.
 *   - CANNOT: that production currently looks like this "before", or that applying them
 *     to production is safe. Production state is recorded separately in
 *     docs/qa-2026-12-06/evidence/ and has never been modified from this environment.
 *
 * Run: npm run test:security-remediation
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const MIGRATIONS = path.join(repoRoot, 'supabase/migrations');

/** Apply every migration up to and including `upto` (or all when omitted). */
async function buildTo(upto) {
  const { shapedScaffold } = await import('../backup/lib/shaped-db.mjs');
  const db = await shapedScaffold({ includeBaseSchema: false });
  const files = readdirSync(MIGRATIONS)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  for (const file of files) {
    if (upto && file > upto) break;
    await db.exec(readFileSync(path.join(MIGRATIONS, file), 'utf8'));
  }
  return db;
}

const rows = async (db, sql) => (await db.query(sql)).rows;

const results = [];
const test = async (name, fn) => {
  try {
    await fn();
    results.push({ name, ok: true });
  } catch (err) {
    results.push({ name, ok: false, detail: err.message.split('\n')[0] });
  }
};

// State after the last pre-hardening migration: the "before" the package documents.
const BEFORE = '20261220130215_20261201000005_backup_runs.sql';

await test('before: client roles can execute the purge function', async () => {
  const db = await buildTo(BEFORE);
  const [r] = await rows(
    db,
    `select has_function_privilege('anon','public.purge_site_analytics(interval)','execute') as anon,
            has_function_privilege('authenticated','public.purge_site_analytics(interval)','execute') as auth`,
  );
  await db.close();
  assert.equal(r.anon, true, 'anon should hold EXECUTE before migration 08');
  assert.equal(r.auth, true, 'authenticated should hold EXECUTE before migration 08');
});

await test('before: purge_site_analytics pins a redirectable search_path', async () => {
  const db = await buildTo(BEFORE);
  const [r] = await rows(
    db,
    `select prosecdef, coalesce(array_to_string(proconfig, ','), '(none)') as cfg
       from pg_proc where proname = 'purge_site_analytics'`,
  );
  await db.close();
  assert.equal(r.prosecdef, true, 'function must be SECURITY DEFINER');
  assert.match(r.cfg, /search_path=public/, 'the pre-fix setting is schema-aware');
});

await test('before: anon holds table grants', async () => {
  const db = await buildTo(BEFORE);
  const [r] = await rows(
    db,
    `select count(*)::int n from information_schema.role_table_grants
      where table_schema='public' and grantee='anon'`,
  );
  await db.close();
  assert.ok(r.n > 0, `expected anon to hold grants before the fix, found ${r.n}`);
});

// State after the full migration set: the "after" the package documents.
await test('after: anon and authenticated cannot execute the purge function', async () => {
  const db = await buildTo();
  const [r] = await rows(
    db,
    `select has_function_privilege('anon','public.purge_site_analytics(interval)','execute') as anon,
            has_function_privilege('authenticated','public.purge_site_analytics(interval)','execute') as auth`,
  );
  await db.close();
  assert.equal(r.anon, false, 'anon must not reach the destructive function');
  assert.equal(r.auth, false, 'authenticated must not reach the destructive function');
});

await test('after: service_role RETAINS execute, so the retention job still runs', async () => {
  // The subtle failure mode: a migration that revokes too broadly breaks pruning silently,
  // because the job is the only caller and its absence produces no error until data grows.
  const db = await buildTo();
  const [r] = await rows(
    db,
    `select has_function_privilege('service_role','public.purge_site_analytics(interval)','execute') as svc`,
  );
  await db.close();
  assert.equal(r.svc, true, 'service_role must keep EXECUTE or the retention job breaks');
});

await test('after: search_path is pinned empty and SECURITY DEFINER preserved', async () => {
  const db = await buildTo();
  const [r] = await rows(
    db,
    `select prosecdef, coalesce(array_to_string(proconfig, ','), '(none)') as cfg
       from pg_proc where proname = 'purge_site_analytics'`,
  );
  await db.close();
  assert.equal(r.prosecdef, true, 'SECURITY DEFINER must survive the fix');
  assert.match(r.cfg, /search_path=""/, 'search_path must be empty, not schema-aware');
});

await test('after: anon holds no table grants at all', async () => {
  const db = await buildTo();
  const [r] = await rows(
    db,
    `select count(*)::int n from information_schema.role_table_grants
      where table_schema='public' and grantee='anon'`,
  );
  await db.close();
  assert.equal(r.n, 0, `anon must hold zero table grants, found ${r.n}`);
});

await test('after: no relation is destructively reachable by anon', async () => {
  const db = await buildTo();
  const [r] = await rows(
    db,
    `select count(*)::int n from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relkind='r'
        and (has_table_privilege('anon', c.oid, 'TRUNCATE') or has_table_privilege('anon', c.oid, 'DELETE'))`,
  );
  await db.close();
  assert.equal(r.n, 0, `${r.n} relation(s) still allow anon TRUNCATE/DELETE`);
});

await test('after: authenticated keeps legitimate table access', async () => {
  // A fix that locked out real users would pass every test above and still be wrong.
  const db = await buildTo();
  const [r] = await rows(
    db,
    `select count(*)::int n from information_schema.role_table_grants
      where table_schema='public' and grantee='authenticated'`,
  );
  await db.close();
  assert.ok(r.n > 0, 'authenticated must retain working access after the hardening');
});

await test('after: default privileges no longer grant new tables to anon', async () => {
  // The root cause. Revoking on existing objects does not stop the next table from
  // arriving world-destructible; only the default-privilege change does.
  const db = await buildTo();
  await db.exec('create table public.__default_priv_probe (id int);');
  const [r] = await rows(
    db,
    `select has_table_privilege('anon','public.__default_priv_probe','TRUNCATE') as t,
            has_table_privilege('anon','public.__default_priv_probe','SELECT') as s`,
  );
  await db.exec('drop table public.__default_priv_probe;');
  await db.close();
  assert.equal(
    r.t,
    false,
    'a newly created table must not arrive with anon TRUNCATE -- the default privileges ' +
      'migration is what prevents the next incident',
  );
});

// ---------------------------------------------------------------------------------------
// Added 2026-12-12 after re-reading migration 08's body rather than its header.
//
// 08 does not only change settings: it REPLACES the function and introduces a new
// precondition (older_than >= 30 days) plus an auth.uid() refusal. A behaviour change that
// arrives inside a "hardening" migration is exactly the kind of thing that breaks an
// operator script months later, so it is asserted from both directions.
// ---------------------------------------------------------------------------------------

await test('after: a retention window under 30 days is refused, not silently honoured', async () => {
  // Migration 08 added this floor. Before it, purge_site_analytics('1 day') would delete a
  // year of analytics on request. The guard must raise rather than prune.
  const db = await buildTo();
  let raised = null;
  try {
    await db.exec(`select public.purge_site_analytics(interval '1 day');`);
  } catch (err) {
    raised = err.message;
  }
  await db.close();
  assert.ok(raised, 'a sub-30-day retention window must raise, not prune');
  assert.match(
    raised,
    /retention window must be at least 30 days/,
    `expected the retention floor guard, got: ${raised}`,
  );
});

await test('after: the documented 13-month call still succeeds', async () => {
  // The counterpart to the floor test: the guard must not have broken the call that
  // docs/analytics.md actually documents.
  const db = await buildTo();
  let error = null;
  try {
    await db.exec(`select public.purge_site_analytics(interval '13 months');`);
  } catch (err) {
    error = err.message;
  }
  await db.close();
  assert.equal(error, null, `the documented '13 months' invocation must still work, got: ${error}`);
});

await test('after: customer enquiries remain unreachable by BOTH client roles', async () => {
  // The finding is about availability/integrity on GrowthOS tables, NOT confidentiality of
  // enquiries. Asserting the negative keeps the severity claim honest in both directions:
  // anon cannot truncate, but no client role could read customer data before or after.
  const db = await buildTo();
  const [r] = await rows(
    db,
    `select has_table_privilege('anon','public.enquiries','SELECT') as anon,
            has_table_privilege('authenticated','public.enquiries','SELECT') as auth,
            has_table_privilege('anon','public.enquiries','TRUNCATE') as anon_trunc`,
  );
  await db.close();
  assert.equal(r.anon, false, 'anon must not read enquiries');
  assert.equal(r.auth, false, 'authenticated must not read enquiries directly');
  assert.equal(r.anon_trunc, false, 'anon must not truncate enquiries');
});

await test('migration 09 is safe to apply twice', async () => {
  // Forward-only does not mean un-runnable. If a partial release replays it, it must not
  // fail and must not leave anything open.
  const db = await buildTo('20261220130325_20261201000009_anon_privilege_hardening.sql');
  await db.exec(
    readFileSync(
      path.join(MIGRATIONS, '20261220130325_20261201000009_anon_privilege_hardening.sql'),
      'utf8',
    ),
  );
  const [r] = await rows(
    db,
    `select count(*)::int n from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relkind in ('r','v')
        and (has_table_privilege('anon', c.oid, 'TRUNCATE') or has_table_privilege('anon', c.oid, 'DELETE'))`,
  );
  await db.close();
  assert.equal(r.n, 0, `${r.n} relation(s) still open after replaying migration 09`);
});

await test('migration 10 guards every ALTER on the role existing (structural)', async () => {
  // Labelled structural because it inspects the SQL rather than running it on a cluster
  // without Supabase role names (the harness cannot build one). An unguarded ALTER would
  // abort the whole migration on any environment lacking anon/authenticated/service_role.
  const sql = readFileSync(
    path.join(MIGRATIONS, '20261220130352_20261201000010_default_privilege_hardening.sql'),
    'utf8',
  );
  const open = sql.indexOf('do $$');
  const body = sql.slice(open, sql.indexOf('\n$$;', open));
  const matches = [...body.matchAll(/execute\s+'alter default privileges/gi)];
  assert.ok(matches.length >= 5, `expected several guarded ALTERs, found ${matches.length}`);
  for (const m of matches) {
    const before = body.slice(0, m.index).trimEnd();
    assert.match(
      before,
      /\bif\s+has_[a-z_]+(?:\s+and\s+has_[a-z_]+)*\s+then$/i,
      `ALTER is not directly guarded by a role-existence check: ${before.split('\n').pop()}`,
    );
  }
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
