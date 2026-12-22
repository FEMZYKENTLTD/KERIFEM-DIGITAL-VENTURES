-- Disposable PostgreSQL only. Synthetic fixtures. Applies the migration itself
-- (it manages its own transaction) and asserts the resulting privilege state.
--
-- WHY THE EXPOSURE IS RE-CREATED FIRST
-- ------------------------------------
-- The repository migrations that CREATE the 13 lifecycle tables give them an
-- explicit ACL (`authenticated` only), so a clean local replay never reproduces
-- the production state and an assertion "anon holds nothing" would pass for the
-- wrong reason — it would pass even if every REVOKE in migration 000009 were
-- deleted. Production (verified read-only from the catalog, 2026-12-06) instead
-- shows anon holding SELECT/INSERT/UPDATE/DELETE/TRUNCATE on all 13 lifecycle
-- tables plus both analytics tables, inherited from Supabase's per-role default
-- privileges at creation time.
--
-- Re-granting that exact exposure here makes the test adversarial: anon starts
-- with full reach, and every assertion below fails unless the migration really
-- removes it. Any future edit that drops a REVOKE now breaks this test instead
-- of silently passing.
do $$
declare
  t text;
  exposed text[] := array[
    'growth_contacts','growth_opportunities','growth_communications','growth_notes',
    'growth_tags','growth_prospect_tags','growth_proposals','growth_proposal_revisions',
    'growth_projects','growth_milestones','growth_project_tasks','growth_onboarding_checklist',
    'growth_retention_reviews','site_analytics_events','site_analytics_sessions'
  ];
begin
  foreach t in array exposed loop
    execute format('grant select, insert, update, delete, truncate on public.%I to anon', t);
  end loop;
  execute 'grant execute on function public.purge_site_analytics(interval) to anon';
  if exists (select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
              where n.nspname='public' and c.relname='growth_campaign_attribution' and c.relkind='v') then
    execute 'grant select, insert, update, delete, truncate on public.growth_campaign_attribution to anon';
  end if;
end $$;

-- Pre-condition: the exposure is real before the migration runs, so a pass below
-- cannot be vacuous.
do $$ begin
  if not has_table_privilege('anon','public.growth_projects','SELECT')
     or not has_table_privilege('anon','public.growth_contacts','TRUNCATE')
     or not has_function_privilege('anon','public.purge_site_analytics(interval)','EXECUTE') then
    raise exception 'test setup failed: production exposure was not reproduced';
  end if;
end $$;

\ir ../../supabase/migrations/20261220130325_20261201000009_anon_privilege_hardening.sql
-- Idempotence.
\ir ../../supabase/migrations/20261220130325_20261201000009_anon_privilege_hardening.sql

do $$
declare
  t text;
  priv text;
  lifecycle text[] := array[
    'growth_contacts','growth_opportunities','growth_communications','growth_notes',
    'growth_tags','growth_prospect_tags','growth_proposals','growth_proposal_revisions',
    'growth_projects','growth_milestones','growth_project_tasks','growth_onboarding_checklist',
    'growth_retention_reviews'
  ];
begin
  foreach t in array lifecycle loop
    if exists (
      select 1 from information_schema.table_privileges
       where table_schema='public' and table_name=t and grantee='anon'
    ) then
      raise exception 'anon still holds privileges on %', t;
    end if;
    -- RLS is still the row-level control; it must remain enabled.
    if not (select relrowsecurity from pg_class where oid = format('public.%I', t)::regclass) then
      raise exception 'RLS disabled on %', t;
    end if;
  end loop;

  foreach t in array array['site_analytics_events','site_analytics_sessions'] loop
    foreach priv in array array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE'] loop
      if has_table_privilege('anon', format('public.%I', t), priv)
         or has_table_privilege('authenticated', format('public.%I', t), priv) then
        raise exception 'client role still holds % on %', priv, t;
      end if;
    end loop;
    if not (select relrowsecurity from pg_class where oid = format('public.%I', t)::regclass) then
      raise exception 'RLS disabled on %', t;
    end if;
  end loop;

  -- TRUNCATE in particular must be gone: RLS does not protect it.
  foreach t in array lifecycle loop
    if has_table_privilege('anon', format('public.%I', t), 'TRUNCATE') then
      raise exception 'anon can TRUNCATE %', t;
    end if;
  end loop;
end $$;

-- A real anonymous session is now refused by the privilege system itself, not
-- merely filtered by RLS.
set role anon;
do $$ begin
  begin
    execute 'select * from public.growth_projects limit 1';
    raise exception 'anon read lifecycle table';
  exception when insufficient_privilege then null; end;
  begin
    execute 'select * from public.site_analytics_events limit 1';
    raise exception 'anon read analytics';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- The owner JWT keeps exactly the access the admin app uses.
do $$ begin
  if not has_table_privilege('authenticated','public.growth_projects','SELECT')
     or not has_table_privilege('authenticated','public.growth_projects','INSERT')
     or not has_table_privilege('authenticated','public.growth_projects','UPDATE') then
    raise exception 'owner role lost required lifecycle access';
  end if;
  if has_table_privilege('authenticated','public.growth_projects','DELETE')
     or has_table_privilege('authenticated','public.growth_projects','TRUNCATE') then
    raise exception 'owner role retains destructive privileges';
  end if;
  if not has_table_privilege('service_role','public.site_analytics_events','SELECT') then
    raise exception 'service role lost analytics read';
  end if;
end $$;

\echo 'PASS: anon/authenticated privileges reduced to least privilege; RLS intact; owner and service paths preserved'
