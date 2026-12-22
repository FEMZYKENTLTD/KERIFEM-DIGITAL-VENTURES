#!/usr/bin/env node
/**
 * C1 correction harness — runs against REAL PostgreSQL, not PGlite.
 *
 * Why this exists alongside `evidence/final-verification-2026-12-06/c1-repro.mjs`:
 *
 * The earlier reproduction established real facts, but it under-tests the defect in three ways,
 * and two of them make the defect look smaller than it is:
 *
 *   1. It inserts into growth_evidence / growth_tasks with an EXPLICIT `created_by`. Those
 *      columns are `uuid not null default auth.uid()`. By supplying a value the harness skips
 *      the column default entirely, so the "default fails when auth.uid() is NULL" layer — one
 *      of the two independent layers of the defect — is never exercised.
 *   2. It reports INSERT operations only. `growth_prospect_audit` and `growth_tasks_audit` fire
 *      on UPDATE as well, and UPDATE has a different actor requirement: the column default is
 *      not re-evaluated, so UPDATE fails ONLY on the trigger. Conflating the two makes it
 *      impossible to say which layer a given remediation actually fixes.
 *   3. It cannot test the pre-existing-actor FK case at all, because it creates the auth.users
 *      row up front.
 *
 * It also runs on PGlite, whose role/RLS/superuser emulation is not PostgreSQL's. This harness
 * runs against a real server and asserts the role attributes it relies on before trusting a
 * result, so a "PASS" cannot come from an emulator behaving leniently.
 *
 * Usage:
 *   PGBIN=/path/to/pg/bin node evidence/c1-verification-2026-12-06/c1-correction.mjs
 * Exit: 0 all assertions held; 42 no binaries; 1 a finding did not reproduce.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const PGBIN = process.env.PGBIN;
const need = ['initdb', 'postgres', 'psql', 'pg_ctl', 'createdb'];
if (!PGBIN || !need.every((b) => existsSyncSafe(path.join(PGBIN, b)))) {
  console.error(`C1 CORRECTION CANNOT RUN: missing binaries (PGBIN=${PGBIN || 'unset'})`);
  console.error('This is a failure of the harness, not a skip: C1 would stay UNVERIFIED.');
  process.exit(42);
}
function existsSyncSafe(p) {
  try {
    readFileSync(p, { flag: 'r' });
    return true;
  } catch {
    return false;
  }
}

const PORT = process.env.C1_PORT || '5621';
const WORK = mkdtempSync(path.join(tmpdir(), 'c1-real-'));
const DATA = path.join(WORK, 'data');
let STARTED = false;

const pg = (bin, args, opts = {}) =>
  execFileSync(path.join(PGBIN, bin), args, { encoding: 'utf8', ...opts });

const psql = (db, sql) =>
  pg('psql', [
    '-h',
    '127.0.0.1',
    '-p',
    PORT,
    '-U',
    'postgres',
    '-Atq',
    '-v',
    'ON_ERROR_STOP=1',
    '-d',
    db,
    '-c',
    sql,
  ]);

const results = [];
const check = (name, ok, detail) => {
  results.push({ name, ok, detail });
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};

function cleanup() {
  if (STARTED) {
    try {
      pg('pg_ctl', ['-D', DATA, '-m', 'immediate', 'stop'], { stdio: 'ignore' });
    } catch {
      /* best effort */
    }
  }
  if (process.env.C1_KEEP) console.log(`  work dir kept: ${WORK}`);
  else rmSync(WORK, { recursive: true, force: true });
}
process.on('exit', cleanup);

// ---------------------------------------------------------------------------------------
// Cluster + schema
// ---------------------------------------------------------------------------------------
pg('initdb', ['-D', DATA, '-U', 'postgres', '-A', 'trust'], { stdio: 'ignore' });
pg(
  'pg_ctl',
  [
    '-D',
    DATA,
    '-l',
    path.join(WORK, 'pg.log'),
    '-o',
    `-p ${PORT} -k ${WORK} -c listen_addresses=127.0.0.1`,
    '-w',
    'start',
  ],
  {
    stdio: 'ignore',
  },
);
STARTED = true;
pg('createdb', ['-h', '127.0.0.1', '-p', PORT, '-U', 'postgres', 'c1']);

