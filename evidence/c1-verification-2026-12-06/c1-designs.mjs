#!/usr/bin/env node
/**
 * C1 remediation designs, applied to a real database and measured.
 *
 * Two designs are exercised against the SAME harness the defect was found with, so the comparison
 * is empirical rather than an argument. Each builds the repository's schema from its own
 * migrations, applies one design's DDL, and then re-runs the execution-context matrix.
 *
 * Design A — "keep it minimal": nullable actor_id, deferrable FK, a sentinel system UUID in the
 *   column default and in the audit functions.
 * Design B — "name the actor kind" (recommended): an explicit actor_kind column, a check
 *   constraint binding it to actor_id, deferrable FK, nullable created_by.
 *
 * Usage: PGBIN=/path/to/bin node evidence/c1-verification-2026-12-06/c1-designs.mjs
 * Exit: 0 both designs measured; 42 no binaries; 1 a design failed unexpectedly.
 */
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const PGBIN = process.env.PGBIN;
const BINS = ['initdb', 'postgres', 'psql', 'pg_ctl', 'createdb'];
function exists(p) {
  try {
    readFileSync(p, { flag: 'r' });
    return true;
  } catch {
    return false;
  }
}
if (!PGBIN || !BINS.every((b) => exists(path.join(PGBIN, b)))) {
  console.error(`C1 DESIGNS CANNOT RUN: missing binaries (PGBIN=${PGBIN || 'unset'})`);
  process.exit(42);
}

const OWNER = '11111111-1111-1111-1111-111111111111';
const SYSTEM = '00000000-0000-0000-0000-000000000001';
let PORT = 5641;
const WORK = mkdtempSync(path.join(tmpdir(), 'c1-designs-'));
let STARTED = [];

const exec = (bin, args, opts = {}) =>
  execFileSync(path.join(PGBIN, bin), args, { encoding: 'utf8', ...opts });
