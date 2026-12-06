-- Disposable PostgreSQL only. Synthetic fixtures. Applies the migration itself
-- (it manages its own transaction) and asserts the resulting privilege state.
\ir ../../supabase/migrations/20261201000009_anon_privilege_hardening.sql
-- Idempotence.
\ir ../../supabase/migrations/20261201000009_anon_privilege_hardening.sql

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
