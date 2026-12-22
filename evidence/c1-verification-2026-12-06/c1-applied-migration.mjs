#!/usr/bin/env node
/**
 * D1 C1 migration verification against real PostgreSQL.
 *
 * Applies every repository migration except this D1 migration to a disposable local cluster,
 * then applies D1 as a non-superuser migration runner with CREATEROLE (the production-shaped
 * postgres attributes observed in Supabase). It exercises user and maintenance writes, RLS,
 * trigger attribution, actor shape/FK semantics, and the service_role boundary.
 *
 * This is local PostgreSQL evidence, not the required real-Supabase D3 drill. It does not alter
 * any remote project. D1 still requires disposable Supabase verification before production use.
 *
 * Usage:
 *   PGBIN=/path/to/postgres/bin node evidence/c1-verification-2026-12-06/c1-applied-migration.mjs
 * Exit: 0 all assertions held; 42 no binaries; 1 a migration or assertion failed.
 */
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const MIGRATION = '20261220130436_20261206000000_growthos_c1_actor_kind.sql';
const PGBIN = process.env.PGBIN;
const NEED = ['initdb', 'postgres', 'psql', 'pg_ctl', 'createdb'];
const exists = (file) => {
  try {
    readFileSync(file, { flag: 'r' });
    return true;
  } catch {
    return false;
  }
};
if (!PGBIN || !NEED.every((bin) => exists(path.join(PGBIN, bin)))) {
  console.error(
    `C1 APPLIED-MIGRATION TEST CANNOT RUN: missing binaries (PGBIN=${PGBIN || 'unset'})`,
  );
  console.error('This is a failure of the harness, not a skip: D1 would stay UNVERIFIED.');
  process.exit(42);
}

const OWNER = '11111111-1111-1111-1111-111111111111';
const GHOST = '99999999-9999-9999-9999-999999999999';
const PORT = process.env.C1_APPLIED_PORT || '5661';
const WORK = mkdtempSync(path.join(tmpdir(), 'c1-applied-'));
const DATA = path.join(WORK, 'data');
let STARTED = false;

const pg = (bin, args, opts = {}) =>
  execFileSync(path.join(PGBIN, bin), args, { encoding: 'utf8', ...opts });