// Roles as production actually has them. Asserted below, because the whole matrix depends on
// service_role bypassing RLS and on anon/authenticated NOT being superusers. In a real cluster
// `create role ... bypassrls` requires superuser, and initdb's `postgres` IS the superuser here,
// which production's postgres is not — noted where it matters.
psql(
  'c1',
  `create role anon nologin;
   create role authenticated nologin;
   create role service_role nologin bypassrls;
   create schema auth;
   create schema storage;
   create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz);
   create table storage.buckets (
     id text primary key, name text, public boolean default false,
     file_size_limit bigint, allowed_mime_types text[]
   );
   create table storage.objects (
     id uuid primary key default gen_random_uuid(), bucket_id text, name text,
     owner uuid, created_at timestamptz default now(), updated_at timestamptz
   );
   grant usage on schema auth to anon, authenticated, service_role, postgres;
   grant usage on schema storage to anon, authenticated, service_role, postgres;
   create function auth.uid() returns uuid language sql stable as $$
     select coalesce(
       nullif(current_setting('request.jwt.claim.sub', true), ''),
       (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
     )::uuid
   $$;
   grant execute on function auth.uid() to anon, authenticated, service_role, postgres;`,
);

// The repository's own migrations, in order.
// This is the pre-remediation reproduction; intentionally stop before the D1 fix migration.
const files = readdirSync(path.join(ROOT, 'supabase/migrations'))
  .filter(
    (f) => f.endsWith('.sql') && f !== '20261220130436_20261206000000_growthos_c1_actor_kind.sql',
  )
  .sort();
const skipped = [];
for (const f of files) {
  let sql = readFileSync(path.join(ROOT, 'supabase/migrations', f), 'utf8');
  sql = sql.replace(/create extension[^;]*;/gi, '');
  try {
    psql('c1', sql);
  } catch (err) {
    skipped.push(
      `${f}: ${String(err.stderr || '')
        .split('\n')[0]
        .slice(0, 90)}`,
    );
  }
}

const OWNER = '11111111-1111-1111-1111-111111111111';
// The owner email is taken from the repository's own RLS predicate: growth_is_owner() checks
// lower(email) = 'femzykenterprisesltd@gmail.com' AND email_confirmed_at is not null. A fixture
// user with any other address fails RLS, which would make the UI path look broken when it is not
// — the first version of this harness made exactly that mistake.
psql(
  'c1',
  `insert into auth.users(id,email,email_confirmed_at) values ('${OWNER}','femzykenterprisesltd@gmail.com', now());`,
);

console.log(
  '== real PostgreSQL',
  psql('c1', 'show server_version'),
  '— schema from repository migrations',
);
if (skipped.length) {
  console.log('  migrations not applied (recorded, not hidden):');
  skipped.forEach((s) => console.log(`    - ${s}`));
}

// ---------------------------------------------------------------------------------------
// Assert the environment before trusting any result
// ---------------------------------------------------------------------------------------
console.log('\n== environment assertions');
const attrs = psql(
  'c1',
  `select rolname||':'||rolbypassrls::int||':'||rolsuper::int from pg_roles
    where rolname in ('anon','authenticated','service_role') order by rolname`,
).trim();
check(
  'role attributes match production (anon/authenticated no bypass, service_role bypass)',
  attrs === 'anon:0:0\nauthenticated:0:0\nservice_role:1:0',
  attrs.replace(/\n/g, ' '),
);
const tg = psql(
  'c1',
  `select c.relname||'.'||t.tgname||'='||t.tgenabled::text from pg_trigger t
    join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace
   where n.nspname='public' and not t.tgisinternal
     and c.relname in ('growth_prospects','growth_evidence','growth_tasks')
   order by 1`,
)
  .trim()
  .split('\n');
check(
  'all six audit/touch/assignment triggers present and enabled',
  tg.length === 6 && tg.every((r) => r.endsWith('=O')),
  tg.join(' '),
);
const nu = psql(
  'c1',
  `select conname from pg_constraint where conname in
     ('growth_activity_actor_id_fkey','growth_evidence_created_by_fkey','growth_tasks_created_by_fkey')
     and condeferrable order by 1`,
).trim();
check(
  'the auth.users FKs are NOT deferrable (as in production)',
  nu === '',
  nu || 'all non-deferrable',
);

// ---------------------------------------------------------------------------------------
// Contexts. Each varies ROLE and JWT independently, because that pair decides the outcome.
// ---------------------------------------------------------------------------------------
const CTX = [
  { name: 'postgres + JWT', role: null, sub: OWNER },
  { name: 'postgres, no JWT', role: null, sub: '' },
  { name: 'authenticated + JWT', role: 'authenticated', sub: OWNER },
  { name: 'authenticated, no JWT', role: 'authenticated', sub: '' },
  { name: 'service_role + JWT', role: 'service_role', sub: OWNER },
  { name: 'service_role, no JWT', role: 'service_role', sub: '' },
  { name: 'anon + JWT', role: 'anon', sub: OWNER },
  { name: 'anon, no JWT', role: 'anon', sub: '' },
];

