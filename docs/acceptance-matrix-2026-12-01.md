# Acceptance matrix — 2026-12-01 (supersedes docs/completion-matrix-2026-11-30.md)

_Honesty contract, unchanged: no green tick without evidence. Status split used throughout:_
_**Verified** = exercised end-to-end with evidence · **Implemented (unverified)** = built & harness-checked but not independently verified · **Partial** · **Blocked (owner)** · **Not implemented**._

**Review package (2026-12-01, this round):** `docs/migration-review-2026-12-01.md` — complete technical review of the four pending migrations (exact SQL, rollback, dependencies, security analysis, live-database evidence, owner decision sheet). Migrations remain **un-applied**. Read that document before approving anything.

Evidence commands (repo):

```bash
npm ci && npm run lint && npm run typecheck && npm run build
npm run test:analytics   # 34    npm run test:guide       # 20
npm run test:dedupe      # 21    npm run test:intelligence # 39
npm run test:qualify     # 21    npm run test:e2e         # 111 (mocked)
npm run test:assistant   # 119   npm run test:integration # real preview — owner-run, see below
```

**CI at head (d259348): `quality` job green** (lint, typecheck, build, mocked e2e 111/111). Vercel check pending on the new head; Supabase preview check skipped (plan). PR #35 open, mergeable, not draft. Production untouched.

**Backup & DR mandate (2026-12-01, owner):** engineering for the KERIFEM Backup & Recovery System is complete and locally verified; see §A+. **No off-site backup exists yet; no Supabase restore drill has been run.**

## A. The 7 release-readiness items (owner directive 2026-11-30)

| #   | Item                                                     | Status                                                               | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| --- | -------------------------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `growth_campaign_attribution` fix prepared (not applied) | **Blocked (owner approval)** — SQL ready & simulation-verified       | `supabase/migrations/20261201000001_attribution_view_service_role.sql` (amended: `service_role` SELECT-only). Rolled-back simulation: grants after = postgres FULL + service_role SELECT; service_role read OK (2 enquiries); owner-JWT read denied 42501. App reads via service role (`lib/growth/attribution.ts`). Full SQL + rollback + evidence: review package §4/§9. **Not applied — needs your approval.**                                                                                       |
| 1+  | Lifecycle tables — silent zero rows (Finding B)          | **Blocked (owner approval)**                                         | 2026-12-01 probes: all 13 lifecycle tables RLS + zero policies; anon/authenticated/postgres/service_role held FULL table grants (default PUBLIC). Proposed 000004: owner policies (`growth_is_owner()`), `anon` revoked, `authenticated` narrowed to SELECT/INSERT/UPDATE (app uses no DELETE/TRUNCATE). Labeled rolled-back probes: owner CRUD OK; unrelated JWT → INSERT 42501, SELECT 0 rows; post-fix grants labeled (anon absent). Full analysis: review package §7/§8. **Not applied.**           |
| 2   | Task assignment & notifications                          | **Implemented (unverified in prod)** — mocked-e2e verified           | assignee/priority/`closed_at` on `growth_tasks`; append-only `growth_task_assignments`; `growth_notifications` with read/unread; `growth_notification_preferences` singleton (email digest hard-wired off); `/admin/growth-os/notifications` inbox; header unread badge; assignment + status + notification flows; activity trigger records (duplicate/lost manual inserts removed in d68561f). Migration 000002 simulation-verified (owner flows + widened CHECK verified) — **not applied**. E2E §14. |
| 3   | Document management                                      | **Implemented (unverified in prod)** — mocked-e2e verified           | Private bucket `growth-os-documents` (no policies on `storage.objects` — service-role-only bytes, 120 s signed URLs, 10 MB, 13-type MIME allow-list at bucket+table+app); `growth_documents` + `growth_document_events`; soft delete; audit (uploaded/downloaded/deleted); prospect & project panels. Migration 000003 simulation-verified — **not applied**. E2E §14 covers flow. Residual notes in review package §6.5 (entity_id existence, byte-sniffing, restore action — optional follow-ups).    |
| 4   | Real integration tests                                   | **Blocked (owner/platform)** — real suite written, mocked suite kept | `scripts/integration/real-preview-check.mjs` + `docs/integration-testing.md`. Refuses production ref. Supabase branching = HTTP 402 (Pro plan). **Not run — no real-persistence claim.** Mocked e2e 111/111.                                                                                                                                                                                                                                                                                            |
| 5   | Backup / recovery readiness                              | **Blocked (owner — dashboard)** — exact path documented              | `docs/production-recovery-2026-12-01.md` §2/§4 (updated) with dashboard path **Database → Backups** (`…/database/backups/scheduled`) and **Database → Backups → Point in Time** (`…/backups/pitr`); docs verified 2026-12-01 (Pro 7d / Team 14d / Enterprise 30d daily; Free = none; storage bytes NOT in DB backups). Evidence gathered: prod healthy, 17 migrations consistent. **No backup claim; no restore/rehearsal. Owner must confirm and paste outcome.**                                      |     | **2026-12-01 update:** pipeline built & locally verified (§A+); off-site backup still missing — status unchanged pending destination + first verified run |
| 6   | Visual QA (real browser)                                 | **Verified (browser), public + unauthenticated only**                | `docs/qa-2026-12-01.md` re-scoped: stratum 1 public-page browser QA ✅ (19 routes ×2 viewports, legal, reduced-motion, post-navigation) · stratum 2 unauthenticated admin gating ✅ (9 URLs → sign-in) · stratum 3 **authenticated admin UI — OUTSTANDING (not executed)** · stratum 4 mocked e2e 111/111 (not integration) · stratum 5 real integration — blocked (402). Sole console error = Google Fonts (environmental).                                                                            |
| 7   | This matrix                                              | ✅                                                                   | This file. PR #35 open; no merge/promote without approval.                                                                                                                                                                                                                                                                                                                                                                                                                                              |

