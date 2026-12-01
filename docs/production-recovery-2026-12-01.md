# Production recovery readiness — evidence, procedure, owner actions (2026-12-01)

_Project: `enhvqlqsuulfjyvmqxxv` (“Kerifem Enquiries”), eu-west-1, Postgres 17.12, GA channel._
_Method: Supabase connector (authorised read-only tools) + repository review. **No backup exists that I can see — none is claimed.**_

## 1. What was verified directly (with evidence)

| Check                  | Evidence (connector, 2026-12-01 unless noted)                                                                                                                                     | Result                                        |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| Project status         | `get_project` → `status: ACTIVE_HEALTHY`, created 2026-11-21, PG 17.12                                                                                                            | ✅ healthy                                    |
| Service health         | `get_project_health` → auth (GoTrue v2.199.0), db, pooler, rest, storage — all `healthy: true`                                                                                    | ✅ healthy                                    |
| Migration history      | `list_migrations` → 17 applied (20261121150119 … 20261130173246), none failed/pending                                                                                             | ✅ complete & consistent with repo            |
| Row counts / integrity | `execute_query` → enquiries 4 (2 active / 2 recycled), growth_prospects 0, growth_tasks 0, growth_projects 0, growth_proposals 0, growth_opportunities 0, site_analytics_events 0 | ✅ consistent with 2026-11-30 review          |
| Attribution view       | `reloptions = {security_invoker=true}`; grants anon/authenticated FULL CRUD (Phase 1 fix prepared, NOT applied)                                                                   | ⚠️ known issue, fix pending approval          |
| Lifecycle tables       | RLS enabled, zero policies → owner JWT sees 0 rows silently (Finding B; fix prepared, NOT applied)                                                                                | ⚠️ known gap, fix pending approval            |
| Branching / PITR       | `create_branch` → HTTP 402 `entitlement_required` (Pro plan required); get_project does not expose plan/backups                                                                   | ⛔ preview & PITR unavailable on current plan |

## 2. What could NOT be verified (and is NOT claimed)

- **Backups.** Backup configuration (daily snapshots, retention window, PITR add-on, latest successful backup time) lives only in the Supabase dashboard. The connector has no backups endpoint, and I have not seen the dashboard. **I cannot confirm that any backup exists, when it last ran, or what it covers.** Claiming otherwise would be fabrication.
  - **Exact place to check (verified against Supabase docs 2026-12-01):** Dashboard → project `enhvqlqsuulfjyvmqxxv` → **Database → Backups** (scheduled; URL pattern `…/dashboard/project/_/database/backups/scheduled`). For PITR (paid add-on, Pro+): **Database → Backups → Point in Time** (`…/dashboard/project/_/database/backups/pitr`). Retention windows per docs: Pro = 7 days of daily backups, Team = 14, Enterprise = 30; **Free plan has no managed backups** (use `supabase db dump` off-site). This project runs PG 17.12 (physical backups are default on PG ≥ 15.8.1.079). **Database backups never include Storage API object bytes** — only metadata; uploaded documents (if/when migration 000003 is approved) are not covered by any DB backup. Enabling PITR replaces daily backups; restoring makes the project inaccessible; deleting a project deletes its backups. None of this was attempted.
- **PITR.** Not evidenced. Branching failed with 402 (plan-gated), which is strong but not conclusive evidence about PITR entitlements — Plan features change; only the dashboard or billing page can confirm.
- **Backup≠restore drill.** No restore has been rehearsed against a scratch target (branching blocked; a throwaway project would cost money and needs owner approval).

## 3. Recovery procedure (if production data is lost/corrupted)

Order of preference:

1. **Dashboard restore** — Supabase dashboard → Database → Backups → restore the latest snapshot to a new project (preferred; original project untouched), verify data, then point Vercel env (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_SUPABASE_URL`, publishable/anon key) at the restored project and redeploy. _Requires that a backup actually exists — see owner action A._
2. **PITR restore** — if the plan + PITR add-on is enabled: dashboard → **Database → Backups → Point in Time** (`…/dashboard/project/_/database/backups/pitr`) → select timestamp before the incident. _Not verified — see owner action A. Docs: ~2-minute WAL cadence (RPO ≈ 2 min); PITR replaces daily backups._
3. **Logical export salvage** — if only partial data is needed: `pg_dump` from the affected project (owner credentials) or SQL via the SQL editor; the recycle bin (`enquiries.deleted_at`) may hold “deleted” enquiries recoverable in place.
4. **Rebuild schema from repo** — migrations in `supabase/migrations/` (17 applied + 4 pending PR #35 fixes) recreate the exact schema on a fresh project. Data recovery still depends on (1) or (2) — the repo holds no customer data, by design.
5. **Application rollback** — Vercel instant rollback of the deployment; repo `main` history (`a707f8f` base…) for code-level reversion.

Target RPO/RTO: **unknown until backups are confirmed** — do not quote figures.

## 4. Owner actions required to close this item

A. **Confirm backups (5 minutes, dashboard):** Supabase Dashboard → project `enhvqlqsuulfjyvmqxxv` → **Database → Backups** (scheduled) and, if shown, **Database → Backups → Point in Time**. Record here or in `docs/cto-handover-2026-11-30.md`: (i) last successful backup timestamp, (ii) retention window (expect 7/14/30d by plan), (iii) whether the plan is Free vs Pro/Team, (iv) whether PITR is enabled and the earliest/latest recovery points, (v) the restore option actually available to you. Do not paste tokens or keys. Nothing will be restored, changed, or enabled by this check.
B. **Approve (or reject) the four pending additive migrations** in PR #35 (see `supabase/migrations/20261201000001…000004`). Nothing is applied without you.
C. **Decide on a restore rehearsal** (optional, costs a scratch project) or accept the risk in writing.
D. **Storage bucket** `growth-os-documents` (document management) does not exist yet — created by pending migration 20261201000003 if you approve it.

## 5. Gaps carried forward honestly

- Item 5 is **blocked on owner action A**; no completion claim is made.
- Recovery has never been rehearsed (section 2).
- The 4 pending migrations are not applied; production therefore still has the attribution-view PUBLIC grant and the silent-zero-rows lifecycle gap until you decide.
