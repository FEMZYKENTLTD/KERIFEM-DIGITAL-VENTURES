import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const db = new PGlite();
const owner = '11111111-1111-4111-8111-111111111111';
const manager = '22222222-2222-4222-8222-222222222222';
const other = '33333333-3333-4333-8333-333333333333';
const unconfirmed = '44444444-4444-4444-8444-444444444444';
const become = (id) => db.query(`select set_config('request.jwt.claim.sub',$1,false)`, [id]);
try {
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth;
    create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,banned_until timestamptz);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
    grant usage on schema auth to authenticated,anon; grant execute on function auth.uid() to authenticated,anon;
    insert into auth.users values ('${owner}','femzykenterprisesltd@gmail.com',now(),null),('${manager}','manager@example.com',now(),null),('${other}','other@example.com',now(),null),('${unconfirmed}','unconfirmed@example.com',null,null);
    alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
    alter default privileges in schema public grant all on tables to service_role;
    alter default privileges in schema public grant all on sequences to service_role;`);
  for (const name of [
    '20261123000000_growthos_foundation.sql',
    '20261123010000_growthos_intelligence.sql',
    '20261123020000_growthos_csv_import.sql',
    '20261123030000_growthos_function_privileges.sql',
    '20261123040000_growthos_restrict_service_role.sql',
    '20261123050000_growthos_delete_prospect.sql',
  ])
    await db.exec(await readFile(`supabase/migrations/${name}`, 'utf8'));
  await db.exec(await readFile('supabase/staged/manager_access.sql', 'utf8'));
  await db.exec(
    await readFile(
      'supabase/migrations/20261128182200_growthos_hunter_discovery_limiter.sql',
      'utf8',
    ),
  );
  await db.exec(
    await readFile('supabase/migrations/20261128164319_growthos_gmail_connection.sql', 'utf8'),
  );
  await db.exec('set role authenticated');
  await become(owner);
  assert.equal((await db.query('select public.workspace_role() as r')).rows[0].r, 'owner');
  assert.equal((await db.query('select public.growth_begin_discovery() as ok')).rows[0].ok, true);
  await assert.rejects(() => db.query('select public.growth_begin_discovery()'));
  assert.equal((await db.query('select public.growth_gmail_status() as ok')).rows[0].ok, false);
  await db.query('select public.growth_connect_gmail($1)', [
    'v1.abcdefghijklmnop.abcdefghijklmnopqrstuv.ABCDEF',
  ]);
  assert.equal((await db.query('select public.growth_gmail_status() as ok')).rows[0].ok, true);
  await assert.rejects(() => db.query('select * from public.growth_gmail_connection'));
  await assert.rejects(() => db.query('select public.workspace_set_manager($1,true)', [owner]));
  await db.query('select public.workspace_set_manager($1,true)', [manager]);
  await db.query('select public.workspace_set_manager($1,true)', [unconfirmed]);
  const id = (
    await db.query(`insert into public.growth_prospects(name) values ('Local test') returning id`)
  ).rows[0].id;
  const task = (
    await db.query(
      `insert into public.growth_tasks(prospect_id,title) values ($1,'Test task') returning id`,
      [id],
    )
  ).rows[0].id;
  await become(manager);
  assert.equal((await db.query('select public.workspace_role() as r')).rows[0].r, 'manager');
  await assert.rejects(() => db.query('select public.growth_begin_discovery()'));
  await assert.rejects(() => db.query('select public.growth_gmail_status()'));
  await assert.rejects(() => db.query('select public.growth_disconnect_gmail()'));
  await assert.rejects(() => db.query('select * from public.growth_gmail_connection'));
  assert.equal(
    (await db.query('select count(*)::int as n from public.growth_prospects')).rows[0].n,
    1,
  );
  assert.equal(
    (
      await db.query(`update public.growth_tasks set status='done' where id=$1 returning id`, [
        task,
      ])
    ).rows.length,
    1,
  );
  await assert.rejects(() =>
    db.query('update public.growth_tasks set created_by=$1 where id=$2', [manager, task]),
  );
  await assert.rejects(() =>
    db.query('update public.growth_tasks set created_at=now() where id=$1', [task]),
  );
  await assert.rejects(() =>
    db.query(
      "insert into public.growth_evidence(prospect_id,kind,claim,created_by) values ($1,'inference','Claim',$2)",
      [id, owner],
    ),
  );
  const imported = await db.query(
    `select public.growth_import_prospects('[{"name":"Manager import"}]'::jsonb) as result`,
  );
  assert.equal(imported.rows[0].result.imported, 1);
  await db.query(
    "insert into public.growth_evidence(prospect_id,kind,claim) values ($1,'inference','Research')",
    [id],
  );
  const run = (await db.query("select public.growth_begin_match($1,'test-model') as r", [id]))
    .rows[0].r;
  assert.equal(
    (
      await db.query('select public.growth_finish_match($1,$2::jsonb,null,null,null) as ok', [
        run.id,
        '{}',
      ])
    ).rows[0].ok,
    true,
  );
  await assert.rejects(() => db.query('delete from public.growth_prospects where id=$1', [id]));
  // Even if a future grant accidentally permits DELETE, the policy still denies it.
  await db.exec(
    'reset role; grant delete on public.growth_prospects to authenticated; set role authenticated',
  );
  assert.equal(
    (await db.query('delete from public.growth_prospects where id=$1 returning id', [id])).rows
      .length,
    0,
  );
  await db.exec(
    'reset role; revoke delete on public.growth_prospects from authenticated; set role authenticated',
  );
  await assert.rejects(() => db.query('select public.growth_delete_prospect($1)', [id]));
  await assert.rejects(() => db.query('select public.workspace_set_manager($1,true)', [other]));
  await assert.rejects(() => db.query('update public.workspace_managers set enabled=true'));
  await assert.rejects(() => db.query('select * from public.workspace_manager_audit'));
  await become(unconfirmed);
  assert.equal((await db.query('select public.workspace_role() as r')).rows[0].r, null);
  assert.equal(
    (await db.query('select count(*)::int as n from public.growth_prospects')).rows[0].n,
    0,
  );
  await become(other);
  assert.equal((await db.query('select public.workspace_role() as r')).rows[0].r, null);
  await assert.rejects(() => db.query('select public.workspace_set_manager($1,true)', [other]));
  await db.exec('reset role');
  await db.query("update auth.users set banned_until=now() + interval '1 hour' where id=$1", [
    manager,
  ]);
  await db.exec('set role authenticated');
  await become(manager);
  assert.equal((await db.query('select public.workspace_role() as r')).rows[0].r, null);
  await db.exec('reset role');
  await db.query('update auth.users set banned_until=null where id=$1', [manager]);
  await db.exec('set role authenticated');
  await become(owner);
  await db.query('select public.growth_disconnect_gmail()');
  assert.equal((await db.query('select public.growth_gmail_status() as ok')).rows[0].ok, false);
  await db.query('select public.workspace_set_manager($1,false)', [manager]);
  await become(manager);
  assert.equal((await db.query('select public.workspace_role() as r')).rows[0].r, null);
  assert.equal(
    (await db.query('select count(*)::int as n from public.growth_prospects')).rows[0].n,
    0,
  );
  await assert.rejects(() =>
    db.query(`select public.growth_import_prospects('[{"name":"Unauthorized"}]'::jsonb)`),
  );
  await db.exec('reset role; set role anon');
  await assert.rejects(() => db.query('select public.workspace_role()'));
  await assert.rejects(() => db.query('select * from public.growth_prospects'));
  await db.exec('reset role; set role service_role');
  await assert.rejects(() => db.query('select * from public.workspace_managers'));
  await assert.rejects(() => db.query('select * from public.growth_gmail_connection'));
  await assert.rejects(() => db.query('select public.growth_begin_discovery()'));
  await assert.rejects(() => db.query('select public.workspace_set_manager($1,true)', [other]));
  console.log(
    'Local PGlite: manager RLS, owner-only deletion/revocation, Hunter rate limit and Gmail credential protections passed. Not a connected Supabase test.',
  );
} finally {
  await db.close();
}