const psql = (db, sql, user = 'postgres') =>
  pg(
    'psql',
    [
      '-h',
      '127.0.0.1',
      '-p',
      PORT,
      '-U',
      user,
      '-Atq',
      '-v',
      'ON_ERROR_STOP=1',
      '-d',
      db,
      '-c',
      sql,
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );

const results = [];
const check = (name, ok, detail = '') => {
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

function run({ role = null, sub = '', user = 'c1_admin' }, sql, { commit = false } = {}) {
  const script = [
    'begin;',
    `select set_config('request.jwt.claim.sub','${sub}',true);`,
    role ? `set local role ${role};` : '',
    sql.endsWith(';') ? sql : `${sql};`,
    commit ? 'commit;' : 'rollback;',
  ]
    .filter(Boolean)
    .join('\n');
  try {
    const out = psql('c1', script, user);
    return {
      ok: true,
      out:
        out
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean)
          .pop() || '',
    };
  } catch (error) {
    const detail = String(error.stderr || error.message);
    return {
      ok: false,
      err:
        detail
          .split('\n')
          .find((line) => line.startsWith('ERROR'))
          ?.replace(/^ERROR:\s*/, '') || detail.split('\n')[0],
    };
  }
}

const expectError = (ctx, sql, opts) => {
  const result = run(ctx, sql, opts);
  return result.ok ? null : result.err;
};
const must = (sql, db = 'c1', user = 'postgres') => psql(db, sql, user);

// ---------------------------------------------------------------------------------------
// Real PostgreSQL 17 cluster + Supabase-shaped schemas/roles
// ---------------------------------------------------------------------------------------
pg('initdb', ['-D', DATA, '-U', 'postgres', '-A', 'trust'], { stdio: 'ignore' });
pg(
  'pg_ctl',
  [
    '-D',
    DATA,
    '-l',
    path.join(WORK, 'postgres.log'),
    '-o',
    `-p ${PORT} -k ${WORK} -c listen_addresses=127.0.0.1`,
    '-w',
    'start',
  ],
  { stdio: 'ignore' },
);
STARTED = true;
pg('createdb', ['-h', '127.0.0.1', '-p', PORT, '-U', 'postgres', 'c1']);

must(
  `create role anon nologin;
   create role authenticated nologin;
   create role service_role nologin bypassrls;
   create role c1_admin login superuser bypassrls;
   create schema auth;
   create schema storage;
   create table auth.users (
     id uuid primary key, email text, email_confirmed_at timestamptz,
     raw_user_meta_data jsonb default '{}'::jsonb, created_at timestamptz default now()
   );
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
   grant execute on function auth.uid() to anon, authenticated, service_role, postgres;
   alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
   alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
   alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;`,
);

// Apply the repository schema in order, with real PostgreSQL. The D1 migration is tested below,
// separately and last, so the pre-fix schema is complete and the actual migration is exercised.
const files = readdirSync(path.join(ROOT, 'supabase/migrations'))
  .filter((file) => file.endsWith('.sql') && file !== MIGRATION)
  .sort();
for (const file of files) {
  const sql = readFileSync(path.join(ROOT, 'supabase/migrations', file), 'utf8').replace(
    /create extension[^;]*;/gi,
    '',
  );
  try {
    must(sql);
  } catch (error) {
    console.error(`C1 APPLIED-MIGRATION TEST ABORTED at ${file}`);
    console.error(String(error.stderr || error.message));
    process.exitCode = 1;
    process.exit();
  }
}

check(
  'full repository schema applies before D1 on real PostgreSQL',
  files.length === 27,
  `${files.length} pre-D1 migrations`,
);
check(
  'real server version is 17.x',
  /^17\./.test(must('show server_version').trim()),
  must('show server_version').trim(),
);

// The live postgres role is a non-superuser CREATEROLE/BYPASSRLS database owner. Simulate that
// authority with a separate local migration_runner (the initdb bootstrap superuser itself cannot
// be demoted in PostgreSQL 17). Transfer the D1-owned objects and database ownership, then execute
// the migration through a fresh LOGIN session as this non-superuser role.
must(
  `create role migration_runner login noinherit createrole createdb bypassrls;
   alter database c1 owner to migration_runner;
   alter table public.growth_prospects owner to migration_runner;
   alter table public.growth_activity owner to migration_runner;
   alter table public.growth_evidence owner to migration_runner;
   alter table public.growth_tasks owner to migration_runner;
   alter sequence public.growth_activity_id_seq owner to migration_runner;
   alter function public.growth_is_owner() owner to migration_runner;
   alter function public.growth_log_prospect() owner to migration_runner;
   alter function public.growth_log_intelligence() owner to migration_runner;
   alter function public.growth_audit_task_assignment() owner to migration_runner;
   alter function public.growth_touch_prospect() owner to migration_runner;
   grant usage on schema auth to migration_runner;
   grant execute on function auth.uid() to migration_runner;
   grant select, references on table auth.users to migration_runner;`,
  'c1',
  'c1_admin',
);
const runner = must(
  `select rolsuper::text||':'||rolcreaterole::text||':'||rolcreatedb::text||':'||rolbypassrls::text
     from pg_catalog.pg_roles where rolname='migration_runner'`,
  'c1',
  'c1_admin',
);
check(
  'migration runner is non-superuser CREATEROLE/BYPASSRLS',
  runner.trim() === 'false:true:true:true',
  runner.trim(),
);

const d1Sql = readFileSync(path.join(ROOT, 'supabase/migrations', MIGRATION), 'utf8');
try {
  must(d1Sql, 'c1', 'migration_runner');
} catch (error) {
  console.error(`D1 migration failed as the production-shaped non-superuser database owner`);
  console.error(String(error.stderr || error.message));
  process.exitCode = 1;
  process.exit();
}
try {
  must(d1Sql, 'c1', 'migration_runner');
  check('D1 migration is safely rerunnable as the same non-superuser owner', true);
} catch (error) {
  check(
    'D1 migration is safely rerunnable as the same non-superuser owner',
    false,
    String(error.stderr || error.message),
  );
  process.exitCode = 1;
  process.exit();
}

const roleState = must(
  `select rolsuper::text||':'||rolinherit::text||':'||rolcreaterole::text||':'||rolcreatedb::text||':'||rolbypassrls::text||':'||rolcanlogin::text
     from pg_catalog.pg_roles where rolname='growth_maintenance'`,
).trim();
check(
  'growth_maintenance is non-superuser, NOINHERIT, NOCREATEDB, NOCREATEROLE, NOBYPASSRLS, NOLOGIN pending D2',
  roleState === 'false:false:false:false:false:false',
  roleState,
);
check(
  'growth_maintenance does not inherit any role memberships',
  must(
    `select count(*) from pg_catalog.pg_auth_members
      where member='growth_maintenance'::regrole`,
  ).trim() === '0',
);
check(
  'only the migration runner has PostgreSQL creator authority over growth_maintenance',
  must(
    `select count(*) from pg_catalog.pg_auth_members
      where roleid='growth_maintenance'::regrole and member <> 'migration_runner'::regrole`,
  ).trim() === '0',
);

// Seed the confirmed owner as the user path, then give a local trust login to growth_maintenance
// solely to test its grants. No password is generated, stored, or sent anywhere.
must(
  `insert into auth.users(id,email,email_confirmed_at)
   values ('${OWNER}','femzykenterprisesltd@gmail.com',now())`,
  'c1',
  'c1_admin',
);
const ownerInsert = run(
  { role: 'authenticated', sub: OWNER },
  `insert into public.growth_prospects(name) values ('C1 owner seed') returning id`,
  { commit: true },
);
check(
  'authenticated owner can still insert a prospect',
  ownerInsert.ok,
  ownerInsert.ok ? ownerInsert.out : ownerInsert.err,
);
const OWNER_PROSPECT = ownerInsert.out;
check(
  'owner audit event retains user identity',
  must(
    `select count(*) from public.growth_activity
      where prospect_id='${OWNER_PROSPECT}' and actor_kind='user' and actor_id='${OWNER}'`,
    'c1',
    'c1_admin',
  ).trim() === '1',
);
const ownerTask = run(
  { role: 'authenticated', sub: OWNER },
  `insert into public.growth_tasks(prospect_id,title) values ('${OWNER_PROSPECT}','owner assignment seed') returning id`,
  { commit: true },
);
check(
  'authenticated owner can create a task for assignment auditing',
  ownerTask.ok,
  ownerTask.ok ? ownerTask.out : ownerTask.err,
);
const ownerAssign = run(
  { role: 'authenticated', sub: OWNER },
  `update public.growth_tasks set assignee='client' where id='${ownerTask.out}' returning id`,
  { commit: true },
);
check(
  'owner task assignment trigger still fires for an authenticated owner',
  ownerAssign.ok,
  ownerAssign.ok ? ownerAssign.out : ownerAssign.err,
);
check(
  'owner assignment audit retains user identity',
  must(
    `select count(*) from public.growth_activity
      where prospect_id='${OWNER_PROSPECT}' and event='task_assigned'
        and actor_kind='user' and actor_id='${OWNER}'`,
    'c1',
    'c1_admin',
  ).trim() === '1',
);

must('alter role growth_maintenance login');
const maintenanceContext = { role: null, sub: '', user: 'growth_maintenance' };
const maintenanceProspect = run(
  maintenanceContext,
  `insert into public.growth_prospects(name) values ('C1 machine prospect') returning id`,
  { commit: true },
);
check(
  'growth_maintenance inserts through role-scoped RLS',
  maintenanceProspect.ok,
  maintenanceProspect.ok ? maintenanceProspect.out : maintenanceProspect.err,
);
const MACHINE_PROSPECT = maintenanceProspect.out;

const evidenceInsert = run(
  maintenanceContext,
  `insert into public.growth_evidence(prospect_id,kind,claim,source_url)
   values ('${MACHINE_PROSPECT}','observed','maintenance evidence','https://example.test') returning id`,
  { commit: true },
);
check(
  'growth_maintenance inserts evidence with nullable created_by',
  evidenceInsert.ok,
  evidenceInsert.ok ? evidenceInsert.out : evidenceInsert.err,
);
const EVIDENCE_ID = evidenceInsert.out;
const evidenceUpdate = run(
  maintenanceContext,
  `update public.growth_evidence set claim='maintenance update' where id='${EVIDENCE_ID}' returning id`,
  { commit: true },
);
check(
  'growth_maintenance updates evidence payload columns',
  evidenceUpdate.ok,
  evidenceUpdate.ok ? evidenceUpdate.out : evidenceUpdate.err,
);
const evidenceCreatorUpdate = run(
  maintenanceContext,
  `update public.growth_evidence set created_by='${OWNER}' where id='${EVIDENCE_ID}' returning id`,
  { commit: true },
);
check(
  'growth_maintenance cannot rewrite evidence created_by',
  !evidenceCreatorUpdate.ok,
  evidenceCreatorUpdate.ok ? 'created_by update unexpectedly succeeded' : evidenceCreatorUpdate.err,
);
const taskInsert = run(
  maintenanceContext,
  `insert into public.growth_tasks(prospect_id,title) values ('${MACHINE_PROSPECT}','maintenance task') returning id`,
  { commit: true },
);
check(
  'growth_maintenance inserts tasks with nullable created_by',
  taskInsert.ok,
  taskInsert.ok ? taskInsert.out : taskInsert.err,
);
const TASK_ID = taskInsert.out;

const prospectUpdate = run(
  maintenanceContext,
  `update public.growth_prospects set stage='researching' where id='${MACHINE_PROSPECT}' returning id`,
  { commit: true },
);
check(
  'growth_maintenance updates a prospect without payload SELECT',
  prospectUpdate.ok,
  prospectUpdate.ok ? prospectUpdate.out : prospectUpdate.err,
);
const idUpdates = [
  run(
    maintenanceContext,
    `update public.growth_prospects set id=gen_random_uuid() where id='${MACHINE_PROSPECT}' returning id`,
  ),
  run(
    maintenanceContext,
    `update public.growth_evidence set id=gen_random_uuid() where id='${EVIDENCE_ID}' returning id`,
  ),
  run(
    maintenanceContext,
    `update public.growth_tasks set id=gen_random_uuid() where id='${TASK_ID}' returning id`,
  ),
];
check(
  'growth_maintenance cannot rewrite any C1 primary key',
  idUpdates.every((result) => !result.ok),
  idUpdates
    .map((result) => (result.ok ? 'ID update unexpectedly succeeded' : result.err))
    .join('; '),
);
const taskUpdate = run(
  maintenanceContext,
  `update public.growth_tasks set status='done', assignee='partner' where id='${TASK_ID}' returning id`,
  { commit: true },
);
check(
  'growth_maintenance updates a task and its audit/touch/assignment triggers fire',
  taskUpdate.ok,
  taskUpdate.ok ? taskUpdate.out : taskUpdate.err,
);
const taskCreatorUpdate = run(
  maintenanceContext,
  `update public.growth_tasks set created_by='${OWNER}' where id='${TASK_ID}' returning id`,
  { commit: true },
);
check(
  'growth_maintenance cannot rewrite task created_by',
  !taskCreatorUpdate.ok,
  taskCreatorUpdate.ok ? 'created_by update unexpectedly succeeded' : taskCreatorUpdate.err,
);
check(
  'maintenance task assignment is explicitly system-attributed',
  must(
    `select count(*) from public.growth_activity
      where prospect_id='${MACHINE_PROSPECT}' and event='task_assigned'
        and actor_kind='system' and actor_id is null`,
    'c1',
    'c1_admin',
  ).trim() === '1',
);

// A database maintenance credential cannot forge a human claim. The default and both audit
// triggers must classify this as a system event despite the supplied owner UUID.
const spoofedEvidence = run(
  { role: null, sub: OWNER, user: 'growth_maintenance' },
  `insert into public.growth_evidence(prospect_id,kind,claim,source_url)
   values ('${MACHINE_PROSPECT}','observed','claim spoof test','https://example.test') returning id`,
  { commit: true },
);
check(
  'maintenance insert with a forged JWT claim still succeeds as a system write',
  spoofedEvidence.ok,
  spoofedEvidence.ok ? spoofedEvidence.out : spoofedEvidence.err,
);
const spoofedCreator = run(
  { role: null, sub: OWNER, user: 'growth_maintenance' },
  `insert into public.growth_evidence(prospect_id,kind,claim,source_url,created_by)
   values ('${MACHINE_PROSPECT}','observed','forged creator','https://example.test','${OWNER}') returning id`,
);
check(
  'maintenance cannot insert an evidence row with a forged created_by',
  !spoofedCreator.ok,
  spoofedCreator.ok ? 'forged created_by unexpectedly accepted' : spoofedCreator.err,
);

check(
  'machine evidence/tasks created_by are NULL despite any JWT claim',
  must(
    `select count(*) from (
       select created_by from public.growth_evidence where prospect_id='${MACHINE_PROSPECT}'
       union all
       select created_by from public.growth_tasks where prospect_id='${MACHINE_PROSPECT}'
     ) x where created_by is null`,
    'c1',
    'c1_admin',
  ).trim() === '3',
);
check(
  'maintenance rows are explicitly system-attributed with no actor_id',
  must(
    `select count(*) from public.growth_activity
      where prospect_id='${MACHINE_PROSPECT}' and actor_kind='system' and actor_id is null`,
    'c1',
    'c1_admin',
  ).trim() === '7',
  `prospect/evidence/task writes, prospect/task updates (including assignment), and spoof test; activity rows=${must(
    `select count(*) from public.growth_activity where prospect_id='${MACHINE_PROSPECT}'`,
    'c1',
    'c1_admin',
  ).trim()}`,
);

const idReads = [
  run(maintenanceContext, `select id from public.growth_prospects where id='${MACHINE_PROSPECT}'`),
  run(maintenanceContext, `select id from public.growth_evidence where id='${EVIDENCE_ID}'`),
  run(maintenanceContext, `select id from public.growth_tasks where id='${TASK_ID}'`),
];
check(
  'maintenance can read only the granted IDs under RLS',
  idReads.every((result) => result.ok),
  idReads.map((result) => (result.ok ? result.out : result.err)).join('; '),
);
const dataRead = run(
  maintenanceContext,
  `select name from public.growth_prospects where id='${MACHINE_PROSPECT}'`,
  { commit: false },
);
check(
  'maintenance cannot read prospect payload',
  !dataRead.ok,
  dataRead.ok ? `unexpected result=${dataRead.out}` : dataRead.err,
);
const authRead = run(maintenanceContext, `select id from auth.users limit 1`);
check(
  'maintenance has no direct auth-schema access',
  !authRead.ok,
  authRead.ok ? `unexpected result=${authRead.out}` : authRead.err,
);
const ledgerRead = run(maintenanceContext, `select id from public.growth_activity limit 1`);
check(
  'maintenance cannot read the audit ledger directly',
  !ledgerRead.ok,
  ledgerRead.ok ? `unexpected result=${ledgerRead.out}` : ledgerRead.err,
);
const ledgerWrite = run(
  maintenanceContext,
  `insert into public.growth_activity(prospect_id,actor_id,actor_kind,event,detail)
   values ('${MACHINE_PROSPECT}',null,'system','updated','direct') returning id`,
  { commit: false },
);
check(
  'maintenance cannot write the audit ledger directly',
  !ledgerWrite.ok,
  ledgerWrite.ok ? `unexpected result=${ledgerWrite.out}` : ledgerWrite.err,
);

// Test the alternate pooler/SET ROLE path as a superuser session, after the D1 invariant check.
const setRoleWrite = run(
  { role: 'growth_maintenance', sub: OWNER, user: 'c1_admin' },
  `insert into public.growth_prospects(name) values ('C1 set-role machine') returning id`,
  { commit: true },
);
check(
  'SET ROLE maintenance path records a system event despite a JWT claim',
  setRoleWrite.ok,
  setRoleWrite.ok ? setRoleWrite.out : setRoleWrite.err,
);
check(
  'SET ROLE path audit is system/null',
  must(
    `select count(*) from public.growth_activity a join public.growth_prospects p on p.id=a.prospect_id
      where p.name='C1 set-role machine' and a.actor_kind='system' and a.actor_id is null`,
    'c1',
    'c1_admin',
  ).trim() === '1',
);

// Human actor rows can be inserted before an auth.users placeholder in one transaction, but a
// later auth.users delete remains blocked rather than silently changing a user into a system actor.
const deferred = (() => {
  try {
    must(
      `begin;
       insert into public.growth_activity(prospect_id,actor_id,actor_kind,event,detail)
       values ('${MACHINE_PROSPECT}','${GHOST}','user','updated','deferred FK test');
       insert into auth.users(id,email,email_confirmed_at)
       values ('${GHOST}','ghost@kerifem.invalid',null);
       commit;`,
      'c1',
      'c1_admin',
    );
    return { ok: true, err: '' };
  } catch (error) {
    return {
      ok: false,
      err:
        String(error.stderr || error.message)
          .split('\n')
          .find((line) => line.startsWith('ERROR')) || '',
    };
  }
})();
check(
  'deferred FK permits actor placeholder later in the same transaction',
  deferred.ok,
  deferred.err,
);
const deleteUserError = expectError(
  { role: null, sub: '', user: 'c1_admin' },
  `delete from auth.users where id='${GHOST}'`,
  { commit: true },
);
check(
  'NO ACTION preserves historical user identity on auth.users delete',
  !!deleteUserError,
  deleteUserError || 'delete unexpectedly succeeded',
);

const fk = must(
  `select condeferrable::text||':'||condeferred::text||':'||confdeltype::text
     from pg_catalog.pg_constraint
    where conname='growth_activity_actor_id_fkey'
      and conrelid='public.growth_activity'::regclass`,
).trim();
check('actor FK is initially deferred with ON DELETE NO ACTION', fk === 'true:true:a', fk);

const badUserShape = expectError(
  { role: null, sub: '', user: 'c1_admin' },
  `insert into public.growth_activity(prospect_id,actor_id,actor_kind,event,detail)
   values ('${MACHINE_PROSPECT}',null,'user','updated','bad-shape')`,
);
const badSystemShape = expectError(
  { role: null, sub: '', user: 'c1_admin' },
  `insert into public.growth_activity(prospect_id,actor_id,actor_kind,event,detail)
   values ('${MACHINE_PROSPECT}','${OWNER}','system','updated','bad-shape')`,
);
check(
  'actor shape rejects user/null and system/user-id mismatches',
  !!badUserShape && !!badSystemShape,
  `${badUserShape || 'user/null accepted'}; ${badSystemShape || 'system/user-id accepted'}`,
);

// BYPASSRLS alone must not restore table access. Temporarily enable a local trust login for the
// test, then return service_role to NOLOGIN before the cluster is discarded.
must('alter role service_role login');
const serviceDenied = (() => {
  try {
    must('select * from public.growth_prospects limit 1', 'c1', 'service_role');
    return { ok: false, err: 'SELECT unexpectedly succeeded' };
  } catch (error) {
    return {
      ok: true,
      err:
        String(error.stderr || error.message)
          .split('\n')
          .find((line) => line.startsWith('ERROR')) || '',
    };
  }
})();
check('service_role remains grantless despite BYPASSRLS', serviceDenied.ok, serviceDenied.err);
must('alter role service_role nologin');

const grants = must(
  `select count(*) from information_schema.role_table_grants
    where table_schema='public' and table_name in
      ('growth_prospects','growth_activity','growth_evidence','growth_tasks')
      and grantee='service_role'`,
).trim();
const columnGrants = must(
  `select count(*) from information_schema.column_privileges
    where table_schema='public' and table_name in
      ('growth_prospects','growth_activity','growth_evidence','growth_tasks')
      and grantee='service_role'`,
).trim();
check(
  'service_role has zero direct table and column grants on all four C1 tables',
  grants === '0' && columnGrants === '0',
  `table=${grants}, column=${columnGrants}`,
);

const triggers = must(
  `select count(*) from pg_catalog.pg_trigger t
     join pg_catalog.pg_class c on c.oid=t.tgrelid
     join pg_catalog.pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and not t.tgisinternal and t.tgenabled in ('O','A')
      and ((c.relname='growth_prospects' and t.tgname in ('growth_prospect_audit','growth_prospect_touch'))
        or (c.relname='growth_evidence' and t.tgname='growth_evidence_audit')
        or (c.relname='growth_tasks' and t.tgname in ('growth_tasks_audit','growth_tasks_touch','growth_task_assignment_audit')))`,
).trim();
check(
  'six C1 audit/touch/assignment triggers remain installed and enabled',
  triggers === '6',
  `${triggers} triggers`,
);

const failures = results.filter((result) => !result.ok);
console.log(
  `\n== C1 APPLIED MIGRATION: ${results.length - failures.length} passed, ${failures.length} failed`,
);
console.log(
  `== PostgreSQL ${must('show server_version').trim()}; local-only test cluster discarded on exit`,
);
process.exitCode = failures.length === 0 ? 0 : 1;
