-- PROPOSED — NOT APPLIED. Owner approval required before production execution.
-- Anonymous-role privilege hardening (defence in depth on top of RLS).
--
-- Verified from the production catalog (read-only, project
-- enhvqlqsuulfjyvmqxxv, 2026-12-06):
--   * `anon` still holds SELECT/INSERT/UPDATE/DELETE/TRUNCATE on the 13
--     lifecycle tables, on site_analytics_events, site_analytics_sessions and
--     the growth_campaign_attribution view (Supabase's per-role default
--     privileges, which `revoke ... from public` does not remove);
--   * those tables have RLS enabled but zero policies, so row access is denied
--     — EXCEPT that RLS does not apply to TRUNCATE, REFERENCES or TRIGGER;
--   * the public site ships the anon/publishable key to every browser, so any
--     grant held by `anon` is reachable by anyone who reads the page source.
--
-- Nothing in the application uses `anon` for these tables: public reads and
-- writes go through server-side code with the service key (lib/enquiry-store,
-- lib/analytics/server), and admin surfaces use the owner JWT. Revoking is
-- therefore purely a reduction of attack surface.
--
-- Rollback (restores the default grants; prefer fix-forward):
--   grant all on <table> to anon, authenticated;   -- for each table below
begin;

do $$
declare
  t text;
  lifecycle text[] := array[
    'growth_contacts','growth_opportunities','growth_communications','growth_notes',
    'growth_tags','growth_prospect_tags','growth_proposals','growth_proposal_revisions',
    'growth_projects','growth_milestones','growth_project_tasks','growth_onboarding_checklist',
    'growth_retention_reviews'
  ];
  server_only text[] := array['site_analytics_events','site_analytics_sessions'];
begin
  -- Lifecycle tables: the owner JWT needs SELECT/INSERT/UPDATE only.
  foreach t in array lifecycle loop
    execute format('revoke all on public.%I from public', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('revoke all on public.%I from authenticated', t);
    execute format('grant select, insert, update on public.%I to authenticated', t);
  end loop;

  -- Analytics: server-side only, no client role at all (RLS + no policies stays).
  foreach t in array server_only loop
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    -- Explicit, restated server grant: the collect route and admin reporting
    -- use the service key. This is a no-op in production and makes the local
    -- disposable fixture match it.
    execute format('grant select, insert, update on public.%I to service_role', t);
  end loop;

  -- Campaign attribution view is read by the server through the service role.
  if exists (
    select 1 from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relname = 'growth_campaign_attribution' and c.relkind = 'v'
  ) then
    revoke all on public.growth_campaign_attribution from public, anon, authenticated;
    revoke all on public.growth_campaign_attribution from service_role;
    grant select on public.growth_campaign_attribution to service_role;
  end if;
end $$;

-- Sequences backing the client-visible identity columns.
--
-- Guarded: a bare `revoke ... on sequence` for a sequence that does not exist
-- raises and aborts the whole transaction, so the migration would fail as a unit
-- on any schema where one of these is absent (it did during the offline
-- pre-flight, before `growth_activity_id_seq` was created). Both exist in
-- production today (read-only check, 2026-12-06), but a migration that only works
-- on today's exact catalog is not a migration.
do $$
declare
  seq text;
begin
  foreach seq in array array['site_analytics_events_id_seq','growth_activity_id_seq'] loop
    if exists (
      select 1 from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relname = seq and c.relkind = 'S'
    ) then
      execute format('revoke all on sequence public.%I from public, anon, authenticated', seq);
    end if;
  end loop;
end $$;

commit;
