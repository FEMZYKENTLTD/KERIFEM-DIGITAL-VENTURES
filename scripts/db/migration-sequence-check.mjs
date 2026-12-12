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
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';

const DIR = 'supabase/migrations';
const files = readdirSync(DIR)
  .filter((f) => f.endsWith('.sql'))
  .sort();

/**
 * Supabase's hosted project grants every new public table to anon/authenticated/
 * service_role by default. A plain PGlite database does not, so a migration set
 * can look safe on a clean install and still leave anon holding DELETE and
 * TRUNCATE in production. Running both shapes is what separates "the repo
 * revokes these" from "nobody ever granted them here".
 */
const bootstrap = ({ supabaseDefaultPrivileges }) => `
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
  -- project but absent from this repository (deliverable 15). The stub mirrors
  -- the live table's security posture too: production has RLS enabled with zero
  -- policies, which is what makes it service-role-only. A stub without RLS would
  -- make this test report a failure that exists only in the test.
  ${
    supabaseDefaultPrivileges
      ? `grant usage on schema public to anon, authenticated, service_role;
          alter default privileges in schema public
            grant all on tables to anon, authenticated, service_role;`
      : ''
  }

  -- Mirrors production exactly (verified read-only 2026-12-12) and matches
  -- supabase/enquiries.sql. It previously declared id as bigserial, a status column that
  -- production does not have, and notification_detail as text where production uses
  -- jsonb -- and omitted notification entirely. None of that broke the migration replay,
  -- because the only columns this fixture's dependent migrations touch are
  -- payload/created_at/deleted_at, via the attribution view. It was still wrong: a fixture
  -- that does not match production cannot prove anything about production, and a future
  -- migration using notification, or comparing notification_detail, would have failed
  -- against the fixture for a reason that does not exist in reality.
  -- scripts/db/base-schema-parity.test.mjs now keeps this copy honest.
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
`;

const fresh = async (shape = { supabaseDefaultPrivileges: false }) => {
  const db = new PGlite();
  await db.exec(bootstrap(shape));
  return db;
};

const failures = [];
const note = (ok, label, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures.push(label);
};

// 1. Fresh install, whole sequence in order.
// Apply the whole set to both shapes. The clean install proves the files apply in
// order; the Supabase-shaped one proves they also leave the database safe when
// the platform has already granted everything to every client role.
const SHAPES = [
  { name: 'clean install', supabaseDefaultPrivileges: false },
  { name: 'Supabase default privileges', supabaseDefaultPrivileges: true },
];

const db = await fresh(SHAPES[0]);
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

// 2b. Full per-relation matrix for the three client roles. Counting anon's grants
// proves anon specifically; it says nothing about whether every *other* relation
// is safe. This covers all of them, and separates DML from TRUNCATE/REFERENCES/
// TRIGGER, which are not gated by RLS at all.
const matrix = (
  await db.query(
    `select c.relname,
            coalesce(array_to_string(array_agg(distinct g.privilege_type) filter (where g.grantee='anon'), ','), '') as anon,
            coalesce(array_to_string(array_agg(distinct g.privilege_type) filter (where g.grantee='authenticated'), ','), '') as auth,
            coalesce(array_to_string(array_agg(distinct g.privilege_type) filter (where g.grantee='service_role'), ','), '') as svc
       from pg_class c
       join pg_namespace n on n.oid = c.relnamespace
       left join information_schema.role_table_grants g
              on g.table_schema='public' and g.table_name=c.relname
      where n.nspname='public' and c.relkind='r'
      group by c.relname
      order by c.relname`,
  )
).rows;

const relations = matrix.length;
const anonDml = matrix.filter((r) => /INSERT|UPDATE|DELETE|SELECT/.test(r.anon));
const anonTruncate = matrix.filter((r) => /TRUNCATE/.test(r.anon));
const authTruncate = matrix.filter((r) => /TRUNCATE/.test(r.auth));
note(
  anonDml.length === 0,
  'anon holds no DML on any public relation',
  `${anonDml.length}/${relations} relations`,
);
note(
  anonTruncate.length === 0,
  'anon holds no TRUNCATE on any public relation',
  `${anonTruncate.length}/${relations}`,
);
note(
  authTruncate.length === 0,
  'authenticated holds no TRUNCATE on any public relation',
  `${authTruncate.length}/${relations}`,
);