/**
 * Run one statement under one context.
 *
 * Every attempt is a SINGLE psql invocation containing `begin; <context>; <sql>; rollback;`.
 * That matters: `set role` outside a transaction is session-level and leaks into the next
 * invocation, which made an earlier version of this harness report "invalid input syntax for
 * type uuid: undefined" instead of a real finding. Keeping context application and the statement
 * in one transaction means no context can contaminate another.
 *
 * `\echo` markers are used so the RETURNING value can be extracted without relying on psql's
 * command-tag output.
 */
function run(ctx, sql, { commit = false } = {}) {
  const script = [
    'begin;',
    `select set_config('request.jwt.claim.sub','${ctx.sub}',true);`,
    ctx.role ? `set local role ${ctx.role};` : '',
    sql.endsWith(';') ? sql : `${sql};`,
    // Rollback by default so no attempt can contaminate another; `commit` only for the seed,
    // which later attempts need to exist.
    commit ? 'commit;' : 'rollback;',
  ]
    .filter(Boolean)
    .join('\n');
  try {
    const out = execFileSync(
      path.join(PGBIN, 'psql'),
      [
        '-h',
        '127.0.0.1',
        '-p',
        PORT,
        '-U',
        'postgres',
        '-Atq',
        '-v',
        'ON_ERROR_STOP=1',
        '-d',
        'c1',
        '-c',
        script,
      ],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    );
    // First non-empty line is the value; there are no command tags under -q.
    const value =
      out
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
        .pop() || '';
    return { ok: true, out: value };
  } catch (err) {
    return {
      ok: false,
      err:
        String(err.stderr || err.message)
          .split('\n')
          .find((l) => l.startsWith('ERROR'))
          ?.replace(/^ERROR:\s*/, '') || String(err.stderr || '').split('\n')[0],
    };
  }
}

/** Run SQL expected to FAIL; returns the error text or null if it unexpectedly succeeded. */
function expectError(ctx, sql) {
  const r = run(ctx, sql);
  return r.ok ? null : r.err;
}

// Seed one prospect as postgres+JWT so the FK target exists and the audit trigger can succeed.
// Committed (not rolled back) because later attempts reference it.
run(
  { name: 'seed', role: null, sub: OWNER },
  `insert into public.growth_prospects(name) values ('Seed') returning id`,
  { commit: true },
);
const SEED_ID = psql(
  'c1',
  `select id from public.growth_prospects where name='Seed' limit 1`,
).trim();
check(
  'seed prospect created under postgres+JWT (premise: the UI path works)',
  /^[0-9a-f-]{36}$/.test(SEED_ID),
  SEED_ID || 'no seed row',
);
// A task row, committed, so the UPDATE matrix has a real row to touch. Without it every task
// UPDATE affects zero rows and reports "ok" while proving nothing.
run(
  { name: 'seed-task', role: null, sub: OWNER },
  `insert into public.growth_tasks(prospect_id,title) values ('${SEED_ID}','seed task') returning id`,
  { commit: true },
);
check(
  'seed wrote an audit row (proves the trigger really fires)',
  Number(psql('c1', 'select count(*) from public.growth_activity').trim()) >= 1,
  `growth_activity rows=${psql('c1', 'select count(*) from public.growth_activity').trim()}`,
);

// ---------------------------------------------------------------------------------------
// The matrix
// ---------------------------------------------------------------------------------------
console.log('\n== INSERT matrix (no explicit created_by, so the column default IS exercised)');
const insertMatrix = [];
for (const ctx of CTX) {
  const prospect = run(
    ctx,
    `insert into public.growth_prospects(name) values ('P-${ctx.name.replace(/\W/g, '')}') returning id`,
  );
  const evidence = run(
    ctx,
    `insert into public.growth_evidence(prospect_id,kind,claim,source_url) values ('${SEED_ID}','observed','claim','http://example.test') returning id`,
  );
  const task = run(
    ctx,
    `insert into public.growth_tasks(prospect_id,title) values ('${SEED_ID}','T') returning id`,
  );
  insertMatrix.push({ ctx: ctx.name, prospect, evidence, task });
  const brief = (r) =>
    r.ok ? (/^[0-9a-f-]{36}$/.test(r.out) ? 'ok' : 'no row (vacuous)') : r.err.slice(0, 44);
  console.log(
    `  ${ctx.name.padEnd(22)} prospect=${brief(prospect).padEnd(46)} evidence=${brief(evidence).padEnd(46)} task=${brief(task)}`,
  );
}

