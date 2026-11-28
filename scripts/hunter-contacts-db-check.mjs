import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const db = new PGlite();
const owner = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';
try {
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth;
    create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
    grant usage on schema auth to authenticated,anon; grant execute on function auth.uid() to authenticated,anon;
    insert into auth.users values ('${owner}','femzykenterprisesltd@gmail.com',now()),('${other}','other@example.com',now());
    alter default privileges in schema public grant execute on functions to anon,authenticated,service_role;
    alter default privileges in schema public grant all on tables to service_role;
    alter default privileges in schema public grant all on sequences to service_role;`);
  for (const name of [
    '20261123000000_growthos_foundation.sql',
    '20261123010000_growthos_intelligence.sql',
    '20261123020000_growthos_csv_import.sql',
    '20261123050000_growthos_delete_prospect.sql',
    '20261128184655_growthos_hunter_contacts.sql',
  ])
    await db.exec(await readFile(`supabase/migrations/${name}`, 'utf8'));
  await db.exec('set role authenticated');
  await db.query(`select set_config('request.jwt.claim.sub',$1,false)`, [owner]);
  const id = (
    await db.query(
      "insert into public.growth_prospects(name,website) values('Test','https://example.com') returning id",
    )
  ).rows[0].id;
  assert.equal(
    (await db.query('select public.growth_begin_hunter_contacts($1) as ok', [id])).rows[0].ok,
    true,
  );
  await assert.rejects(() => db.query('select public.growth_begin_hunter_contacts($1)', [id]));
  await db.query(
    "insert into public.growth_hunter_contacts(prospect_id,email) values($1,'hello@example.com') on conflict (prospect_id,email) do nothing",
    [id],
  );
  await db.query(
    "insert into public.growth_hunter_contacts(prospect_id,email) values($1,'hello@example.com') on conflict (prospect_id,email) do nothing",
    [id],
  );
  assert.equal(
    (await db.query('select count(*)::int as n from public.growth_hunter_contacts')).rows[0].n,
    1,
  );
  await db.query(`select set_config('request.jwt.claim.sub',$1,false)`, [other]);
  assert.equal(
    (await db.query('select count(*)::int as n from public.growth_hunter_contacts')).rows[0].n,
    0,
  );
  await assert.rejects(() => db.query('select public.growth_begin_hunter_contacts($1)', [id]));
  await assert.rejects(() =>
    db.query(
      "insert into public.growth_hunter_contacts(prospect_id,email) values($1,'other@example.com')",
      [id],
    ),
  );
  await db.query(`select set_config('request.jwt.claim.sub',$1,false)`, [owner]);
  await db.query("update public.growth_prospects set stage='suppressed' where id=$1", [id]);
  await assert.rejects(() =>
    db.query(
      "insert into public.growth_hunter_contacts(prospect_id,email) values($1,'other@example.com')",
      [id],
    ),
  );
  await assert.rejects(() => db.query('select public.growth_begin_hunter_contacts($1)', [id]));
  await db.query("update public.growth_prospects set stage='new' where id=$1", [id]);
  await db.exec('reset role');
  await db.query(
    "update public.growth_hunter_contact_requests set created_at=now()-interval '2 minutes' where actor_id=$1",
    [owner],
  );
  await db.query(
    "insert into public.growth_hunter_contact_requests(actor_id,prospect_id,created_at) select $1,$2,now()-interval '2 days' from generate_series(1,9)",
    [owner, id],
  );
  await db.exec('set role authenticated');
  await assert.rejects(() => db.query('select public.growth_begin_hunter_contacts($1)', [id]));
  assert.equal(
    (await db.query('select public.growth_delete_prospect($1) as ok', [id])).rows[0].ok,
    true,
  );
  assert.equal(
    (await db.query('select count(*)::int as n from public.growth_hunter_contacts')).rows[0].n,
    0,
  );
  await db.exec('reset role');
  assert.equal(
    (await db.query('select prospect_id from public.growth_hunter_contact_requests')).rows[0]
      .prospect_id,
    null,
  );
  console.log('Hunter contact database checks passed (local simulated claims).');
} finally {
  await db.close();
}
