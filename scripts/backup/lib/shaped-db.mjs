#!/usr/bin/env node
/**
 * Build a disposable, production-shaped database from the repository's own
 * migrations, then use it as the restore target for the security-migration
 * preflight.
 *
 * WHAT "PRODUCTION-SHAPED" MEANS HERE, PRECISELY
 * ----------------------------------------------
 * It is not a copy of production. It is the repository's migration set applied to
 * a database that also carries the things production has and the repository does
 * not:
 *   - the five historical Enquiries migrations, now represented directly in the
 *     repository migration chain and reused by the fixture;
 *   - Supabase's per-role default privileges (`alter default privileges in schema
 *     public grant all on tables to anon, authenticated, service_role`), which is
 *     the mechanism that put `TRUNCATE` in `anon`'s hands;
 *   - the cluster roles anon / authenticated / service_role;
 *   - `auth.uid()` / `auth.role()` and a minimal `auth.users`.
 *
 * It is used for two things: to prove the security migrations are safe to apply,
 * and to prove they leave the right state. It is NOT evidence about production
 * data or about objects that exist only in production beyond the ones listed.
 *
 * Emits the connection-less PGlite instance to the caller; when run directly it
 * prints a summary and exits.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { ENQUIRIES_HISTORY_MIGRATIONS, enquiriesFullSql } from '../../db/base-schema.mjs';
import path from 'node:path';
import { createRequire } from 'node:module';

const ident = (name) => `"${String(name).replace(/"/g, '""')}"`;

const require = createRequire(import.meta.url);

const MIGRATIONS = 'supabase/migrations';

/**
 * The production base schema, constructed from the canonical first five migration files.
 * A full migration-chain replay uses `includeBaseSchema: false` and applies them normally;
 * this fixture pre-applies them only when it needs a production-shaped starting state.
 */
const BASE_SCHEMA = `
  ${enquiriesFullSql()}
`;
const ENQUIRIES_HISTORY_FILES = new Set(
  ENQUIRIES_HISTORY_MIGRATIONS.map((file) => path.basename(file)),
);

/**
 * The cluster floor a restore target must already have: the Supabase schemas, the three
 * client roles, and an `auth.users` table referenced by foreign keys and RLS helpers.
 *
 * Exported because it is not a test fixture detail — it is a DR PRECONDITION. `restore.mjs`
 * runs `pg_restore --schema=public --no-owner` and assumes the target is a real Supabase
 * project that already owns these schemas and roles. A restore into a bare Postgres cluster
 * does not fail loudly: the replayer records each unappliable statement and continues, so you
 * get a half-empty database with a long list of skips. See 09-backup-dr-evidence.md.
 */
