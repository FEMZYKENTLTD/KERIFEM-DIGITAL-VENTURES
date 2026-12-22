-- Disposable PostgreSQL only. Synthetic rows. Everything rolls back.
-- Regression for 20261220130311_20261201000008_site_analytics_purge_hardening.
-- The migration file manages its own transaction and ends it with COMMIT, so
-- this check runs without an outer transaction. Reapplying proves idempotence.
\ir ../../supabase/migrations/20261220130311_20261201000008_site_analytics_purge_hardening.sql
\ir ../../supabase/migrations/20261220130311_20261201000008_site_analytics_purge_hardening.sql

insert into public.site_analytics_events(event, session_id, path, created_at, dedupe_key)
values
  ('pageview','synthetic-session-1','/synthetic-old', now() - interval '400 days','synthetic-purge-old'),
  ('pageview','synthetic-session-1','/synthetic-recent', now(),'synthetic-purge-recent');

-- The vulnerable pre-hardening state, for the record: anon held EXECUTE.
do $$ begin
  if has_function_privilege('anon','public.purge_site_analytics(interval)','execute') then
    raise exception 'anon still holds EXECUTE on purge_site_analytics';
  end if;
  if has_function_privilege('authenticated','public.purge_site_analytics(interval)','execute') then
    raise exception 'authenticated still holds EXECUTE on purge_site_analytics';
  end if;
  if has_function_privilege('service_role','public.purge_site_analytics(interval)','execute') then
    null; -- expected
  else
    raise exception 'service_role lost EXECUTE';
  end if;
  if (select proconfig::text from pg_proc where oid='public.purge_site_analytics(interval)'::regprocedure)
     not like '%search_path=%' then
    raise exception 'purge function has no pinned search_path';
  end if;
end $$;

-- anon must be refused by the database's own privilege check.
set role anon;
do $$ begin
  begin
    perform public.purge_site_analytics(interval '0 seconds');
    raise exception 'anon purged analytics';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ begin
  -- The definer's ACL plus the explicit role guard must stop a privileged
  -- caller that is neither service_role nor the migration owner.
  if has_function_privilege('authenticated','public.purge_site_analytics(interval)','execute') then
    raise exception 'authenticated can execute purge';
  end if;
end $$;

do $$ begin
  if (select count(*) from public.site_analytics_events where path in ('/synthetic-old','/synthetic-recent')) <> 2 then
    raise exception 'refused purge still deleted rows';
  end if;
end $$;

-- Service-role path works and enforces a sane retention floor.
set role service_role;
do $$ begin
  begin
    perform public.purge_site_analytics(interval '1 second');
    raise exception 'unsafe retention window accepted';
  exception when invalid_parameter_value then null; end;
  if public.purge_site_analytics(interval '13 months') < 1 then
    raise exception 'service-role purge removed nothing';
  end if;
end $$;
reset role;

do $$ begin
  if exists (select 1 from public.site_analytics_events where path = '/synthetic-old') then
    raise exception 'old synthetic row survived the authorized purge';
  end if;
  if not exists (select 1 from public.site_analytics_events where path = '/synthetic-recent') then
    raise exception 'retention window deleted a recent row';
  end if;
end $$;

\echo 'PASS: analytics purge is service-role only, refuses short windows, and leaves recent rows intact'