## A+. Backup & disaster recovery (owner mandate 2026-12-01; PR #35 branch, directory-isolated)

**Release gate: Backup & DR is a mandatory acceptance gate.** No production promotion or
client onboarding may be claimed while this section shows outstanding items.

Artifacts: `docs/backup-runbook-2026-12-01.md` · `docs/backup-recovery-runbook-2026-12-01.md` ·
`docs/backup-destinations-2026-12-01.md` · `docs/backup-acceptance-2026-12-01.md` ·
`scripts/backup/` (orchestrator, restore tool, adapters, tests) · `.github/workflows/backup.yml` ·
proposed migration `20261201000005_backup_runs.sql` (NOT applied) · admin UI `app/admin/backup/`.

| Layer          | What is backed up                                                                                                                                                 | Evidence                                                                                                                                                                                                                                  |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Database       | `public` schema fully (tables, indexes, constraints, triggers, functions, RLS, grants) + migration history; **auth excluded by owner decision**                   | pgserver PG16 local drill: real migrations + seed (₦/newlines/quotes) → encrypted backup → second DB: 34/34 tables, 34 policies, 15 functions, row counts equal, RLS probes PASS (owner 4 rows / unrelated authenticated 0 / anon denied) |
| Storage        | bytes + metadata + bucket config, independent of DB dump                                                                                                          | mock Storage REST round-trip PASS (bytes, checksums, bucket visibility); live snapshot **not yet run**                                                                                                                                    |
| Encryption     | AES-256-GCM (`KERIFEMBK1`), SHA-256 sidecar + in-manifest, read-back verification, no plaintext fallback (KLC silent-fallback defect deliberately not reproduced) | unit + integration PASS                                                                                                                                                                                                                   |
| Retention      | daily 7 / weekly 4 / monthly 12; newest **verified** backup undeletable; dry-run default                                                                          | unit PASS                                                                                                                                                                                                                                 |
| Scheduling     | GitHub Actions cron 02:30 UTC; dispatch + admin button (owner-confirmed)                                                                                          | configured; never run live                                                                                                                                                                                                                |
| Restore target | disposable project only; production ref refused; non-empty target refused without `--wipe-target`                                                                 | implemented + local two-database drill PASS                                                                                                                                                                                               |

**Outstanding (blocking any DR claim):**

