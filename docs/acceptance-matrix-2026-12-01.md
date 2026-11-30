# Acceptance matrix — 2026-12-01 (supersedes docs/completion-matrix-2026-11-30.md)

_Honesty contract, unchanged: no green tick without evidence. Status split used throughout:_
_**Verified** = exercised end-to-end with evidence · **Implemented (unverified)** = built & unit/harness-checked but not independently verified · **Partial** · **Blocked (owner)** · **Not implemented**._

Evidence commands (repo):

```bash
npm ci && npm run lint && npm run typecheck && npm run build
npm run test:analytics   # 34    npm run test:guide       # 20
npm run test:dedupe      # 21    npm run test:intelligence # 39
npm run test:qualify     # 21    npm run test:e2e         # 111 (mocked)
npm run test:assistant   # 119   npm run test:integration # real preview — owner-run, see below
```

## A. The 7 release-readiness items (owner directive 2026-11-30)

| #   | Item                                                     | Status                                                               | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| --- | -------------------------------------------------------- | -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `growth_campaign_attribution` fix prepared (not applied) | **Blocked (owner approval)** — SQL ready                             | `supabase/migrations/20261201000001_attribution_view_service_role.sql`. Verified live, read-only: view is `security_invoker=true` already; grants are anon/authenticated/service_role/postgres FULL CRUD; any non-privileged read errors 42501 (no data leaks today). App now reads it via service role (`lib/growth/attribution.ts`) so admin keeps working post-revoke. Effect + rollback + exact SQL in the migration header. **Not applied — needs exact-SQL approval.**                                                                          |
| 1+  | Newly found, same class (Finding B)                      | **Blocked (owner approval)**                                         | 2026-12-01 probes: lifecycle tables have RLS + **zero policies**, so the owner JWT silently sees **0 rows** on proposals/projects/analytics counts/etc. Fix prepared: `20261201000004_growthos_lifecycle_owner_policies.sql` (owner policies mirroring foundation + revoke anon). Not applied.                                                                                                                                                                                                                                                        |
| 2   | Task assignment & notifications                          | **Implemented (unverified in prod)** — mocked-e2e verified           | assignee/priority/`closed_at` on `growth_tasks`; append-only `growth_task_assignments`; `growth_notifications` with read/unread; `growth_notification_preferences` singleton (email digest hard-wired off); in-app inbox `/admin/growth-os/notifications`; header unread badge; create/assign/status actions with activity records; “Record due/overdue alerts” manual sweep. Migration `20261201000002…` **not applied**. E2E §14: assignment, history, notifications, read/unread verified against mock. Prod behaviour pending migration approval. |
| 3   | Document management                                      | **Implemented (unverified in prod)** — mocked-e2e verified           | Private bucket `growth-os-documents` (no public access, 10 MB, MIME allow-list, NO storage policies → owner-check + server-signed URLs only); `growth_documents` + `growth_document_events` (audit: uploaded/downloaded/deleted); soft delete; prospect & project panels; signed-URL downloads (120 s). Migration `20261201000003…` **not applied** (bucket + tables). E2E §14 covers upload→list→download→soft delete→audit.                                                                                                                         |
| 4   | Real integration tests                                   | **Blocked (owner/platform)** — real suite written, mocked suite kept | `scripts/integration/real-preview-check.mjs` + `docs/integration-testing.md`. Refuses the production ref; nothing sends customer comms. Cannot run: Supabase branching = HTTP 402 entitlement_required (plan-gated); no preview project exists. **Not run — no real-persistence claim is made.** Mocked e2e grown 86 → 111 checks, 0 failures.                                                                                                                                                                                                        |
| 5   | Backup / recovery readiness                              | **Blocked (owner — dashboard)** — evidence gathered, gap documented  | `docs/production-recovery-2026-12-01.md`. Verified: project ACTIVE_HEALTHY, all 5 services healthy, 17 migrations applied & consistent, row counts consistent (enquiries 4: 2 active). NOT verifiable via authorised integration: backup existence/time/retention/PITR. Recovery procedure documented; never rehearsed. **No backup claim made.** Owner must confirm in dashboard → paste result.                                                                                                                                                     |
| 6   | Visual QA (real browser)                                 | **Verified (browser), anonymous surfaces only**                      | `docs/qa-2026-12-01.md` + `results.json` + 7 screenshots. Headless Chromium on the production build: 19 public routes ×2 viewports (1440/390), 7 service pages, legal pages, admin auth-gating (all land on sign-in), reduced-motion pass, post-navigation visibility, zero page errors, zero horizontal overflow. Sole console error = Google Fonts unreachable from this sandbox (environmental; production reachable; layout unaffected). **Authenticated admin surfaces not browser-tested** (no credentials).                                    |
| 7   | This matrix                                              | ✅                                                                   | This file. PR #35 remains open; no merge/deploy without final approval.                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |

