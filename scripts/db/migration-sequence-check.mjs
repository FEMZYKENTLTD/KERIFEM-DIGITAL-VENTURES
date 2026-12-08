/**
 * Migration sequence test: fresh install, idempotency, and the resulting security
 * state — on an embedded PostgreSQL (pglite), so it needs no server and runs in CI.
 *
 *   node scripts/db/migration-sequence-check.mjs
 *
 * Three things are proved, and one is measured and reported without judgement:
 *
 *  1. FRESH INSTALL — every repository migration applies in filename order to an
 *     empty database.
 *  2. RESULTING STATE — the security properties the sprint claims actually hold
 *     after the full sequence: anon cannot execute the purge function or touch the
 *     lifecycle tables, RLS is on where it should be, and the audit/document gates
 *     exist.
 *  3. RE-RUNNABILITY — each migration is applied a second time on top of its own
 *     result. This is measured, not required: a migration that is not re-runnable
 *     is only a problem if it is ever retried, and the release runbook says it must
 *     not be. The list is printed so a regression is visible.
 *
 * The production base schema (`enquiries`) and Supabase's `auth`/`storage` schemas
 * are stubbed to the shape the repository migrations actually depend on. They are
 * not in this repository — that is itself a documented release blocker — so the
 * stub is deliberately minimal and is called out in the output.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';

const DIR = 'supabase/migrations';
const files = readdirSync(DIR)
  .filter((f) => f.endsWith('.sql'))
  .sort();

const BOOTSTRAP = `
  create schema auth;
  create schema storage;
  create role anon;
  create role authenticated;
  create role service_role;

  -- Minimal Supabase auth surface used by the migrations' owner check.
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
    created_at timestamptz default now()
  );
  create table storage.objects (
    id uuid primary key default gen_random_uuid(), bucket_id text, name text,
    owner uuid, created_at timestamptz default now(), updated_at timestamptz
  );

  -- Production base table created by a migration that is applied in the hosted
  -- project but absent from this repository (deliverable 15).
  create table public.enquiries (
    id bigserial primary key,
    created_at timestamptz not null default now(),
    deleted_at timestamptz,
    payload jsonb not null default '{}'::jsonb,
    status text, workflow_status text, notification_detail text
  );
`;

const fresh = async () => {
  const db = new PGlite();
  await db.exec(BOOTSTRAP);
  return db;
};

const failures = [];
const note = (ok, label, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures.push(label);
};

// 1. Fresh install, whole sequence in order.
const db = await fresh();
let freshFailures = 0;
for (const file of files) {
  try {
    await db.exec(readFileSync(path.join(DIR, file), 'utf8'));
  } catch (error) {
    freshFailures += 1;
    note(false, `fresh install ${file}`, String(error.message).split('\n')[0]);
  }
}
note(freshFailures === 0, `all ${files.length} migrations apply on a fresh database`);
const installed = (
  await db.query(
    `select count(*)::int as n from information_schema.tables where table_schema='public'`,
  )
).rows[0].n;

// 2. Resulting security state.
const one = async (sql) => (await db.query(sql)).rows[0];

const purge = await one(`select
  has_function_privilege('anon', 'public.purge_site_analytics(interval)', 'execute') as anon,
  has_function_privilege('authenticated', 'public.purge_site_analytics(interval)', 'execute') as auth,
  has_function_privilege('service_role', 'public.purge_site_analytics(interval)', 'execute') as svc`);
note(!purge.anon, 'anon cannot execute purge_site_analytics');
note(!purge.auth, 'authenticated cannot execute purge_site_analytics');
note(purge.svc, 'service_role can still execute purge_site_analytics');

const purgeCfg = await one(
  `select coalesce(array_to_string(proconfig, ','), '') as cfg from pg_proc
    where proname='purge_site_analytics'`,
);
note(/search_path/.test(purgeCfg.cfg), 'purge_site_analytics pins search_path', purgeCfg.cfg);

const anonGrants = await one(
  `select count(*)::int as n from information_schema.role_table_grants
    where table_schema='public' and grantee='anon'`,
);
note(anonGrants.n === 0, 'anon holds no table privileges in public', `${anonGrants.n} grants`);

const rls = (
  await db.query(
    `select c.relname, c.relrowsecurity from pg_class c
     join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and c.relkind='r'
      and c.relname in ('growth_documents','growth_document_events','growth_activity',
                        'growth_contacts','site_analytics_events')
    order by c.relname`,
  )
).rows;
note(
  rls.length === 5,
  'all five security-critical tables exist',
  rls.map((r) => r.relname).join(', '),
);
note(
  rls.every((r) => r.relrowsecurity),
  'RLS enabled on every security-critical table',
);

const gates = (
  await db.query(
    `select proname from pg_proc where proname in
    ('growth_lifecycle_audit_ready','growth_document_audit_ready','growth_authorize_document_access')
   order by proname`,
  )
).rows.map((r) => r.proname);
note(gates.length === 3, 'audit and document readiness gates exist', gates.join(', '));

const triggers = await one(
  `select count(*)::int as n from pg_trigger where not tgisinternal and tgenabled <> 'D'`,
);
note(triggers.n > 0, 'audit triggers are installed', `${triggers.n} enabled triggers`);

const indices = await one(`select count(*)::int as n from pg_indexes where schemaname='public'`);
note(indices.n > 20, 'indexes created', `${indices.n} public indexes`);

// 3. Re-runnability, measured per migration on top of its own result.
const notRerunnable = [];
for (const file of files) {
  const probe = await fresh();
  const upTo = files.slice(0, files.indexOf(file) + 1);
  for (const f of upTo) await probe.exec(readFileSync(path.join(DIR, f), 'utf8'));
  try {
    await probe.exec(readFileSync(path.join(DIR, file), 'utf8'));
  } catch (error) {
    notRerunnable.push({ file, reason: String(error.message).split('\n')[0] });
  }
  await probe.close();
}
console.log(
  `\nRE-RUNNABLE ${files.length - notRerunnable.length}/${files.length}` +
    (notRerunnable.length
      ? `; not re-runnable: ${notRerunnable.map((n) => n.file).join(', ')}`
      : ''),
);

await db.close();

const reRunnable = files.length - notRerunnable.length;
console.log(
  `::notice title=migration sequence::${files.length} migrations applied on a fresh database; ` +
    `${reRunnable}/${files.length} re-runnable; ${installed} public tables; ${failures.length} failure(s)`,
);
console.log(
  `\n${failures.length === 0 ? 'PASS' : 'FAIL'}: ${files.length} migrations, ${installed} public tables`,
);
if (failures.length > 0) {
  console.error(`\n${failures.length} failure(s):\n- ${failures.join('\n- ')}`);
  process.exitCode = 1;
}