1. Owner selects off-site destination + adds secrets (`docs/backup-destinations-2026-12-01.md`) — none configured, zero bytes stored off-site.
2. Apply migration `20261201000005_backup_runs.sql` (dashboard ledger) — pending approval.
3. First scheduled/dispatched run produces a **verified** off-site artifact.
4. Disposable Supabase restore drill per `docs/backup-recovery-runbook-2026-12-01.md` — PENDING owner authorisation; local-PG results do **not** count as Supabase evidence.
5. Retention applied against a real artifact history (currently dry-run only).

## B. Baselines (unchanged)

analytics 34 · dedupe 21 · qualify 21 · assistant 119 · guide 20 · intelligence 39 · **e2e 111**

## C. P-levels from the 2026-11-30 mandate, restated

| Req                                                                                | Status                                             | Note                                                                                                      |
| ---------------------------------------------------------------------------------- | -------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Visitor→analytics→enquiry→prospect→opportunity→proposal→project→retention pipeline | **Implemented (unverified in prod)**               | mocked-e2e verified (harness); prod pipeline unexercised                                                  |
| Analytics finish line (ranges/sessions/engagement/attribution/conversion)          | **Implemented (unverified)**                       | zero production events until merge/promotion/traffic                                                      |
| Deterministic GrowthOS intelligence                                                | **Implemented & unit-verified** (39 assertions)    | no paid APIs                                                                                              |
| Visual & motion (typography, aurora grid, reduced-motion, funnel pages)            | **Verified 2026-12-01** (public + unauthenticated) | owner spot-check of authenticated screens outstanding                                                     |
| PDF/print proposals & client updates                                               | **Implemented (unverified in print)**              | print CSS → browser save-as-PDF                                                                           |
| Revision history UI                                                                | **Implemented (unverified)**                       | e2e §8 covers version bumps                                                                               |
| Task assignment & notifications                                                    | see A2                                             |                                                                                                           |
| Document management                                                                | see A3                                             |                                                                                                           |
| Backup/recovery verification                                                       | see A5                                             |                                                                                                           |
| Production schema review & rollback docs                                           | **Done**                                           | `docs/production-schema-review-2026-11-30.md` + `docs/production-recovery-2026-12-01.md` + review package |
| Integration health monitoring                                                      | **Implemented**                                    | Settings panel = booleans only                                                                            |
| Live enquiry test (sends owner email)                                              | **Blocked (owner approval)**                       | never executed without approval                                                                           |
| Production deployment                                                              | **Blocked (owner approval)**                       | PR #35 open, CI green at head; promotion separate                                                         |

## D. Migration review queue (all additive, all NOT applied)

Each migration: exact SQL + rollback + dependencies + evidence in `docs/migration-review-2026-12-01.md` (§4–§7). Simulation-verified inside rolled-back transactions on the live schema.

| File                                                   | Purpose                                                                                             | Risk                                                                   | Rollback                                            |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | --------------------------------------------------- |
| `20261201000001_attribution_view_service_role.sql`     | revoke PUBLIC/anon/authenticated on the view; `service_role` SELECT only; restate security_invoker  | Very low; privileges only, no data                                     | re-grant block (header/review §4.6)                 |
| `20261201000002_task_assignment_notifications.sql`     | tasks assignee/priority/closed_at; assignments history; in-app notifications; preferences singleton | Low; new objects + widened CHECKs                                      | drop new objects + restore CHECKs (review §5.6)     |
| `20261201000003_document_management.sql`               | private bucket `growth-os-documents` + `growth_documents` + `growth_document_events`                | Low; bucket private; **no storage policies — bytes service-role only** | drop tables; delete bucket when empty (review §6.7) |
| `20261201000004_growthos_lifecycle_owner_policies.sql` | owner policies on 13 lifecycle tables; PUBLIC/anon revoked; authenticated SELECT/INSERT/UPDATE only |

| `20261201000005_backup_runs.sql` | backup run ledger (`growth_backup_runs`): owner-read SELECT, no client writes; feeds `/admin/backup` dashboard | Very low; new table, no data changes | `drop table public.growth_backup_runs` |

## E. This round’s defects found & fixed (code only, commits d68561f + 6cb5cf1)