export const CLUSTER_FLOOR = `
  create schema if not exists auth;
  create schema if not exists storage;
  create schema if not exists supabase_migrations;
  -- The fixture requires a postgres role with BYPASSRLS to match Supabase ownership
  -- and access. shapedScaffold() replaces this statement with ALTER ROLE when the
  -- PGlite bootstrap already provides postgres, or CREATE ROLE on older PGlite builds.
  create role postgres bypassrls;
  create role anon;
  create role authenticated;
  -- service_role carries BYPASSRLS on Supabase. Without it, every service-role
  -- probe below fails on row-level security and the shaped database misreports the
  -- server's real access.
  create role service_role bypassrls;

  create table auth.users (
    id uuid primary key,
    email text,
    raw_user_meta_data jsonb default '{}'::jsonb,
    created_at timestamptz default now(),
    email_confirmed_at timestamptz,
    last_sign_in_at timestamptz,
    banned_until timestamptz
  );
  create or replace function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create or replace function auth.role() returns text language sql stable as $$
    select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), 'anon') $$;

  create table storage.buckets (
    id text primary key, name text, public boolean default false,
    file_size_limit bigint, allowed_mime_types text[], owner uuid,
    created_at timestamptz default now(), updated_at timestamptz default now()
  );
  create table storage.objects (
    id uuid primary key default gen_random_uuid(), bucket_id text, name text,
    owner uuid, created_at timestamptz default now(), updated_at timestamptz,
    metadata jsonb, path_tokens text[]
  );

  -- Supabase grants the storage API roles full access to storage.objects and gates
  -- it with RLS policies. Without these the shaped database reports service_role as
  -- unable to touch storage, which is not true of the hosted project.
  -- Supabase enables RLS on storage.objects with policies that deny the browser
  -- roles outright; only the storage API (service key) writes. Reproduced so a probe
  -- measures production's behaviour rather than an unscoped grant.
  alter table storage.objects enable row level security;
  grant usage on schema storage to anon, authenticated, service_role;
  grant all on storage.objects to anon, authenticated, service_role;
  grant all on storage.buckets to anon, authenticated, service_role;

  create table supabase_migrations.schema_migrations (
    version text primary key, name text, statements text[]
  );

  ${BASE_SCHEMA}

  -- Match production: every public object is owned by postgres, not by the
  -- bootstrap role. Applied after the tables above are created.
  alter table auth.users owner to postgres;
  alter table storage.buckets owner to postgres;
  alter table storage.objects owner to postgres;
  alter schema public owner to postgres;
  -- The postgres role must be able to read auth.users: growth_is_owner() is
  -- SECURITY DEFINER owned by postgres and selects from it. Without this the
  -- ownership transfer above turns the owner check into "permission denied for
  -- schema auth" at call time rather than at definition time.
  grant usage on schema auth to postgres;
  grant select on auth.users to postgres;

  grant usage on schema public to anon, authenticated, service_role;
  -- Supabase applies default privileges to TABLES. The function grants that
  -- production actually carries (anon and authenticated holding EXECUTE on
  -- purge_site_analytics despite an earlier revoke from public) came from the hosted
  -- project's own setup, so they are reproduced explicitly here. Without this the
  -- shaped database cannot exhibit the vulnerability being fixed, and a preflight
  -- that cannot show the problem cannot show the fix.
  alter default privileges in schema public
    grant all on tables to anon, authenticated, service_role;
  -- Production also grants postgres (the owner) full table privileges on every
  -- public relation. The owner would have them implicitly as owner, but the explicit
  -- grant matters for anything that runs as a definer *owned by postgres*: the ACL is
  -- checked against the definer, so a SECURITY DEFINER function reaches these tables
  -- through this grant rather than through ownership. Omitting it made the fixture
  -- report "permission denied for table site_analytics_events" from inside
  -- purge_site_analytics, which production does not do.
  alter default privileges in schema public
    grant all on tables to postgres;
  -- Sequences and functions are granted by the same default-privilege mechanism in
  -- production (type 'S' and 'f'). Omitting them made the fixture understate what a
  -- new migration creates, and made the search_path-pinned function count wrong.
  alter default privileges in schema public
    grant usage, select, update on sequences to postgres, anon, authenticated, service_role;
  alter default privileges in schema public
    grant execute on functions to postgres, anon, authenticated, service_role;
`;

const LISTED = ENQUIRIES_HISTORY_MIGRATIONS.map((file) => {
  const stem = path.basename(file, '.sql');
  const separator = stem.indexOf('_');
  return `${stem.slice(0, separator)} ${stem.slice(separator + 1)}`;
});

/** The two security migrations under preflight, applied only when asked. */
const SECURITY_MIGRATIONS = [
  '20261220130311_20261201000008_site_analytics_purge_hardening.sql',
  '20261220130325_20261201000009_anon_privilege_hardening.sql',
];

/**
 * @param {{applySecurity?: boolean}} options
 *   applySecurity=false gives the PRE-FIX state: every migration except the two
 *   security ones. That is the state on 2026-12-06, and it is the only honest
 *   "before" for a preflight — building it from the full repository set and then
 *   measuring "before" would measure the fix as if it had always been there.
 */
/**
 * A disposable database with only the Supabase-shaped scaffolding, no migrations.
 *
 * @param {{includeBaseSchema?: boolean}} options
 *   includeBaseSchema=false omits public.enquiries, which is what a restore TARGET
 *   needs: the table must come from the dump, never from the scaffold, or the
 *   restore is tested against a database that already had part of the answer.
 */