// TRUNCATE is not filtered by RLS, so a table can have RLS enabled, zero policies
// and still be truncatable by any role holding the privilege. Check the two
// things independently rather than treating RLS as if it covered truncation.
const truncatable = await one(
  `select count(*)::int as n from pg_class c
     join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and c.relkind='r'
      and (has_table_privilege('anon', c.oid, 'TRUNCATE')
        or has_table_privilege('authenticated', c.oid, 'TRUNCATE'))`,
);
note(
  truncatable.n === 0,
  'no public relation is TRUNCATEable by a client role',
  `${truncatable.n} relations`,
);

const rlsOff = (
  await db.query(
    `select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relkind='r' and not c.relrowsecurity
      order by c.relname`,
  )
).rows.map((r) => r.relname);
note(
  rlsOff.length === 0,
  'every public relation has RLS enabled',
  rlsOff.length ? rlsOff.join(', ') : `${relations} relations`,
);

const evidenceDir = new URL('../../docs/qa-2026-12-06/evidence/', import.meta.url);
mkdirSync(evidenceDir, { recursive: true });
const matrixFile = new URL('grant-matrix.json', evidenceDir);
// Views are a separate case: privileges on a view mean nothing if the view is
// security_invoker (the caller's own rights on the base table apply), but they
// mean everything if it is not. Check both, and never infer one from the other.
const views = (
  await db.query(
    `select c.relname,
            coalesce((select option_value from pg_options_to_table(c.reloptions)
                       where option_name='security_invoker'), 'not set') as security_invoker,
            coalesce((select array_to_string(array_agg(distinct g.privilege_type), ',')
                        from information_schema.role_table_grants g
                       where g.table_schema='public' and g.table_name=c.relname
                         and g.grantee='anon'), '') as anon
       from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relkind in ('v','m')
      order by c.relname`,
  )
).rows;
const unsafeViews = views.filter((v) => v.anon !== '' && !/^(on|true)$/i.test(v.security_invoker));
note(
  unsafeViews.length === 0,
  'no view exposes anon privileges over an invoker-unsafe base',
  unsafeViews.length
    ? unsafeViews
        .map((v) => `${v.relname} (security_invoker=${v.security_invoker}, anon=${v.anon})`)
        .join('; ')
    : `${views.length} view(s): ${views.map((v) => `${v.relname}[invoker=${v.security_invoker},anon=${v.anon || 'none'}]`).join(', ')}`,
);

writeFileSync(
  matrixFile,
  JSON.stringify(
    {
      generatedFrom: 'npm run test:migrations (fresh install of every repo migration)',
      relations,
      rows: matrix.map((r) => ({
        relation: r.relname,
        anon: r.anon ? r.anon.split(',') : [],
        authenticated: r.auth ? r.auth.split(',') : [],
        service_role: r.svc ? r.svc.split(',') : [],
      })),
      truncatableByClientRole: truncatable.n,
      rlsDisabled: rlsOff,
      views: views.map((v) => ({
        view: v.relname,
        securityInvoker: v.security_invoker,
        anon: v.anon ? v.anon.split(',') : [],
      })),
    },
    null,
    2,
  ) + '\n',
);
try {
  execFileSync(
    process.execPath,
    [require.resolve('prettier/bin/prettier.cjs'), '--write', fileURLToPath(matrixFile)],
    {
      stdio: 'ignore',
    },
  );
} catch {
  // Formatting is cosmetic; the assertions above are what gate the run.
}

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

// 2c. The same migration set against a Supabase-shaped database.
for (const shape of SHAPES.slice(1)) {
  const shaped = await fresh(shape);
  let applyFailures = 0;
  for (const file of files) {
    try {
      await shaped.exec(readFileSync(path.join(DIR, file), 'utf8'));
    } catch {
      applyFailures++;
    }
  }
  note(applyFailures === 0, `all migrations apply with ${shape.name}`, `${applyFailures} failures`);

  const exposed = (
    await shaped.query(
      `select c.relname from pg_class c
         join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='public' and c.relkind='r'
          and (has_table_privilege('anon', c.oid, 'TRUNCATE')
            or has_table_privilege('anon', c.oid, 'DELETE'))
        order by c.relname`,
    )
  ).rows.map((r) => r.relname);
  note(
    exposed.length === 0,
    `anon holds no destructive privilege with ${shape.name}`,
    exposed.length ? exposed.join(', ') : 'none',
  );
}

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
