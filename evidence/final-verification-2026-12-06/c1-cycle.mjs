/**
 * Does the replay genuinely handle the growth_projects/opportunities/proposals cycle?
 *
 * The replay helper detects the cycle and logs it, then relies on the constraints being
 * deferrable:
 *
 *     "...reports the cycle and relies on those constraints being deferrable initially deferred"
 *
 * On the live project those three FKs are `condeferrable = false`. If that is true, the reliance
 * is false and a restore only survives because no fixture ever populates the cycle.
 *
 * This test decides it by populating the cycle and attempting a restore in every possible order.
 *
 * Run: node .c1-cycle.mjs
 */
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

const MIGRATIONS = 'supabase/migrations';

const build = async () => {
  const db = await new PGlite();
  await db.exec(`
    create schema if not exists auth;
    create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz);
    create or replace function auth.uid() returns uuid language sql stable as $$
      select coalesce(
        nullif(current_setting('request.jwt.claim.sub', true), ''),
        (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid $$;
    do $$ begin
      if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
      if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
      if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if;
    end $$;
  `);
  await db.exec('begin');
  for (const f of readdirSync(MIGRATIONS)
    .filter((x) => x.endsWith('.sql'))
    .sort()) {
    let sql = readFileSync(path.join(MIGRATIONS, f), 'utf8');
    sql = sql
      .replace(/create extension[^;]*;/gi, '')
      .replace(/^\s*begin\s*;/i, '')
      .replace(/commit\s*;\s*$/i, '');
    await db.exec('savepoint m');
    try {
      await db.exec(sql);
      await db.exec('release savepoint m');
    } catch {
      try {
        await db.exec('rollback to savepoint m');
      } catch {
        await db.exec('rollback; begin');
      }
    }
  }
  await db.exec('commit');
  return db;
};

const db = await build();

// What are the actual deferrability settings?
const fks = await db.query(`
  select conname, condeferrable, condeferred
    from pg_constraint
   where conname in ('growth_projects_opportunity_id_fkey',
                     'growth_projects_proposal_id_fkey',
                     'growth_proposals_opportunity_id_fkey')
   order by conname`);
console.log('=== cycle constraints, as built from the repository migrations');
for (const r of fks.rows)
  console.log(`  ${r.conname}: deferrable=${r.condeferrable} deferred=${r.condeferred}`);

const anyDeferrable = fks.rows.some((r) => r.condeferrable);
console.log(`\nany cycle constraint deferrable? ${anyDeferrable}`);

// ---------------------------------------------------------------------------------------
// Populate the cycle: p -> o, p -> pr, pr -> o. Build it by creating o first with nulls,
// then p referencing o, then pr referencing o and p referencing pr.
// ---------------------------------------------------------------------------------------
const OWNER = '11111111-1111-1111-1111-111111111111';
const O = 'aaaaaaaa-0000-0000-0000-000000000001';
const P = 'bbbbbbbb-0000-0000-0000-000000000001';
const PR = 'cccccccc-0000-0000-0000-000000000001';

let populated = true;
try {
  await db.exec('begin');
  // nullable columns first
  // growth_opportunities requires prospect_id; create a prospect first (needs a valid actor).
  await db.exec(`select set_config('request.jwt.claim.sub','${OWNER}',true)`);
  await db.exec(`insert into auth.users(id,email) values ('${OWNER}','o@e.test')`);
  await db.exec(
    `insert into public.growth_prospects(id,name) values ('dddddddd-0000-0000-0000-000000000001','CY')`,
  );
  await db.exec(
    `insert into public.growth_opportunities(id, prospect_id, name) values ('${O}','dddddddd-0000-0000-0000-000000000001','Opp')`,
  );
  await db.exec(
    `insert into public.growth_projects(id, name, opportunity_id) values ('${P}','Proj','${O}')`,
  );
  await db.exec(
    `insert into public.growth_proposals(id, prospect_id, opportunity_id, title) values ('${PR}','dddddddd-0000-0000-0000-000000000001','${O}','Prop')`,
  );
  await db.exec(`update public.growth_projects set proposal_id='${PR}' where id='${P}'`);
  await db.exec('commit');
  console.log('\ncycle populated OK (proves the references are genuinely cyclic)');
} catch (err) {
  try {
    await db.exec('rollback');
  } catch {}
  populated = false;
  console.log('\ncould not populate the cycle:', String(err.message || err).split('\n')[0]);
}