export async function shapedScaffold({ includeBaseSchema = true } = {}) {
  const { PGlite } = require('@electric-sql/pglite');
  const db = new PGlite();
  // CLUSTER_FLOOR is the Supabase-shaped scaffolding; BASE_SCHEMA is appended by the default.
  const BOOTSTRAP = includeBaseSchema ? CLUSTER_FLOOR : CLUSTER_FLOOR.replace(BASE_SCHEMA, '');
  const { rows: postgresRoles } = await db.query(
    "select rolname from pg_roles where rolname = 'postgres'",
  );
  const postgresRoleSetup = postgresRoles.length
    ? 'alter role postgres bypassrls;'
    : 'create role postgres bypassrls;';
  await db.exec(BOOTSTRAP.replace('create role postgres bypassrls;', postgresRoleSetup));
  return db;
}

export async function productionShaped({ applySecurity = false } = {}) {
  const db = await shapedScaffold();
  const { PGlite } = require('@electric-sql/pglite');
  void PGlite;
  // The five Enquiries migrations were pre-applied as the shared base schema above;
  // record their canonical ledger rows here rather than executing them a second time.
  for (const entry of LISTED) {
    const [version, ...rest] = entry.split(' ');
    await db.query(
      'insert into supabase_migrations.schema_migrations (version, name) values ($1, $2)',
      [version, rest.join(' ')],
    );
  }
  const files = readdirSync(MIGRATIONS)
    .filter((f) => f.endsWith('.sql'))
    .filter((f) => !ENQUIRIES_HISTORY_FILES.has(f))
    .filter((f) => applySecurity || !SECURITY_MIGRATIONS.includes(f))
    .sort();
  const failures = [];
  for (const file of files) {
    try {
      await db.exec(readFileSync(path.join(MIGRATIONS, file), 'utf8'));
      const [version, ...rest] = file.replace(/\.sql$/, '').split('_');
      await db.query(
        'insert into supabase_migrations.schema_migrations (version, name) values ($1, $2)',
        [version, rest.join('_')],
      );
    } catch (err) {
      failures.push(`${file}: ${err.message.split('\n')[0]}`);
    }
  }
  const ownershipErrors = [];
  // Transfer everything the migrations created to postgres, matching production.
  // web_user also owns objects outside public (and can appear inside the schema the
  // migrations build), so its ACLs are cleared everywhere it lingers rather than only
  // where this fixture happens to look. Left in place they are a grantee that exists
  // on no Supabase project, which makes every privilege comparison unreliable.
  // `reassign owned by web_user to postgres` aborts entirely when web_user owns any
  // object the database system requires (it owns some bootstrap relations), leaving
  // every public object still owned by web_user. The public relations are therefore
  // transferred explicitly, which is what this fixture actually depends on; the blanket
  // reassign then runs as a best-effort sweep for anything outside public.
  for (const r of (
    await db.query(
      "select c.relname, c.relkind from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and pg_get_userbyid(c.relowner)='web_user' and c.relkind in ('r','v','S')",
    )
  ).rows) {
    const keyword = r.relkind === 'S' ? 'sequence' : 'table';
    try {
      await db.exec(`alter ${keyword} public.${ident(r.relname)} owner to postgres;`);
    } catch (err) {
      ownershipErrors.push(`public.${r.relname}: ${err.message.split('\n')[0]}`);
    }
  }
  try {
    await db.exec('reassign owned by web_user to postgres;');
  } catch {
    /* best-effort sweep; the explicit transfer above is what the fixture relies on */
  }
  const strayWebUser = (
    await db.query(`select count(*)::int n from pg_class where relacl::text like '%web_user%'`)
  ).rows[0].n;
  if (strayWebUser > 0) {
    for (const r of (
      await db.query(
        "select n.nspname, c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace where c.relacl::text like '%web_user%'",
      )
    ).rows) {
      try {
        await db.exec(`revoke all on ${ident(r.nspname)}.${ident(r.relname)} from web_user;`);
      } catch {
        /* sequences/view forms differ; the count check below still reports */
      }
    }
  }

  for (const [kind, q] of [
    [
      'relations',
      "select c.oid::regclass::text as n from pg_class c join pg_namespace ns on ns.oid=c.relnamespace where ns.nspname='public' and c.relkind in ('r','v','S')",
    ],
    [
      'functions',
      "select p.oid::regprocedure::text as n from pg_proc p join pg_namespace ns on ns.oid=p.pronamespace where ns.nspname='public'",
    ],
  ]) {
    const objs = (await db.query(q)).rows;
    for (const o of objs) {
      const stmt =
        kind === 'relations'
          ? `alter table ${o.n} owner to postgres`
          : `alter function ${o.n} owner to postgres`;
      try {
        await db.exec(`${stmt};`);
      } catch (err) {
        // Recorded rather than discarded. The post-condition below is the authority on
        // whether ownership is correct, but naming the object that resisted makes the
        // failure diagnosable instead of a bare "wrong owner" summary.
        ownershipErrors.push(`${o.n}: ${err.message.split('\n')[0]}`);
      }
    }
  }

  if (!applySecurity) {
    // Match the hosted project's function ACL for the one function that differs.
    // Guarded: if the function is absent the shaped build is already wrong and the
    // failures list will say so.
    try {
      await db.exec(
        'grant execute on function public.purge_site_analytics(interval) to anon, authenticated;',
      );
    } catch {
      // reported through the ordinary assertion path
    }
  }
  // --- post-conditions --------------------------------------------------------
  // The per-object owners above are best-effort: some statements are skipped because a
  // view or sequence form differs. Skipping is only safe if something afterwards checks
  // the result, so ownership is verified rather than assumed. Without this, a total
  // failure of the ownership transfer (every object still owned by web_user) reported
  // zero failures, and every downstream privilege comparison silently measured the
  // wrong role.
  const notOwnedByPostgres = (
    await db.query(`
      select count(*)::int n from (
        select pg_get_userbyid(c.relowner) o from pg_class c
          join pg_namespace ns on ns.oid = c.relnamespace
         where ns.nspname = 'public' and c.relkind in ('r','v','S')
        union all
        select pg_get_userbyid(p.proowner) o from pg_proc p
          join pg_namespace ns on ns.oid = p.pronamespace
         where ns.nspname = 'public'
      ) x
      where x.o <> 'postgres'
    `)
  ).rows[0].n;
  if (notOwnedByPostgres > 0) {
    failures.push(
      `${notOwnedByPostgres} public object(s) are not owned by postgres` +
        (ownershipErrors.length ? ` (${ownershipErrors.slice(0, 3).join('; ')})` : ''),
    );
  }

  // The stray web_user ACL sweep above is also best-effort. Verify it worked, because a
  // surviving web_user grant makes a role that should be inert look privileged.
  const remainingStray = (
    await db.query(
      `select count(*)::int n from pg_class c join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='public' and c.relacl::text like '%web_user%'`,
    )
  ).rows[0].n;
  if (remainingStray > 0) {
    failures.push(`${remainingStray} relation(s) still carry a web_user ACL after the sweep`);
  }

  return { db, failures };
}

if (process.argv[1]?.endsWith('shaped-db.mjs')) {
  const { db, failures } = await productionShaped();
  const relations = (
    await db.query(
      "select count(*)::int n from pg_class c join pg_namespace ns on ns.oid=c.relnamespace where ns.nspname='public' and c.relkind='r'",
    )
  ).rows[0].n;
  const truncatable = (
    await db.query(
      `select count(*)::int n from pg_class c join pg_namespace ns on ns.oid=c.relnamespace
        where ns.nspname='public' and c.relkind='r'
          and has_table_privilege('anon', c.oid, 'TRUNCATE')`,
    )
  ).rows[0].n;
  console.log(JSON.stringify({ relations, anonTruncatable: truncatable, failures }, null, 2));
  process.exit(failures.length ? 1 : 0);
}
