# Production schema review — analytics & lifecycle additions (16 relations)

_Date: 2026-11-30 · Reviewer: engineering agent (read-only inspection via Supabase connector) · Project: `enhvqlqsuulfjyvmqxxv` (Pro)_
_No production changes were made during this review. Items marked **NEEDS OWNER APPROVAL** are recommendations only._

## 1. What was added (2026-11-30)

Two additive migrations, both recorded in migration history:

| Version        | Name                 | Contents                                                                                                                                                                                                                                                                                                                                  |
| -------------- | -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 20261130173227 | `site_analytics`     | `site_analytics_events`, `site_analytics_sessions`                                                                                                                                                                                                                                                                                        |
| 20261130173246 | `growthos_lifecycle` | `growth_contacts`, `growth_opportunities`, `growth_communications`, `growth_notes`, `growth_tags`, `growth_prospect_tags`, `growth_proposals`, `growth_proposal_revisions`, `growth_projects`, `growth_milestones`, `growth_project_tasks`, `growth_onboarding_checklist`, `growth_retention_reviews`, view `growth_campaign_attribution` |

Total new relations: **16** (15 tables + 1 view). All statements were `create table if not exists` / `create or replace view` — no existing relation was altered or dropped.

## 2. Migration history (full, as returned)

```
20261121150119 create_private_enquiries          20261128182200 growthos_hunter_discovery_limiter
20261121174336 enquiry_admin_and_metrics         20261128184655 growthos_hunter_contacts
20261122135550 enquiry_notification_diagnostics  20261128194439 growthos_campaigns
20261123055948 enquiry_workflow_and_recycle_bin  20261130173227 site_analytics
20261123060651 enquiry_metrics_orders_months     20261130173246 growthos_lifecycle
20261123185421 growthos_foundation
20261123185452 growthos_intelligence
20261123185503 growthos_csv_import
20261123185719 growthos_function_privileges
20261123190625 growthos_restrict_service_role
20261123222646 growthos_delete_prospect
20261128164319 growthos_gmail_connection
```

17 migrations total, all present, none failed or pending on this branch. Note: the dashboard "default" branch remains flagged `MIGRATIONS_FAILED` from before 2026-11-30 — that is a branch-level status, not a migration failure on the default database; the two new migrations applied successfully and are visible in the list above.

## 3. Row-level security & grants

| Check                                          | Result                                                                                          |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| New tables with RLS enabled                    | **15 / 15** (`relrowsecurity = true`)                                                           |
| Forced RLS                                     | 0 (same pattern as foundation tables; relies on zero policies)                                  |
| Policies on new tables/view                    | **0** — deny-by-default for `anon`/`authenticated`                                              |
| Existing foundation tables with owner policies | 10 tables, 15 policies (`growth_prospects`, `growth_tasks`, …)                                  |
| Table-level grants to `anon`/`authenticated`   | Full CRUD on all 16 relations (Postgres default `PUBLIC` grants), neutralised for tables by RLS |
| View `growth_campaign_attribution`             | **Not RLS-protected; granted to `anon` and `authenticated`**                                    |

### Finding A — the attribution view is anonymously readable (NEEDS OWNER APPROVAL)

`growth_campaign_attribution` is a plain `security definer`-style view (owned by `postgres`). It is granted to `anon`, so anyone on the internet holding the publishable key can read it. It exposes: campaign label (lowercased UTM campaign or `(direct / untagged)`), enquiry count, first/last enquiry timestamps. **It contains no personal data** (verified by selecting it: single row, `(direct / untagged)`, 2 enquiries) and enquiries' RLS otherwise blocks row access — but business aggregates are still visible publicly, unlike every other admin surface.

Recommended minimal fix (additive, one statement), **not applied — owner approval required**:

```sql
alter view public.growth_campaign_attribution set (security_invoker = on);
```

With `security_invoker=on`, the querying role's permissions apply; RLS on `enquiries` then blocks anonymous reads while owners (who read via service role / owner session with bypass) still see it. Alternative: `revoke all on public.growth_campaign_attribution from anon, authenticated;`

### Finding B — grants differ from foundation pattern (informational)

Foundation tables explicitly `revoke … from service_role/anon/authenticated` and add owner policies. New tables rely solely on zero-policy RLS (safe, but inconsistent) and retain default `PUBLIC` table grants. No code path uses anon/authenticated for these tables (all access is via server actions with the service role or the owner session). Recommendation (owner approval): revoke default grants and add `growth_*_owner` policies mirroring the foundation pattern for defense-in-depth. Not urgent; zero-policy RLS already blocks non–service-role access.

## 4. Indexes (new tables)

All present and sensible:

- `site_analytics_events`: pkey, unique `dedupe_key`, `created_at desc`, `(path, created_at desc)`, `(utm_campaign) where utm_campaign is not null`, `session_id`
- `site_analytics_sessions`: pkey `session_id`, `last_seen desc`
- `growth_contacts` / `growth_notes` / `growth_communications`: `(prospect_id[, occurred_at/created_at desc])`
- `growth_opportunities`: pkey + `prospect_id`, `stage`
- `growth_proposals`: pkey + `prospect_id`, `status`; unique `(proposal_id, version)` on revisions
- `growth_projects`: pkey + `status`
- `growth_project_tasks`: `(project_id, status)`; `growth_milestones`: `(project_id, sort_order)`
- `growth_onboarding_checklist`: unique `project_id`
- `growth_retention_reviews`: `(project_id, review_on desc)`
- `growth_tags`: unique `label`; `growth_prospect_tags`: unique composite pkey