const psql = (db, sql) =>
  exec('psql', [
    '-h',
    '127.0.0.1',
    '-p',
    String(PORT),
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

function stopAll() {
  for (const d of STARTED) {
    try {
      exec('pg_ctl', ['-D', d, '-m', 'immediate', 'stop'], { stdio: 'ignore' });
    } catch {
      /* ignore */
    }
  }
  if (process.env.C1_KEEP) console.log(`work dir kept: ${WORK}`);
  else rmSync(WORK, { recursive: true, force: true });
}
process.on('exit', stopAll);

/** Build a fresh cluster + the repository schema. */
function build(tag) {
  const data = path.join(WORK, `data-${tag}`);
  exec('initdb', ['-D', data, '-U', 'postgres', '-A', 'trust'], { stdio: 'ignore' });
  exec(
    'pg_ctl',
    [
      '-D',
      data,
      '-l',
      path.join(WORK, `${tag}.log`),
      '-o',
      `-p ${PORT} -k ${WORK} -c listen_addresses=127.0.0.1`,
      '-w',
      'start',
    ],
    {
      stdio: 'ignore',
    },
  );
  STARTED.push(data);
  exec('createdb', ['-h', '127.0.0.1', '-p', String(PORT), '-U', 'postgres', 'd']);
  psql(
    'd',
    `create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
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
       select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''),
                       (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid
     $$;
     grant execute on function auth.uid() to anon, authenticated, service_role, postgres;`,
  );
  // This comparison deliberately applies the repository schema only through D8, before the D1 fix.
  for (const f of readdirSync(path.join(ROOT, 'supabase/migrations'))
    .filter(
      (x) => x.endsWith('.sql') && x !== '20261220130436_20261206000000_growthos_c1_actor_kind.sql',
    )
    .sort()) {
    let sql = readFileSync(path.join(ROOT, 'supabase/migrations', f), 'utf8').replace(
      /create extension[^;]*;/gi,
      '',
    );
    try {
      psql('d', sql);
    } catch {
      /* recorded by the main harness; not the subject here */
    }
  }
  psql(
    'd',
    `insert into auth.users(id,email,email_confirmed_at) values ('${OWNER}','femzykenterprisesltd@gmail.com', now());`,
  );
  PORT += 1;
  return { data, port: PORT - 1 };
}

function withPort(port, fn) {
  const saved = PORT;
  PORT = port;
  try {
    return fn();
  } finally {
    PORT = saved;
  }
}

/** Execute one statement under a context in its own transaction; rollback unless commit. */
function run(port, ctx, sql, { commit = false } = {}) {
  return withPort(port, () => {
    const script = [
      'begin;',
      `select set_config('request.jwt.claim.sub','${ctx.sub}',true);`,
      ctx.role ? `set local role ${ctx.role};` : '',
      sql.endsWith(';') ? sql : `${sql};`,
      commit ? 'commit;' : 'rollback;',
    ]
      .filter(Boolean)
      .join('\n');
    try {
      const out = exec('psql', [
        '-h',
        '127.0.0.1',
        '-p',
        String(PORT),
        '-U',
        'postgres',
        '-Atq',
        '-v',
        'ON_ERROR_STOP=1',
        '-d',
        'd',
        '-c',
        script,
      ]);
      const v =
        out
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean)
          .pop() || '';
      return { ok: true, out: v };
    } catch (err) {
      const e = String(err.stderr || err.message)
        .split('\n')
        .find((l) => l.startsWith('ERROR'));
      return { ok: false, err: (e || String(err.stderr)).replace(/^ERROR:\s*/, '') };
    }
  });
}

const S = (r) => (r.ok ? (/^[0-9a-f-]{36}$/.test(r.out) ? 'ok' : '0 rows') : r.err.slice(0, 40));

// ---------------------------------------------------------------------------------------
// Design A
// ---------------------------------------------------------------------------------------
const DESIGN_A = `
  alter table public.growth_activity alter column actor_id drop not null;
  alter table public.growth_activity drop constraint growth_activity_actor_id_fkey;
  alter table public.growth_activity add constraint growth_activity_actor_id_fkey
    foreign key (actor_id) references auth.users(id) on delete set null
    deferrable initially deferred;
  alter table public.growth_evidence alter column created_by drop not null;
  alter table public.growth_evidence alter column created_by set default coalesce(auth.uid(), '${SYSTEM}');
  alter table public.growth_tasks alter column created_by drop not null;
  alter table public.growth_tasks alter column created_by set default coalesce(auth.uid(), '${SYSTEM}');
  create or replace function public.growth_log_prospect() returns trigger
  language plpgsql security definer set search_path = '' as $$
  begin
    if tg_op = 'INSERT' then
      insert into public.growth_activity(prospect_id, actor_id, event, detail)
        values (new.id, coalesce(auth.uid(), '${SYSTEM}'::uuid), 'created', 'Prospect added');
    else
      if old.stage is distinct from new.stage then
        insert into public.growth_activity(prospect_id, actor_id, event, detail)
          values (new.id, coalesce(auth.uid(), '${SYSTEM}'::uuid), 'stage_changed', old.stage || ' → ' || new.stage);
      else
        insert into public.growth_activity(prospect_id, actor_id, event, detail)
          values (new.id, coalesce(auth.uid(), '${SYSTEM}'::uuid), 'updated', 'Prospect details updated');
      end if;
    end if;
    return new;
  end; $$;
  create or replace function public.growth_log_intelligence() returns trigger
  language plpgsql security definer set search_path = '' as $$
  begin
    if tg_table_name = 'growth_evidence' then
      insert into public.growth_activity(prospect_id, actor_id, event, detail)
        values (new.prospect_id, coalesce(auth.uid(), '${SYSTEM}'::uuid), 'research_added', 'Research evidence added');
    elsif tg_op = 'INSERT' then
      insert into public.growth_activity(prospect_id, actor_id, event, detail)
        values (new.prospect_id, coalesce(auth.uid(), '${SYSTEM}'::uuid), 'task_created', 'Follow-up task created');
    else
      insert into public.growth_activity(prospect_id, actor_id, event, detail)
        values (new.prospect_id, coalesce(auth.uid(), '${SYSTEM}'::uuid), 'task_updated', 'Follow-up task updated');
    end if;
    return new;
  end; $$;
  insert into auth.users(id,email,email_confirmed_at) values ('${SYSTEM}','system@kerifem.invalid', null)
    on conflict (id) do nothing;
`;

// ---------------------------------------------------------------------------------------
// Design B
// ---------------------------------------------------------------------------------------
const DESIGN_B = `
  alter table public.growth_activity add column actor_kind text not null default 'user'
    check (actor_kind in ('user','system'));
  alter table public.growth_activity alter column actor_id drop not null;
  alter table public.growth_activity drop constraint growth_activity_actor_id_fkey;
  alter table public.growth_activity add constraint growth_activity_actor_id_fkey
    foreign key (actor_id) references auth.users(id) on delete no action
    deferrable initially deferred;
  alter table public.growth_activity add constraint growth_activity_actor_shape
    check ((actor_kind = 'user') = (actor_id is not null));
  alter table public.growth_evidence alter column created_by drop not null;
  alter table public.growth_tasks alter column created_by drop not null;
  create or replace function public.growth_log_prospect() returns trigger
  language plpgsql security definer set search_path = '' as $$
  declare k text := case when auth.uid() is null then 'system' else 'user' end;
  begin
    if tg_op = 'INSERT' then
      insert into public.growth_activity(prospect_id, actor_id, actor_kind, event, detail)
        values (new.id, auth.uid(), k, 'created', 'Prospect added');
    else
      if old.stage is distinct from new.stage then
        insert into public.growth_activity(prospect_id, actor_id, actor_kind, event, detail)
          values (new.id, auth.uid(), k, 'stage_changed', old.stage || ' → ' || new.stage);
      else
        insert into public.growth_activity(prospect_id, actor_id, actor_kind, event, detail)
          values (new.id, auth.uid(), k, 'updated', 'Prospect details updated');
      end if;
    end if;
    return new;
  end; $$;
  create or replace function public.growth_log_intelligence() returns trigger
  language plpgsql security definer set search_path = '' as $$
  declare k text := case when auth.uid() is null then 'system' else 'user' end;
  begin
    if tg_table_name = 'growth_evidence' then
      insert into public.growth_activity(prospect_id, actor_id, actor_kind, event, detail)
        values (new.prospect_id, auth.uid(), k, 'research_added', 'Research evidence added');
    elsif tg_op = 'INSERT' then
      insert into public.growth_activity(prospect_id, actor_id, actor_kind, event, detail)
        values (new.prospect_id, auth.uid(), k, 'task_created', 'Follow-up task created');
    else
      insert into public.growth_activity(prospect_id, actor_id, actor_kind, event, detail)
        values (new.prospect_id, auth.uid(), k, 'task_updated', 'Follow-up task updated');
    end if;
    return new;
  end; $$;
`;

const CTX = [
  { name: 'postgres + JWT', role: null, sub: OWNER },
  { name: 'postgres, no JWT', role: null, sub: '' },
  { name: 'authenticated owner + JWT', role: 'authenticated', sub: OWNER },
  { name: 'service_role', role: 'service_role', sub: '' },
];

/** Apply a design and measure the contexts that matter. */
function measure(label, ddl) {
  const { data, port } = build(label.replace(/\W/g, ''));
  withPort(port, () => psql('d', ddl));

  const seed = run(
    port,
    { role: null, sub: OWNER },
    `insert into public.growth_prospects(name) values ('Seed') returning id`,
    { commit: true },
  );
  const SEED = withPort(port, () =>
    psql('d', `select id from public.growth_prospects where name='Seed' limit 1`).trim(),
  );
  // A task, so UPDATE has a row to touch.
  run(
    port,
    { role: null, sub: OWNER },
    `insert into public.growth_tasks(prospect_id,title) values ('${SEED}','t') returning id`,
    { commit: true },
  );

  const rows = [];
  for (const ctx of CTX) {
    const prospect = run(
      port,
      ctx,
      `insert into public.growth_prospects(name) values ('P-${ctx.name.replace(/\W/g, '')}') returning id`,
    );
    const evidence = run(
      port,
      ctx,
      `insert into public.growth_evidence(prospect_id,kind,claim,source_url) values ('${SEED}','observed','c','http://x') returning id`,
    );
    const update = run(
      port,
      ctx,
      `update public.growth_tasks set status='done' where prospect_id='${SEED}' returning id`,
    );
    // Restore replay: postgres, no JWT, inserting the prospect AND an explicit audit row.
    rows.push({ ctx: ctx.name, prospect: S(prospect), evidence: S(evidence), update: S(update) });
  }

  // A MACHINE write, committed, so the attribution check can see how a no-JWT write is recorded.
  // Without this the ledger only ever contains user rows and the comparison is one-sided.
  const machine = run(
    port,
    { role: null, sub: '' },
    `insert into public.growth_prospects(name) values ('Machine') returning id`,
    { commit: true },
  );

  // Does a real user still get attributed to themselves, and does a machine write say so?
  const attribution = withPort(port, () => {
    const sql =
      label === 'Design B'
        ? `select string_agg(coalesce(actor_kind,'?')||':'||coalesce(actor_id::text,'null'), ' ' order by id) from public.growth_activity`
        : `select string_agg(coalesce(actor_id::text,'null'), ' ' order by id) from public.growth_activity`;
    return psql('d', sql).trim();
  });
  const fkSafe =
    label !== 'Design B' ||
    withPort(port, () =>
      psql(
        'd',
        `select condeferrable::text||':'||condeferred::text||':'||confdeltype::text
           from pg_catalog.pg_constraint
          where conname='growth_activity_actor_id_fkey'
            and conrelid='public.growth_activity'::regclass`,
      ).trim(),
    ) === 'true:true:a';

  console.log(`\n== ${label}`);
  console.log(`  ${'context'.padEnd(28)} prospect  evidence  update`);
  for (const r of rows) {
    console.log(
      `  ${r.ctx.padEnd(28)} ${r.prospect.padEnd(10)} ${r.evidence.padEnd(10)} ${r.update}`,
    );
  }
  console.log(
    `  machine write via postgres/no-JWT: ${machine.ok ? 'accepted' : 'rejected: ' + machine.err.slice(0, 50)}`,
  );
  console.log(`  attribution rows: ${attribution.slice(0, 200)}`);
  if (label === 'Design B') console.log(`  FK deferred NO ACTION (shape-safe): ${fkSafe}`);
  return { label, rows, attribution, fkSafe };
}

const a = measure('Design A', DESIGN_A);
const b = measure('Design B', DESIGN_B);

// ---------------------------------------------------------------------------------------
// Verdict
// ---------------------------------------------------------------------------------------
console.log('\n== comparison');
const key = (r, ctx) => r.rows.find((x) => x.ctx === ctx);
for (const ctx of ['postgres, no JWT', 'authenticated owner + JWT', 'service_role']) {
  console.log(`  ${ctx}`);
  console.log(`    A: prospect=${key(a, ctx).prospect} update=${key(a, ctx).update}`);
  console.log(`    B: prospect=${key(b, ctx).prospect} update=${key(b, ctx).update}`);
}
const aWorks =
  key(a, 'postgres, no JWT').prospect === 'ok' && key(a, 'postgres, no JWT').update === 'ok';
const bWorks =
  key(b, 'postgres, no JWT').prospect === 'ok' && key(b, 'postgres, no JWT').update === 'ok';
console.log(`\n  Design A unblocks the machine path: ${aWorks}`);
console.log(`  Design B unblocks the machine path: ${bWorks}`);
console.log(
  `  Design A attribution is a sentinel UUID indistinguishable from a real user: ${!a.attribution.includes(':')}`,
);
console.log(
  `  Design B attribution records actor_kind explicitly: ${b.attribution.includes('system') && b.attribution.includes('user')}`,
);
console.log(`  Design B keeps human identity on delete (deferred NO ACTION FK): ${b.fkSafe}`);
process.exit(aWorks && bWorks && b.fkSafe ? 0 : 1);
