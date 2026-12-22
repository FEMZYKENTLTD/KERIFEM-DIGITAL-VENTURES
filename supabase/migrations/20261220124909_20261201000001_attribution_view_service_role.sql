-- Provenance note: this repository file is SQL source, not execution-status metadata.
-- Authorization, ledger presence, catalog evidence, and chronology are documented separately in
-- docs/production-migration-execution-2026-12-06.md.
-- Purpose: restrict the growth_campaign_attribution view to the service role.
--
-- Verified read-only on 2026-11-30/2026-12-01 (Supabase connector, project
-- enhvqlqsuulfjyvmqxxv):
--   * View reloptions: security_invoker=true (already set by the 2026-11-30
--     lifecycle migration) — the querying role's own privileges/RLS apply.
--   * Grants on the view: anon FULL CRUD, authenticated FULL CRUD,
--     service_role full CRUD, postgres full CRUD (default PUBLIC grants).
--   * enquiries grants: postgres + service_role ONLY. A read of the view as
--     `anon`/`authenticated` therefore fails with 42501 (permission denied for
--     table enquiries) — no business aggregates leak today, but the error is
--     noisy and the PUBLIC grant is wider than it needs to be.
--   * This change is additive: no tables are created/altered/dropped, no data
--     changes. security_invoker=on is restated idempotently.
--
-- Effect of applying:
--   * anon/authenticated/PUBLIC lose ALL privileges on the view.
--   * service_role keeps SELECT only (server-side owner reads go through
--     lib/growth/attribution.ts via the service role).
--   * Same data, same rows — only privileges change.
--
-- Companion code change (same PR): admin analytics page and the business
-- summary CSV now read the view through the service role instead of the owner
-- JWT, so the admin UI keeps working after anon/authenticated are revoked.
--
-- Rollback (restores prior behaviour):
--   grant all on public.growth_campaign_attribution to public;
--   grant all on public.growth_campaign_attribution to anon, authenticated;
--   grant all on public.growth_campaign_attribution to service_role;
--   -- security_invoker can stay on; it only tightens future accidental grants.
--   -- then revert the two call sites to the owner-JWT reader.
--
-- Idempotent.

begin;

revoke all on public.growth_campaign_attribution from public, anon, authenticated;
-- Least privilege: the server only ever reads this view (it is not updatable).
revoke all on public.growth_campaign_attribution from service_role;
grant select on public.growth_campaign_attribution to service_role;
alter view public.growth_campaign_attribution set (security_invoker = on);

commit;