## 5. Row counts (2026-11-30, all via read-only queries)

| Relation                    | Rows                                                               |     | Relation                  | Rows |
| --------------------------- | ------------------------------------------------------------------ | --- | ------------------------- | ---- |
| site_analytics_events       | 0                                                                  |     | growth_milestones         | 0    |
| site_analytics_sessions     | 0                                                                  |     | growth_project_tasks      | 0    |
| growth_contacts             | 0                                                                  |     | growth_projects           | 0    |
| growth_opportunities        | 0                                                                  |     | growth_proposal_revisions | 0    |
| growth_communications       | 0                                                                  |     | growth_proposals          | 0    |
| growth_notes                | 0                                                                  |     | growth_prospect_tags      | 0    |
| growth_tags                 | 0                                                                  |     | growth_retention_reviews  | 0    |
| growth_campaign_attribution | 1 row: `(direct / untagged)`, 2 enquiries, 2026-11-21 → 2026-11-22 |     |                           |      |

(The attribution row reflects the two real pre-existing enquiries from 21–22 Nov — not test data. `enquiries` totals: 4 rows, 2 active / 2 deleted.)

## 6. Backups & disaster recovery

- **Not verifiable from inside the database.** Backup configuration (daily backups, retention window, PITR) lives in the Supabase dashboard / plan settings. This review confirms only that the project is Pro tier (`get_project`/plan reported Pro), for which Supabase documents daily backups with 7-day retention; PITR is a paid add-on.
- **Owner action required to close this item:** open Supabase dashboard → Database → Backups and confirm (a) last successful backup timestamp, (b) retention window, (c) whether PITR is enabled. Please paste the result into the handover doc.
- Rollback rehearsal status: not performed (would require a scratch branch/project; branching is enabled but creating one solely for rehearsal may incur cost and is an owner decision).

## 7. Rollback plan (additive changes → drop-only rollback; do NOT run without owner approval)

```sql
-- reverse order; both migrations were create-only, so rollback loses the new tables' data (which is empty)
revoke all on public.growth_campaign_attribution from anon, authenticated;  -- or, finding A fix instead
drop view if exists public.growth_campaign_attribution;
drop table if exists public.growth_retention_reviews;
drop table if exists public.growth_onboarding_checklist;
drop table if exists public.growth_project_tasks;
drop table if exists public.growth_milestones;
drop table if exists public.growth_projects;
drop table if exists public.growth_proposal_revisions;
drop table if exists public.growth_proposals;
drop table if exists public.growth_prospect_tags;
drop table if exists public.growth_tags;
drop table if exists public.growth_notes;
drop table if exists public.growth_communications;
drop table if exists public.growth_opportunities;
drop table if exists public.growth_contacts;
drop table if exists public.site_analytics_sessions;
drop table if exists public.site_analytics_events;
```

Then mark the two migrations reverted in migration history (dashboard → Database → Migrations) so they are not re-applied.

## 8. Verdict

- The 16 new relations are correctly created, indexed, RLS-enabled, and empty of lifecycle data (analytics will populate after PR #35 is merged and the site serves traffic).
- **One real exposure:** anonymous read access to `growth_campaign_attribution` (Finding A). Minimal, additive fix available; **held for owner approval — not applied.**
- **Two verification gaps:** backup configuration (dashboard-only) and rollback rehearsal (owner decision). Both called out above.

## 8. Addendum — 2026-12-01 (read-only probes; nothing applied)

- **View `growth_campaign_attribution`:** `reloptions = security_invoker=true` (the lifecycle migration already set it). Grants are nevertheless `anon`/`authenticated`/`service_role`/`postgres` FULL CRUD. Any non-privileged read errors `42501` (permission denied for table `enquiries`) — no business aggregates leak; the PUBLIC grant is still wider than intended. Fix prepared (not applied, Finding A): `supabase/migrations/20261201000001_attribution_view_service_role.sql` + the admin readers were moved to the service role (`lib/growth/attribution.ts`).
- **Finding B confirmed on live DB:** lifecycle tables have RLS + zero policies ⇒ owner-JWT reads succeed but return **zero rows**. Admin GrowthOS analytics/projects counts therefore render as not-measured/empty for the owner. Fix prepared (not applied): `supabase/migrations/20261201000004_growthos_lifecycle_owner_policies.sql` (owner policies on the 13 lifecycle tables + revoke anon).
- **Finding A fix is NOT `security_invoker` alone** — grants must also go, hence the combined migration.
- Migration history re-verified 2026-12-01: still 17 applied, none failed; enquiries 4 (2 active); all lifecycle tables 0 rows.
- See `docs/production-recovery-2026-12-01.md` for service health, integrity probes, and why backups cannot be claimed here.
