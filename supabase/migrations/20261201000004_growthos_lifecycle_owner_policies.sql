-- PROPOSED — NOT APPLIED. Owner approval required (PR #35 review).
-- Lifecycle owner policies & anon grant hardening (schema-review Finding B).
--
-- Why: the 2026-11-30 lifecycle migration created 15 tables with RLS enabled
-- and ZERO policies — correct deny-by-default, but as a side effect the owner
-- JWT (used by admin pages) sees ZERO rows SILENTLY: GrowthOS lifecycle
-- surfaces (proposals, projects, analytics counts, …) render empty screens
-- instead of data. The foundation tables instead carry owner policies built on
-- growth_is_owner(); this migration extends that exact pattern.
--
-- Verified read-only 2026-12-01: enquiries = postgres+service_role only;
-- lifecycle tables carry default PUBLIC grants (anon/authenticated full CRUD),
-- neutralised only by zero-policy RLS. This migration also revokes anon
-- table grants (authenticated keeps its grants; rows are still gated by the
-- new owner policies). No data changes; policies only widen the OWNER's
-- visibility from "nothing" to "their own data".
--
-- Rollback:
--   drop policy if exists growth_contacts_owner on public.growth_contacts;
--   -- … (one per table below) …
--   -- anon grants: only if you understand the default-grant exposure returns.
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
    execute format('revoke all on public.%I from anon', t);
  end loop;
end $$;

commit;
