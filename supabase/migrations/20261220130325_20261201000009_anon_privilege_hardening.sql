-- Provenance note: this repository file is SQL source, not execution-status metadata.
-- Authorization, ledger presence, catalog evidence, and chronology are documented separately in
-- docs/production-migration-execution-2026-12-06.md.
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
  -- `enquiries` is created by a migration that predates this repository, so its
  -- grants were never written down here. In production anon holds nothing on it,
  -- but that is a fact about one database, not a property of this schema: on a
  -- project where Supabase's default privileges applied to it, anon would hold
  -- DELETE and TRUNCATE like any other unlisted table (proven by the
  -- production-shaped run of npm run test:migrations). It is service-role-only
  -- in the application, so it belongs in this list.
  server_only text[] := array[
    'site_analytics_events','site_analytics_sessions','enquiries'
  ];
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

-- Self-check: this migration exists to leave no client role holding a
-- destructive privilege, and TRUNCATE is not gated by RLS, so "RLS is on" is not
-- evidence. Fail the transaction rather than commit a schema that still looks
-- hardened but is not. Scoped to the tables above plus anything else in public
-- that predates this repository, which is exactly where the gap was.
do $$
declare
  offender text;
  offenders text[] := array[]::text[];
begin
  for offender in
    select c.relname from pg_catalog.pg_class c
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'r'
       and (has_table_privilege('anon', c.oid, 'TRUNCATE')
         or has_table_privilege('anon', c.oid, 'DELETE')
         or has_table_privilege('anon', c.oid, 'REFERENCES')
         or has_table_privilege('anon', c.oid, 'TRIGGER'))
     order by c.relname
  loop
    offenders := offenders || offender;
  end loop;
  if array_length(offenders, 1) > 0 then
    raise exception 'anon still holds TRUNCATE/DELETE/REFERENCES/TRIGGER on: %', array_to_string(offenders, ', ')
      using hint = 'Add these relations to the server_only or lifecycle list above.';
  end if;
end $$;

commit;