if (populated) {
  // Capture the rows the way the export would.
  const rows = {};
  for (const t of [
    'growth_prospects',
    'growth_projects',
    'growth_opportunities',
    'growth_proposals',
  ]) {
    const r = await db.query(`select * from public.${t} order by id`);
    rows[t] = r.rows;
  }

  // Now replay them, in every order, into a clean database of the same shape.
  const orders = [
    ['growth_projects', 'growth_opportunities', 'growth_proposals'],
    ['growth_projects', 'growth_proposals', 'growth_opportunities'],
    ['growth_opportunities', 'growth_projects', 'growth_proposals'],
    ['growth_opportunities', 'growth_proposals', 'growth_projects'],
    ['growth_proposals', 'growth_projects', 'growth_opportunities'],
    ['growth_proposals', 'growth_opportunities', 'growth_projects'],
  ];

  console.log('\n=== replaying the cycle in every table order');
  let anyOrderWorks = false;
  for (const order of orders) {
    const target = await build();
    let failure = null;
    try {
      await target.exec('begin');
      // The prospect is a prerequisite for all three cycle tables, and is not part of the
      // cycle. Restore it first so the test isolates the cycle itself.
      await target.exec(`select set_config('request.jwt.claim.sub','${OWNER}',true)`);
      await target.exec(`insert into auth.users(id,email) values ('${OWNER}','o@e.test')`);
      for (const row of rows['growth_prospects']) {
        const cols = Object.keys(row);
        const lit = (v) =>
          v === null || v === undefined
            ? 'null'
            : v instanceof Date
              ? `'${v.toISOString()}'`
              : typeof v === 'number' || typeof v === 'bigint'
                ? String(v)
                : typeof v === 'boolean'
                  ? String(v)
                  : `'${String(v).replace(/'/g, "''")}'`;
        await target.exec(
          `insert into public.growth_prospects(${cols.join(',')}) overriding system value values (${cols.map((c) => lit(row[c])).join(',')})`,
        );
      }
      for (const t of order) {
        for (const row of rows[t]) {
          const cols = Object.keys(row);
          const lit = (v) => {
            if (v === null || v === undefined) return 'null';
            if (v instanceof Date) return `'${v.toISOString()}'`;
            if (typeof v === 'number' || typeof v === 'bigint') return String(v);
            if (typeof v === 'boolean') return String(v);
            return `'${String(v).replace(/'/g, "''")}'`;
          };
          const vals = cols.map((c) => lit(row[c]));
          await target.exec(
            `insert into public.${t}(${cols.join(',')}) overriding system value values (${vals.join(',')})`,
          );
        }
      }
      await target.exec('commit');
      anyOrderWorks = true;
    } catch (err) {
      try {
        await target.exec('rollback');
      } catch {}
      failure = String(err.message || err).split('\n')[0];
    }
    console.log(
      `  ${failure ? 'FAIL' : 'ok  '} ${order.join(' -> ')}${failure ? '\n         ' + failure : ''}`,
    );
    await target.close();
  }

  console.log(`\nany order restores the cycle? ${anyOrderWorks}`);
  console.log(
    anyOrderWorks
      ? 'The cycle is survivable without deferral (references must be nullable / order-insensitive).'
      : 'NO ORDER RESTORES THE CYCLE — and the constraints are not deferrable, so a restore of\n' +
          'production rows in these three tables cannot succeed. The drill only passes because they\n' +
          'are empty.',
  );
}

await db.close();
