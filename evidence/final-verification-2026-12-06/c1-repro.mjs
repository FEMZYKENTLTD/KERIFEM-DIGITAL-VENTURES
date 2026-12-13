/**
 * Isolated reproduction of the audit-trigger defect (C1).
 *
 * Builds the production schema from the repository's own migrations, then exercises
 * growth_prospects / growth_evidence / growth_tasks under EVERY execution context that
 * production can actually reach. The point is not to re-confirm the service-role failure we
 * already knew about — it is to find out which contexts SUCCEED, because a defect that only
 * affects one context is a different (and smaller) defect than one that affects all of them.
 *
 * Run: node .c1-repro.mjs
 */
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

const MIGRATIONS = 'supabase/migrations';
const results = [];
const record = (ctx, table, op, outcome, detail = '') =>
  results.push({ ctx, table, op, outcome, detail });

// ---------------------------------------------------------------------------------------
// Schema: build from the same migrations production was built from.
// ---------------------------------------------------------------------------------------
const db = await new PGlite();

// Minimal auth shim: production's auth schema is Supabase's, and auth.uid() is the only part
// the triggers touch. Reproduced exactly from pg_get_functiondef on the live project.
await db.exec(`
  do $$ begin
    if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
    if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
    if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if;
  end $$;
  create schema if not exists auth;
  create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz);
  create or replace function auth.uid() returns uuid
  language sql stable as $$
    select coalesce(
      nullif(current_setting('request.jwt.claim.sub', true), ''),
      (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
    )::uuid
  $$;
`);

const files = readdirSync(MIGRATIONS)
  .filter((f) => f.endsWith('.sql'))
  .sort();
const skipped = [];
await db.exec('begin');
for (const f of files) {
  let sql = readFileSync(path.join(MIGRATIONS, f), 'utf8');
  // PGlite lacks Supabase-only extensions, storage and vault. Strip those statements and
  // record the file, so the reproduction is honest about what it did not build.
  sql = sql.replace(/create extension[^;]*;/gi, '');
  // Migrations carry their own begin;/commit;. An outer transaction plus those would nest, so
  // each file runs inside a savepoint and a failure rolls back only that file.
  sql = sql.replace(/^\s*begin\s*;/i, '').replace(/commit\s*;\s*$/i, '');
  await db.exec('savepoint m');
  try {
    await db.exec(sql);
    await db.exec('release savepoint m');
  } catch (err) {
    const msg = String(err.message || err).split('\n')[0];
    try {
      await db.exec('rollback to savepoint m');
    } catch {
      await db.exec('rollback; begin');
    }
    skipped.push(`${f}: ${msg.slice(0, 100)}`);
  }
}
await db.exec('commit');

const present = await db.query(`
  select c.relname, c.relrowsecurity as rls
    from pg_class c join pg_namespace n on n.oid=c.relnamespace
   where n.nspname='public'
     and c.relname in ('growth_prospects','growth_evidence','growth_tasks','growth_activity')
   order by c.relname
`);
const triggers = await db.query(`
  select c.relname as tbl, t.tgname, t.tgenabled
    from pg_trigger t join pg_class c on c.oid=t.tgrelid
    join pg_namespace n on n.oid=c.relnamespace
   where n.nspname='public' and not t.tgisinternal
     and c.relname in ('growth_prospects','growth_evidence','growth_tasks')
   order by c.relname, t.tgname
`);

console.log('=== schema built from repository migrations');
console.log('tables:', present.rows.map((r) => `${r.relname}(rls=${r.rls})`).join(' '));
console.log('triggers:', triggers.rows.map((r) => `${r.tbl}.${r.tgname}=${r.tgenabled}`).join(' '));
if (skipped.length) console.log('skipped statements:', skipped.length, skipped[0]);

// Roles as they exist in production.
const roles = await db.query(
  `select rolname from pg_roles where rolname in ('anon','authenticated','service_role')`,
);
console.log('roles present:', roles.rows.map((r) => r.rolname).join(', ') || '(none — creating)');

// ---------------------------------------------------------------------------------------
// Fixtures: a real user, because growth_activity.actor_id has an FK to auth.users.
// ---------------------------------------------------------------------------------------
const OWNER = '11111111-1111-1111-1111-111111111111';
await db.exec(`
  insert into auth.users(id,email) values ('${OWNER}','owner@example.test');
`);