- **Silent-zero enquiries counts** — owner-JWT count against zero-policy `enquiries` always returned 0 (business-summary CSV + analytics page showed “0 enquiries”). Fixed via service-role `enquiriesActiveCount()` (null → “not measured”).
- **Activity-log double-write/silent-drop** — manual `task_created` duplicated the trigger; manual `task_status_changed` violated the CHECK constraint and was silently swallowed. Manual inserts removed; trigger is now the single writer; DB-level `task_assigned`/`document_*` events allowed by the widened CHECK.
- **`lib/enquiry-store.ts` now `import 'server-only'`** (holds service key).
- **Silent-zero counts/pipeline were the exact same failure class as Finding B** — approval of 000004 closes the remainder on the lifecycle tables.

## E2. Second-pass security review (2026-12-01, owner-requested; PR #35, migrations still unapplied)

| Check                                                                           | Result                                                                                                                                                                                                                                                          | Evidence                          |
| ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| PUBLIC privilege inheritance on the 13 lifecycle tables                         | **None exists** — verified at ACL level (`relacl`, `pg_default_acl`: zero empty-grantee entries; grants come from explicit Supabase default privileges, not PUBLIC). Migration 000004 now also `revoke all … from public` per table (no-op today; future-proof) | review package §7a.1              |
| Effective privileges after 000004 (rolled-back, labeled, all 13 tables uniform) | `anon` = none · `authenticated` = **INSERT, SELECT, UPDATE** (no DELETE/TRUNCATE/REFERENCES/TRIGGER/MAINTAIN) · `service_role`/`postgres` = FULL (`arwdDxtm`)                                                                                                   | §7a.2                             |
| DELETE/TRUNCATE/REFERENCES/TRIGGER via inherited or direct grants               | **not reachable** for anon/authenticated; PG17 `MAINTAIN` included in revocations                                                                                                                                                                               | §7a.2, §7a.6                      |
| Owner identity vs unrelated authenticated users                                 | owner JWT → full row access under `growth_is_owner()`; unrelated synthetic JWT → 0 rows on all probed tables, UPDATE 0 rows, INSERT → 42501 (policy); `growth_is_owner()` → false                                                                               | §7a.3                             |
| `growth_is_owner()` hardening                                                   | SECURITY DEFINER, `SET search_path TO ''`, STABLE, owner `postgres`, ACL `{postgres=X, authenticated=X}` (EXECUTE only, no PUBLIC), pins confirmed email + non-null `email_confirmed_at` against `auth.users`                                                   | §7a.4                             |
| DELETE required by app on lifecycle tables?                                     | **No** — zero `.delete()` call sites; hard delete only via security-definer `growth_delete_prospect` (owner-checked) + `ON DELETE CASCADE`                                                                                                                      | §7a.5                             |
| Migration status                                                                | 000004 re-amended (PUBLIC revoke) + re-simulated rolled-back; all four remain **unapplied**                                                                                                                                                                     | migration file; review package §7 |

## F. Explicit non-claims

- No off-site backup exists. The backup pipeline is implemented and locally verified; absence of an off-site copy and absence of a Supabase restore drill are explicit non-claims until those steps complete (§A+). Storage bytes are never covered by DB backups regardless.
- No real (non-mock) persistence/RLS/auth has been exercised anywhere; the preview path is blocked (402).
- Authenticated admin UI has not been browser-verified; mocked e2e only, explicitly not integration.
- Nothing was applied to production, emailed, merged, deployed, or paid.

## Owner actions required (in order)

1. **Read `docs/migration-review-2026-12-01.md`** — and `docs/backup-acceptance-2026-12-01.md` (backup gate, §A+). Approve the five migrations per-migration (any subset; 000005 powers the backup dashboard).
   1b. **Choose the backup destination** (GitHub Releases / Backblaze B2 / Cloudflare R2 — zero-budget options documented) and add the secrets in GitHub; then dispatch one backup and confirm it verifies.
   1c. **Authorise the disposable-project restore drill** (new throwaway Supabase project; never production) per `docs/backup-recovery-runbook-2026-12-01.md`.
   (incl. §7a second-pass security verification); approve/reject the four migrations per-migration (all optional, any subset).
2. Confirm backups in the dashboard (A5, exact path above) and paste the outcome.
3. Decide on preview branching (plan upgrade) or a throwaway preview project → then `npm run test:integration` (A4).
4. Merge PR #35 when satisfied; **promotion is a separate approval**.
5. Optional: approve a live enquiry test (sends you one real email).
