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
 *   - the five `enquiry_*` migrations that exist only in the hosted project
 *     (reconstructed from `supabase/enquiries.sql` and the repository's other
 *     enquiry SQL, which is where the base `enquiries` table comes from);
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
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

const MIGRATIONS = 'supabase/migrations';

/** The production base schema, which no repository migration creates. */
const BASE_SCHEMA = `
  -- The production base schema. Created by migrations present in the hosted
  -- project's ledger and absent from this repository; reconstructed here from
  -- supabase/enquiries.sql. RLS with zero policies is part of its definition, and
  -- it matters: it is what makes the table service-role-only.
  create table public.enquiries (
    id uuid primary key default gen_random_uuid(),
    created_at timestamptz not null default now(),
    payload jsonb not null,
    notification text not null default 'pending',
    notification_detail jsonb not null default '{}'::jsonb,
    notification_message_id text,
    workflow_status text not null default 'pending',
    deleted_at timestamptz
  );
  alter table public.enquiries enable row level security;
  grant select, insert, update, delete on public.enquiries to service_role;
`;

const BOOTSTRAP = `
  create schema if not exists auth;
  create schema if not exists storage;
  create schema if not exists supabase_migrations;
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

  grant usage on schema public to anon, authenticated, service_role;
  -- Supabase applies default privileges to TABLES. The function grants that
  -- production actually carries (anon and authenticated holding EXECUTE on
  -- purge_site_analytics despite an earlier revoke from public) came from the hosted
  -- project's own setup, so they are reproduced explicitly here. Without this the
  -- shaped database cannot exhibit the vulnerability being fixed, and a preflight
  -- that cannot show the problem cannot show the fix.
  alter default privileges in schema public
    grant all on tables to anon, authenticated, service_role;
`;

const LISTED = [
  '20261121150119 create_private_enquiries',
  '20261121174336 enquiry_admin_and_metrics',
  '20261122135550 enquiry_notification_diagnostics',
  '20261123055948 enquiry_workflow_and_recycle_bin',
  '20261123060651 enquiry_metrics_orders_months',
];

/** The two security migrations under preflight, applied only when asked. */
const SECURITY_MIGRATIONS = [
  '20261201000008_site_analytics_purge_hardening.sql',
  '20261201000009_anon_privilege_hardening.sql',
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
  await db.exec(includeBaseSchema ? BOOTSTRAP : BOOTSTRAP.replace(BASE_SCHEMA, ''));
  return db;
}

export async function productionShaped({ applySecurity = false } = {}) {
  const db = await shapedScaffold();
  const { PGlite } = require('@electric-sql/pglite');
  void PGlite;
  // Ledger entries for the production-only migrations, so the ledger in the
  // shaped database matches production's rather than the repository's.
  for (const entry of LISTED) {
    const [version, ...rest] = entry.split(' ');
    await db.query(
      'insert into supabase_migrations.schema_migrations (version, name) values ($1, $2)',
      [version, rest.join(' ')],
    );
  }
  const files = readdirSync(MIGRATIONS)
    .filter((f) => f.endsWith('.sql'))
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