// growth_prospects requires stage/name check constraints; build minimal valid rows.
const newProspect = (name) =>
  `insert into public.growth_prospects(name) values ('${name}') returning id`;

// ---------------------------------------------------------------------------------------
// Context harness.
//
// Each context sets BOTH the role and the JWT GUCs, because that is the pair that decides the
// outcome. Crucially: `set role` does NOT touch request.jwt.claim.sub, so "service-role session
// with a user JWT present" is a real, reachable state — it is what happens when a request is
// made with a user's access token but the client uses the service key.
// ---------------------------------------------------------------------------------------
async function context(name, { role = null, jwtSub = undefined, bypassRls = null, fn }) {
  await db.exec('begin');
  try {
    if (jwtSub === undefined) {
      await db.exec(`select set_config('request.jwt.claim.sub','',true)`);
    } else if (jwtSub === null) {
      await db.exec(`select set_config('request.jwt.claim.sub','',true)`);
    } else {
      await db.exec(`select set_config('request.jwt.claim.sub','${jwtSub}',true)`);
    }
    if (role) await db.exec(`set local role ${role}`);
    if (bypassRls !== null) await db.exec(`set local row_security = ${bypassRls}`);
    await fn();
    await db.exec('rollback');
  } catch (err) {
    try {
      await db.exec('rollback');
    } catch {}
    throw err;
  }
}

async function attempt(ctx, table, op, sql) {
  try {
    await db.exec('begin');
    // order matters: role first, then bypass toggle, then the statement
    if (ctx.role) await db.exec(`set local role ${ctx.role}`);
    if (ctx.bypass !== undefined) await db.exec(`set local row_security = ${ctx.bypass}`);
    await db.exec(`select set_config('request.jwt.claim.sub','${ctx.sub ?? ''}',true)`);
    await db.exec(sql);
    await db.exec('rollback');
    record(ctx.name, table, op, 'OK');
  } catch (err) {
    try {
      await db.exec('rollback');
    } catch {}
    const msg = String(err.message || err).split('\n')[0];
    record(ctx.name, table, op, 'FAIL', msg.slice(0, 110));
  }
}

const CONTEXTS = [
  // Supabase's postgres role with no JWT — a migration, a script, or SQL editor without claims
  { name: 'postgres, no JWT', role: null, sub: '' },
  // Supabase's postgres role WITH a JWT present (e.g. SQL run under a user's claims)
  { name: 'postgres, JWT sub set', role: null, sub: OWNER },
  // service_role: bypasses RLS, but has no JWT sub of its own
  { name: 'service_role, no JWT', role: 'service_role', sub: '', bypass: 'off' },
  // service_role acting for a user — the realistic client-side service-key-with-user case
  { name: 'service_role, JWT sub set', role: 'service_role', sub: OWNER, bypass: 'off' },
  // authenticated owner through RLS, the UI path
  { name: 'authenticated, JWT sub set', role: 'authenticated', sub: OWNER, bypass: 'off' },
  // authenticated with no JWT — postgREST would not normally send this, but it is reachable
  { name: 'authenticated, no JWT', role: 'authenticated', sub: '', bypass: 'off' },
];

// Seed one prospect as postgres with a JWT so the audit trigger succeeds and later tests have
// a target row. If this fails, the whole premise is wrong and we must know immediately.
let seedId = null;
{
  await db.exec('begin');
  await db.exec(`select set_config('request.jwt.claim.sub','${OWNER}',true)`);
  const r = await db.query(newProspect('Seed Prospect'));
  seedId = r.rows[0].id;
  await db.exec('commit');
}
record('seed (postgres + JWT)', 'growth_prospects', 'INSERT', 'OK', `id=${seedId.slice(0, 8)}…`);

// Confirm the seed really produced an audit row — otherwise "OK" means the trigger did nothing.
{
  const c = await db.query('select count(*)::int as n from public.growth_activity');
  record(
    'seed (postgres + JWT)',
    'growth_activity',
    'audit row written',
    c.rows[0].n > 0 ? 'OK' : 'FAIL',
    `rows=${c.rows[0].n}`,
  );
}

// ---------------------------------------------------------------------------------------
// The matrix.
// ---------------------------------------------------------------------------------------
let n = 0;
for (const ctx of CONTEXTS) {
  n += 1;
  await attempt(
    ctx,
    'growth_prospects',
    'INSERT',
    newProspect(`P-${n}-${ctx.name.replace(/[^a-z]/gi, '')}`),
  );
}