console.log(
  '\n== UPDATE matrix (column default is NOT re-evaluated, so ONLY the trigger can fail)',
);
const updateMatrix = [];
// A zero-row UPDATE succeeds trivially and never fires the trigger. Reporting that as "ok" is
// the same vacuity this whole exercise is meant to eliminate, so a row count of 0 is recorded as
// INAPPLICABLE, never as a pass.
// Zero affected rows under `authenticated` with no JWT means RLS made the row invisible, so the
// UPDATE legitimately cannot fire the trigger. That is a real result and is labelled as such
// rather than being counted as a pass.
const asOutcome = (r) =>
  r.ok
    ? /^[0-9a-f-]{36}$/.test(r.out)
      ? 'ok'
      : 'blocked: 0 rows (RLS hid the row)'
    : r.err.slice(0, 52);
for (const ctx of CTX) {
  const prospect = run(
    ctx,
    `update public.growth_prospects set stage='researching' where id='${SEED_ID}' returning id`,
  );
  const task = run(
    ctx,
    `update public.growth_tasks set status='done' where prospect_id='${SEED_ID}' returning id`,
  );
  updateMatrix.push({ ctx: ctx.name, prospect, task });
  console.log(
    `  ${ctx.name.padEnd(22)} prospect=${asOutcome(prospect).padEnd(54)} task=${asOutcome(task)}`,
  );
}

// ---------------------------------------------------------------------------------------
// The three distinct failure layers, isolated
// ---------------------------------------------------------------------------------------
console.log('\n== which layer fails, exactly (each isolated by supplying or omitting a value)');
// postgres owns these tables and RLS is not FORCED, so policies do not apply. That isolates the
// two layers from RLS — otherwise 'new row violates row-level security policy' masks whichever
// layer we are trying to name. RLS behaviour is recorded separately in the matrix.
const NOJWT = { role: null, sub: '' };
{
  // Layer 1: the column default. Reachable ONLY by omitting created_by.
  const e = expectError(
    NOJWT,
    `insert into public.growth_evidence(prospect_id,kind,claim,source_url) values ('${SEED_ID}','observed','x','http://example.test')`,
  );
  check(
    'layer 1 — created_by default fails without JWT (before any trigger runs)',
    !!e && /null value in column "created_by"/.test(e),
    e || 'it succeeded, contradicting the column definition',
  );
}
{
  // Layer 2: the audit trigger, isolated by supplying created_by so the default cannot fail.
  const e = expectError(
    NOJWT,
    `insert into public.growth_evidence(prospect_id,kind,claim,source_url,created_by) values ('${SEED_ID}','observed','x','http://example.test','${OWNER}')`,
  );
  check(
    'layer 2 — audit trigger fails on actor_id even when created_by is supplied',
    !!e && /null value in column "actor_id"/.test(e),
    e || 'it succeeded',
  );
}
{
  // Layer 3: a valid actor whose auth.users row does not exist.
  const ghost = '99999999-9999-9999-9999-999999999999';
  const e = expectError(
    { role: null, sub: ghost },
    `insert into public.growth_prospects(name) values ('ghost')`,
  );
  check(
    'layer 3 — non-deferrable FK to auth.users rejects an unknown actor immediately',
    !!e && /violates foreign key constraint/.test(e),
    e || 'a row with a nonexistent actor was accepted',
  );
}

// ---------------------------------------------------------------------------------------
// Restore-path reproduction: does a row-by-row replay of a backup work?
// ---------------------------------------------------------------------------------------
console.log('\n== restore path (the reason C1 matters operationally)');
{
  // A backup restores as postgres with no JWT. Recreating prospects must also recreate the
  // audit rows the trigger produced, so this is exactly what a logical replay faces.
  const r = run(
    { name: 'restore', role: null, sub: '' },
    `insert into public.growth_prospects(name) values ('Restored') returning id`,
  );
  check(
    'C1 blocks a row-by-row restore: replaying growth_prospects without a JWT fails',
    r.ok === false,
    r.ok ? 'it succeeded — re-check whether the audit trigger is present' : r.err.slice(0, 90),
  );
}

// ---------------------------------------------------------------------------------------
// Verdict
// ---------------------------------------------------------------------------------------
const failures = results.filter((r) => !r.ok);
console.log(
  `\n== C1 CORRECTION: ${results.length - failures.length} passed, ${failures.length} failed`,
);
console.log(`== server ${psql('c1', 'show server_version')}`);
process.exit(failures.length === 0 ? 0 : 1);
