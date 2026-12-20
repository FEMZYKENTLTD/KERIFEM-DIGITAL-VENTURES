-- Provenance note: this repository file is SQL source, not execution-status metadata.
-- Authorization, ledger presence, catalog evidence, and chronology are documented separately in
-- docs/production-migration-execution-2026-12-06.md.
-- Hardens public.purge_site_analytics (created by 20261130000000_site_analytics).
--
-- Reproduced from the production catalog (read-only, project
-- enhvqlqsuulfjyvmqxxv, 2026-12-06) and from the migration source:
--   * function is SECURITY DEFINER, owned by postgres;
--   * `revoke all ... from public` did NOT remove the explicit Supabase default
--     grants, so pg_proc.proacl still lists anon=X and authenticated=X;
--   * has_function_privilege('anon', ..., 'execute') = true.
-- Because the function runs as its definer and deletes from
-- site_analytics_events, ANY unauthenticated request holding the public anon
-- key can erase analytics history through PostgREST:
--   POST /rest/v1/rpc/purge_site_analytics {"older_than":"0 seconds"}
-- There is no caller check, no audit row, and site_analytics_events has no
-- policies, so RLS does not help: the definer bypasses it.
--
-- It also carried `set search_path = public` in a SECURITY DEFINER function,
-- which is the classic search-path hijack pattern.
--
-- Only the service role (backup/retention jobs run server-side) needs this.
--
-- Rollback:
--   grant execute on function public.purge_site_analytics(interval)
--     to anon, authenticated;   -- RESTORES THE VULNERABILITY; prefer fix-forward
begin;

create or replace function public.purge_site_analytics(
  older_than interval default interval '13 months'
) returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  removed integer;
begin
  -- Defence in depth against a mistakenly restored client grant: a request
  -- that arrives with an end-user JWT (auth.uid() set by PostgREST) is refused
  -- even if it somehow reaches this definer. Service/backup connections carry
  -- no end-user sub claim. Authoritative control is the ACL below: only
  -- service_role holds EXECUTE.
  if auth.uid() is not null then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if older_than < interval '30 days' then
    raise exception 'retention window must be at least 30 days' using errcode = '22023';
  end if;
  with deleted as (
    delete from public.site_analytics_events e
     where e.created_at < now() - older_than
    returning 1
  )
  select count(*)::integer into removed from deleted;
  return removed;
end; $$;

revoke all on function public.purge_site_analytics(interval)
  from public, anon, authenticated;
grant execute on function public.purge_site_analytics(interval) to service_role;

commit;
