import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const OWNER = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const MIGRATION = 'supabase/migrations/20261225181921_growthos_ads_campaign_management.sql';
const VALIDATION_FIX = 'supabase/migrations/20261225181922_ads_credential_pattern_repair.sql';
const ENCRYPTED = 'v1.AAAAAAAAAAAAAAAA.AAAAAAAAAAAAAAAAAAAAAA.AA';
const db = new PGlite();

try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema auth;
    create table auth.users (
      id uuid primary key,
      email text,
      email_confirmed_at timestamptz
    );
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    grant usage on schema auth to anon, authenticated;
    grant execute on function auth.uid() to anon, authenticated;
    insert into auth.users values
      ('${OWNER}', 'femzykenterprisesltd@gmail.com', now()),
      ('${OTHER}', 'other@example.com', now());
    create function public.growth_is_owner() returns boolean
      language sql stable security definer set search_path = '' as $$
        select exists (
          select 1 from auth.users
          where id = auth.uid()
            and lower(email) = 'femzykenterprisesltd@gmail.com'
            and email_confirmed_at is not null
        )
      $$;
    revoke all on function public.growth_is_owner() from public, anon, authenticated, service_role;
    grant execute on function public.growth_is_owner() to authenticated;
  `);
  await db.exec(await readFile(MIGRATION, 'utf8'));
  await db.exec(await readFile(VALIDATION_FIX, 'utf8'));

  const grants = await db.query(`
    select
      has_function_privilege('anon', 'public.growth_ads_connection_status()', 'execute') as anon_status,
      has_function_privilege('authenticated', 'public.growth_ads_connection_status()', 'execute') as auth_status,
      has_function_privilege('service_role', 'public.growth_ads_credential(text)', 'execute') as service_credential,
      has_function_privilege('anon', 'public.growth_ads_connect(text,text,text,text,text,timestamptz)', 'execute') as anon_connect,
      has_function_privilege('authenticated', 'public.growth_ads_connect(text,text,text,text,text,timestamptz)', 'execute') as auth_connect,
      has_function_privilege('service_role', 'public.growth_ads_disconnect(text)', 'execute') as service_disconnect,
      has_table_privilege('authenticated', 'public.growth_ads_connections', 'SELECT') as auth_table_select,
      has_table_privilege('service_role', 'public.growth_ads_events', 'INSERT') as service_table_insert,
      has_sequence_privilege('authenticated', 'public.growth_ads_events_id_seq', 'USAGE') as auth_sequence_usage,
      has_sequence_privilege('service_role', 'public.growth_ads_events_id_seq', 'USAGE') as service_sequence_usage,
      (select relrowsecurity from pg_class where oid='public.growth_ads_connections'::regclass) as connections_rls,
      (select relrowsecurity from pg_class where oid='public.growth_ads_events'::regclass) as events_rls
  `);
  const g = grants.rows[0];
  assert.equal(g.anon_status, false);
  assert.equal(g.auth_status, true);
  assert.equal(g.service_credential, false);
  assert.equal(g.anon_connect, false);
  assert.equal(g.auth_connect, true);
  assert.equal(g.service_disconnect, false);
  assert.equal(g.auth_table_select, false);
  assert.equal(g.service_table_insert, false);
  assert.equal(g.auth_sequence_usage, false);
  assert.equal(g.service_sequence_usage, false);
  assert.equal(g.connections_rls, true);
  assert.equal(g.events_rls, true);

  await db.exec(
    `set role authenticated; select set_config('request.jwt.claim.sub','${OWNER}',false);`,
  );
  assert.equal(
    (
      await db.query(`
        select public.growth_ads_connect(
          'google_ads', '1234567890', 'Example Google Account', 'NGN', '${ENCRYPTED}', null
        ) as connected
      `)
    ).rows[0].connected,
    true,
  );
  const status = await db.query(`select * from public.growth_ads_connection_status()`);
  assert.deepEqual(status.rows, [
    {
      provider: 'google_ads',
      account_id: '1234567890',
      account_name: 'Example Google Account',
      currency_code: 'NGN',
      credential_expires_at: null,
      updated_at: status.rows[0].updated_at,
    },
  ]);
  assert.ok(status.rows[0].updated_at instanceof Date);
  const credential = await db.query(`select * from public.growth_ads_credential('google_ads')`);
  assert.equal(credential.rows.length, 1);
  assert.equal(credential.rows[0].encrypted_credential, ENCRYPTED);
  assert.equal(credential.rows[0].provider, 'google_ads');
  assert.equal(
    (
      await db.query(
        `select public.growth_ads_record_event('google_ads','campaign_create_requested',null) as ok`,
      )
    ).rows[0].ok,
    true,
  );
  assert.equal(
    (
      await db.query(
        `select public.growth_ads_record_event('google_ads','campaign_created_paused','55') as ok`,
      )
    ).rows[0].ok,
    true,
  );
  assert.equal((await db.query(`select * from public.growth_ads_recent_events()`)).rows.length, 3);

  await assert.rejects(() => db.query(`select * from public.growth_ads_connections`));
  await assert.rejects(() => db.query(`select * from public.growth_ads_events`));
  await assert.rejects(() =>
    db.query(`select public.growth_ads_record_event('google_ads','campaign_created_paused','bad')`),
  );
  await assert.rejects(() =>
    db.query(
      `select public.growth_ads_connect('meta_ads','123456789012345','Bad date','USD','${ENCRYPTED}',now() - interval '1 minute')`,
    ),
  );
  await assert.rejects(
    () =>
      db.query(
        `select public.growth_ads_connect('google_ads','1234567890','Bad credential','NGN','v1x.AAAAAAAAAAAAAAAA.AAAAAAAAAAAAAAAAAAAAAA.AA')`,
      ),
    /invalid encrypted credential/,
  );
  assert.equal(
    (await db.query(`select * from public.growth_ads_connection_status()`)).rows.length,
    1,
  );

  await db.exec(`select set_config('request.jwt.claim.sub','${OTHER}',false);`);
  await assert.rejects(() => db.query(`select * from public.growth_ads_connection_status()`));
  await assert.rejects(() => db.query(`select * from public.growth_ads_credential('google_ads')`));
  await assert.rejects(() => db.query(`select public.growth_ads_disconnect('google_ads')`));
  await assert.rejects(() =>
    db.query(`select public.growth_ads_record_event('google_ads','campaign_paused','55')`),
  );
  await db.exec(`reset role;`);
  assert.equal(
    (await db.query(`select count(*)::integer as n from public.growth_ads_connections`)).rows[0].n,
    1,
  );

  await db.exec(`set role anon;`);
  await assert.rejects(() => db.query(`select * from public.growth_ads_connection_status()`));
  await db.exec(`reset role; set role service_role;`);
  await assert.rejects(() => db.query(`select * from public.growth_ads_credential('google_ads')`));
  await assert.rejects(() => db.query(`select * from public.growth_ads_events`));

  await db.exec(
    `reset role; set role authenticated; select set_config('request.jwt.claim.sub','${OWNER}',false);`,
  );
  assert.equal(
    (await db.query(`select public.growth_ads_disconnect('google_ads') as removed`)).rows[0]
      .removed,
    true,
  );
  assert.equal(
    (await db.query(`select public.growth_ads_disconnect('google_ads') as removed`)).rows[0]
      .removed,
    false,
  );
  assert.equal(
    (await db.query(`select * from public.growth_ads_connection_status()`)).rows.length,
    0,
  );
  const events = await db.query(
    `select action, campaign_id from public.growth_ads_recent_events() order by created_at, action`,
  );
  assert.deepEqual(events.rows.map((row) => row.action).sort(), [
    'campaign_create_requested',
    'campaign_created_paused',
    'connected',
    'disconnected',
  ]);
  assert.ok(events.rows.every((row) => row.campaign_id === null || row.campaign_id === '55'));

  console.log(
    'GrowthOS Ads database ACL, RLS, owner RPC and audit checks passed in disposable PGlite; no Supabase project was accessed.',
  );
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await db.close();
}