// Evidence
for (const ctx of CONTEXTS) {
  n += 1;
  await attempt(
    ctx,
    'growth_evidence',
    'INSERT',
    `insert into public.growth_evidence(prospect_id, kind, claim, created_by) values ('${seedId}','fact','c','${ctx.sub || 'null'}')`,
  );
}

// Tasks
for (const ctx of CONTEXTS) {
  n += 1;
  await attempt(
    ctx,
    'growth_tasks',
    'INSERT',
    `insert into public.growth_tasks(prospect_id, title, created_by) values ('${seedId}','T-${n}','${ctx.sub || 'null'}')`,
  );
}

// UPDATE on prospects (AFTER INSERT OR UPDATE) and on tasks
for (const ctx of CONTEXTS) {
  await attempt(
    ctx,
    'growth_prospects',
    'UPDATE',
    `update public.growth_prospects set notes='x' where id='${seedId}'`,
  );
}

// growth_activity insert directly (no trigger involved) — isolates whether the TABLE or the
// TRIGGER is the problem.
for (const ctx of CONTEXTS) {
  await attempt(
    ctx,
    'growth_activity',
    'INSERT (direct)',
    `insert into public.growth_activity(prospect_id, actor_id, event, detail)
     values ('${seedId}', ${ctx.sub ? `'${ctx.sub}'` : 'null'}, 'updated', 'direct')`,
  );
}

// ---------------------------------------------------------------------------------------
// DECISIVE: a valid actor IS available (JWT set), and the actor row does NOT yet exist.
//
// This is the restore ordering question, isolated from the NULL-uid question. If this fails
// while the JWT-set cases above succeed, then the audit trigger's foreign key is NOT
// satisfiable within a single statement and a restore cannot succeed no matter how the actor
// is supplied.
// ---------------------------------------------------------------------------------------
{
  const GHOST = '22222222-2222-2222-2222-222222222222';
  for (const [label, table, sql] of [
    [
      'growth_prospects',
      'growth_prospects',
      `insert into public.growth_prospects(name) values ('Ghost Actor Prospect')`,
    ],
    [
      'growth_evidence',
      'growth_evidence',
      `insert into public.growth_evidence(prospect_id, kind, claim, created_by) values ('${seedId}','fact','c','${GHOST}')`,
    ],
    [
      'growth_tasks',
      'growth_tasks',
      `insert into public.growth_tasks(prospect_id, title, created_by) values ('${seedId}','ghost','${GHOST}')`,
    ],
  ]) {
    await db.exec('begin');
    try {
      await db.exec(`select set_config('request.jwt.claim.sub','${GHOST}',true)`);
      await db.exec(sql);
      await db.exec('rollback');
      record(
        'postgres + JWT for a MISSING user',
        table,
        'INSERT',
        'OK',
        'unexpected: FK should have failed',
      );
    } catch (err) {
      try {
        await db.exec('rollback');
      } catch {}
      record(
        'postgres + JWT for a MISSING user',
        table,
        'INSERT',
        'FAIL',
        String(err.message || err)
          .split('\n')[0]
          .slice(0, 120),
      );
    }
  }
}

// ---------------------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------------------
const pad = (s, w) => String(s).padEnd(w);
console.log('\n=== EXECUTION-CONTEXT MATRIX');
const byCtx = new Map();
for (const r of results) {
  if (!byCtx.has(r.ctx)) byCtx.set(r.ctx, []);
  byCtx.get(r.ctx).push(r);
}
for (const [ctx, rows] of byCtx) {
  console.log(`\n${ctx}`);
  for (const r of rows) {
    const mark = r.outcome === 'OK' ? 'ok  ' : 'FAIL';
    console.log(`  ${mark} ${pad(r.table + ' ' + r.op, 34)} ${r.detail}`);
  }
}

const failures = results.filter((r) => r.outcome === 'FAIL');
console.log(`\n${results.length - failures.length}/${results.length} operations succeeded`);
console.log('\n=== distinct failure reasons');
const reasons = new Map();
for (const f of failures) reasons.set(f.detail, (reasons.get(f.detail) || 0) + 1);
for (const [reason, count] of reasons) console.log(`  x${count}  ${reason}`);

await db.close();
