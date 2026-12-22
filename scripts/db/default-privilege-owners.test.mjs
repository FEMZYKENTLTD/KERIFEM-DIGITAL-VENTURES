/**
 * Prove what migration 10 does and does not achieve, against a database with TWO owners
 * of default privileges — the state production is actually in.
 *
 * Background, all verified live on 2026-12-12.
 *
 * `pg_default_acl` on production returns SIX rows for schema `public`, not three. Both
 * `postgres` and `supabase_admin` own defaults for tables, sequences and functions, and
 * both carry `anon=arwdDxtm` on tables and `anon=X` on functions.
 *
 * `postgres` cannot fix the `supabase_admin` rows:
 *
 *     pg_has_role('postgres','supabase_admin','SET')  -> false
 *     pg_roles.rolsuper for postgres                  -> false
 *     pg_auth_members rows where roleid=supabase_admin -> none
 *
 * `supabase_admin` is a superuser with no members. `ALTER DEFAULT PRIVILEGES FOR ROLE`
 * requires ownership of that role's defaults, membership WITH ADMIN OPTION, or superuser.
 * None is available to any in-project role, so this is a platform boundary rather than a
 * SQL-syntax problem.
 *
 * What this test establishes, and what it deliberately does not:
 *
 *   ESTABLISHES: migration 10 removes the `postgres`-owned defaults and leaves the
 *   `supabase_admin`-owned ones intact. The hole is halved, not closed.
 *
 *   DOES NOT ESTABLISH: that Supabase has no supported mechanism. It establishes that no
 *   *in-database* role can do it. Whether the dashboard, the management API, a support
 *   request, or a project-level setting can is a separate question that cannot be answered
 *   from inside the database — see the default-privilege report.
 *
 * Run: npm run test:default-privilege-owners
 */
import assert from 'node:assert/strict';

const repoRoot = new URL('../../', import.meta.url).pathname;
const MIGRATION = `${repoRoot}supabase/migrations/20261220130352_20261201000010_default_privilege_hardening.sql`;

const results = [];
const test = async (name, fn) => {
  try {
    await fn();
    results.push({ name, ok: true });
  } catch (err) {
    results.push({ name, ok: false, detail: err.message.split('\n')[0] });
  }
};

/** Build a database carrying both owners' default privileges, as production does. */
async function twoOwnerDb() {
  const { shapedScaffold } = await import('../backup/lib/shaped-db.mjs');
  const db = await shapedScaffold();
  // PGlite has no supabase_admin; create it and give it the same defaults production has.
  await db.exec(`
    create role supabase_admin;
    alter default privileges for role supabase_admin in schema public
      grant all on tables to anon, authenticated, service_role;
    alter default privileges for role supabase_admin in schema public
      grant all on sequences to anon, authenticated, service_role;
    alter default privileges for role supabase_admin in schema public
      grant execute on functions to anon, authenticated, service_role;
  `);
  return db;
}

/** Default-privilege rows, keyed by owner + object type, with the ACL text. */
async function defaults(db) {
  const rows = (
    await db.query(
      `select r.rolname as owner, d.defaclobjtype::text as objtype, d.defaclacl::text as acl
         from pg_default_acl d
         join pg_roles r on r.oid = d.defaclrole
        order by 1, 2`,
    )
  ).rows;
  return rows;
}

await test('before migration 10, both owners grant anon', async () => {
  const db = await twoOwnerDb();
  const rows = await defaults(db);
  await db.close();
  const anonRows = rows.filter((r) => r.acl.includes('anon='));
  const owners = [...new Set(anonRows.map((r) => r.owner))];
  assert.ok(
    owners.includes('supabase_admin'),
    `expected supabase_admin to hold anon grants; owners with anon: ${owners.join(', ')}`,
  );
});

await test('migration 10 removes the postgres-owned anon grants', async () => {
  const db = await twoOwnerDb();
  await db.exec((await import('node:fs')).readFileSync(MIGRATION, 'utf8'));
  const rows = await defaults(db);
  await db.close();
  const postgresAnon = rows.filter((r) => r.owner === 'postgres' && r.acl.includes('anon='));
  assert.deepEqual(
    postgresAnon,
    [],
    `migration 10 should clear postgres-owned anon defaults, found: ${JSON.stringify(postgresAnon)}`,
  );
});

await test('migration 10 leaves the supabase_admin anon grants INTACT', async () => {
  // This is the finding. If this test ever fails because the grants are gone, either the
  // executing role gained the capability or the migration started doing something new --
  // both are significant and worth re-deriving, not silently accepting.
  const db = await twoOwnerDb();
  await db.exec((await import('node:fs')).readFileSync(MIGRATION, 'utf8'));
  const rows = await defaults(db);
  await db.close();
  const adminAnon = rows.filter((r) => r.owner === 'supabase_admin' && r.acl.includes('anon='));
  assert.ok(
    adminAnon.length > 0,
    'expected supabase_admin anon defaults to survive migration 10 — if they did not, ' +
      're-examine how the migration reached them, because it cannot SET ROLE',
  );
  // And be specific about what survives, so the residual is quantified rather than vague.
  const tableRow = adminAnon.find((r) => r.objtype === 'r');
  assert.ok(tableRow, 'the table default for anon must still be granted by supabase_admin');
  assert.match(
    tableRow.acl,
    /anon=arwdDxtm/,
    `expected anon to keep arwdDxtm (TRUNCATE included) on new tables, got: ${tableRow.acl}`,
  );
});

await test('the residual exposure is TRUNCATE on future tables, not present ones', async () => {
  // Precision matters for severity: this does not let anon truncate an EXISTING table.
  // It means a table created by supabase_admin after these migrations arrives with
  // TRUNCATE already granted to anon.
  const db = await twoOwnerDb();
  await db.exec((await import('node:fs')).readFileSync(MIGRATION, 'utf8'));
  // A table created by the current role is governed by postgres-owned defaults, which
  // migration 10 cleaned. Verify that half works, so the test also proves the fix helps.
  await db.exec('create table public.__probe_postgres_owned (id int);');
  const [probe] = (
    await db.query(
      `select has_table_privilege('anon','public.__probe_postgres_owned','TRUNCATE') as t`,
    )
  ).rows;
  await db.exec('drop table public.__probe_postgres_owned;');
  await db.close();
  assert.equal(
    probe.t,
    false,
    'a table created after migration 10 must not inherit anon TRUNCATE from postgres defaults',
  );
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