## B. Baselines (unchanged)

analytics 34 · dedupe 21 · qualify 21 · assistant 119 · guide 20 · intelligence 39 · **e2e 111**

## C. P-levels from the 2026-11-30 mandate, restated

| Req                                                                                | Status                                                     | Note                                                                                     |
| ---------------------------------------------------------------------------------- | ---------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Visitor→analytics→enquiry→prospect→opportunity→proposal→project→retention pipeline | **Implemented (unverified in prod)**                       | mocked-e2e verified (harness)                                                            |
| Analytics finish line (ranges/sessions/engagement/attribution/conversion)          | **Implemented (unverified)**                               | zero production events until merge/promotion/traffic                                     |
| Deterministic GrowthOS intelligence                                                | **Implemented & unit-verified** (39 assertions)            | no paid APIs                                                                             |
| Visual & motion (typography, aurora grid, reduced-motion, funnel pages)            | **Verified 2026-12-01** (anonymous surfaces; mobile 390px) | owner spot-check still recommended                                                       |
| PDF/print proposals & client updates                                               | **Implemented (unverified in print)**                      | print CSS → browser save-as-PDF                                                          |
| Revision history UI                                                                | **Implemented (unverified)**                               | e2e §8 covers version bumps                                                              |
| Task assignment & notifications                                                    | see A2                                                     |                                                                                          |
| Document management                                                                | see A3                                                     |                                                                                          |
| Backup/recovery verification                                                       | see A5                                                     |                                                                                          |
| Production schema review & rollback docs                                           | **Done**                                                   | `docs/production-schema-review-2026-11-30.md` + `docs/production-recovery-2026-12-01.md` |
| Integration health monitoring                                                      | **Implemented**                                            | Settings panel = booleans only                                                           |
| Live enquiry test (sends owner email)                                              | **Blocked (owner approval)**                               | never executed without approval                                                          |
| Production deployment                                                              | **Blocked (owner approval)**                               | PR #35 open, CI green at head                                                            |

## D. Migration review queue (all additive, all NOT applied)

| File                                                   | Purpose                                                                                              | Risk                                                                      | Rollback                              |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- | ------------------------------------- |
| `20261201000001_attribution_view_service_role.sql`     | revoke PUBLIC/anon/authenticated on the view; grant SELECT to service_role; restate security_invoker | Very low; admin code already switched to service-role reads               | re-grant `public` (see file header)   |
| `20261201000002_task_assignment_notifications.sql`     | tasks assignee/priority/closed_at; assignments history; in-app notifications; preferences singleton  | Low; new tables + one CHECK widening (’open,done’→+in_progress,cancelled) | drop new tables/columns (see header)  |
| `20261201000003_document_management.sql`               | private bucket + growth_documents + growth_document_events                                           | Low; bucket private; no storage policies                                  | drop tables; delete bucket when empty |
| `20261201000004_growthos_lifecycle_owner_policies.sql` | owner policies on 15 lifecycle tables; revoke anon grants                                            | Low; policies only widen the OWNER’s visibility (currently zero)          | drop the 13 policies (see header)     |

## E. Explicit non-claims

- No backup exists-or-doesn’t; must be confirmed by the owner in the dashboard.
- No real (non-mock) persistence/RLS/auth has been exercised anywhere; the preview path is blocked (402).
- Authenticated admin UI has not been screenshot-verified; mocked e2e only.
- Nothing was applied to production, emailed, merged, or deployed.

## Owner actions required (in order)

1. Approve/reject the four migrations (D) — exact SQL in each file header; I apply none without you.
2. Confirm backups in dashboard (A5) and paste the outcome into the handover doc.
3. Decide on preview branching (upgrade plan) or a throwaway preview project → then `npm run test:integration` (A4).
4. Merge PR #35 when satisfied; promotion remains a separate approval.
5. Optional: approve a live enquiry test (sends you one real email).
