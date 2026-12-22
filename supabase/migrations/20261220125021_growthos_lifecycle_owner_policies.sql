-- Provenance note: this repository file is SQL source, not execution-status metadata.
-- Authorization, ledger presence, catalog evidence, and chronology are documented separately in
-- docs/production-migration-execution-2026-12-06.md.
-- Lifecycle owner policies & anon grant hardening (schema-review Finding B).
--
-- Why: the 2026-11-30 lifecycle migration created 13 tables with RLS enabled
-- and ZERO policies — correct deny-by-default, but as a side effect the owner
-- JWT (used by admin pages) sees ZERO rows SILENTLY: GrowthOS lifecycle
-- surfaces (proposals, projects, analytics counts, …) render empty screens
-- instead of data. The foundation tables instead carry owner policies built on
-- growth_is_owner(); this migration extends that exact pattern.
--
-- Verified read-only 2026-12-01 (effective privileges, not just statements):
--   * relacl on all 13 tables = {postgres=arwdDxtm, anon=arwdDxtm,
--     authenticated=arwdDxtm, service_role=arwdDxtm} ('m' = PG17 MAINTAIN) —
--     NO PUBLIC (empty-grantee) entries on any table, and NONE in the
--     schema default privileges either (pg_default_acl) — the wide grants
--     come from explicit Supabase default privileges for anon/authenticated/
--     service_role, NOT from PUBLIC inheritance.
--   * This migration nonetheless revokes from PUBLIC as well (idempotent,
--     no-op today, defence in depth if default ACLs ever change).
--   * 'arwdDxtm' = INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,
--     MAINTAIN. authenticated keeps only SELECT/INSERT/UPDATE afterwards;
--     anon gets nothing; MAINTAIN/TRUNCATE/REFERENCES/TRIGGER/DELETE are
--     therefore unreachable via PUBLIC inheritance or direct grants.
-- This migration:
--   * creates owner policies (rows visible to the owner only, as before the
--     lifecycle migration attempted to hide them — but now actually readable
--     by the owner);
--   * revokes ALL table privileges from anon (nothing uses anon);
--   * revokes ALL privileges from authenticated, then re-grants exactly
--     SELECT/INSERT/UPDATE (what the admin app uses). TRUNCATE, REFERENCES,
--     TRIGGER and DELETE are therefore no longer held by authenticated.
-- No data changes. Defence in depth on top of growth_is_owner() RLS.
--
-- Rollback:
--   drop policy if exists growth_contacts_owner on public.growth_contacts;   -- x13 (one per table)
--   grant all on public.growth_contacts to public;                            -- x13
--   grant all on public.growth_contacts to anon;                              -- x13, restores default exposure
--   grant all on public.growth_contacts to authenticated;                     -- x13, restores default grants
--   -- Rolling back re-opens the default grants that this migration removes.
--   -- Prefer rolling forward (fix-forward) over rolling back.
begin;

do $$
declare
  t text;
  tables text[] := array[
    'growth_contacts','growth_opportunities','growth_communications','growth_notes',
    'growth_tags','growth_prospect_tags','growth_proposals','growth_proposal_revisions',
    'growth_projects','growth_milestones','growth_project_tasks','growth_onboarding_checklist',
    'growth_retention_reviews'
  ];
begin
  foreach t in array tables loop
    execute format('drop policy if exists %I on public.%I', t || '_owner', t);
    execute format(
      'create policy %I on public.%I for all using (growth_is_owner()) with check (growth_is_owner())',
      t || '_owner', t
    );
    execute format('revoke all on public.%I from public', t);      -- no-op today (relacl verified); stays correct if default ACLs change
    execute format('revoke all on public.%I from anon', t);
    execute format('revoke all on public.%I from authenticated', t);
    execute format('grant select, insert, update on public.%I to authenticated', t);
  end loop;
end $$;

commit;
