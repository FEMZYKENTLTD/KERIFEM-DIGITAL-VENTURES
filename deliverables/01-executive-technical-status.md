# KERIFEM DIGITAL VENTURES — Executive Technical Status Report

**Generated:** 2026-12-02 (UTC) · **Historical branch snapshot:** `arena/5c8774ef-kerifem-digital-ventures` (local HEAD `a707f8f` = merge PR #31) · **origin/main:** `4117046` = merge PR #35 · **Supabase project:** `enhvqlqsuulfjyvmqxxv` (PG 17.12, eu-west-1)

> **Superseded historical snapshot — not current production status or authorization.** The “no migration applied” and GrowthOS impairment statements below reflect the 2026-12-02 cutoff. The later owner instruction authorized D1 and D8, and the current report records the 28-row ledger, application evidence, and unresolved provenance/timestamp caveat. Current independent incidents remain `main` / `MIGRATIONS_FAILED` (cause unverified) and `supabase_admin` future-object defaults (unresolved); healthy services do not clear either. See `docs/production-migration-execution-2026-12-06.md` and the support escalation. Nothing in this old report authorizes action.

---

## 1. Headline

| Area                                                                            | State                                                                                                                                                                                                                                 | Blocker?                 |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| Public website                                                                  | Operational — 26 public routes HTTP 200, desktop+mobile, reduced-motion                                                                                                                                                               | No                       |
| Admin sign-in / route protection                                                | Operational — all `/admin/*` URLs redirect to sign-in                                                                                                                                                                                 | No                       |
| GrowthOS lifecycle (prospects, tasks, pipeline, proposals, projects, analytics) | **Partially impaired** — prospect CRUD works; 13 lifecycle tables render **silently empty** under the owner JWT (000004 not applied); task status changes to `in_progress`/`cancelled` fail with `notice=failed` (000002 not applied) | **Yes**                  |
| GrowthOS notifications & documents                                              | **Unavailable** — tables + bucket not present remotely (000002/000003 not applied)                                                                                                                                                    | **Yes**                  |
| `growth_activity` audit writes                                                  | **Silently failing** — app-level inserts (task*assigned, document_uploaded, document_deleted, 8 crm*\* events) refused by missing INSERT policy + CHECK-constraint gaps; swallowed by try/catch                                       | **Yes (data-integrity)** |
| Backup / DR                                                                     | **Not ready** — zero off-site bytes; `growth_backup_runs` ledger (000005) not applied; destination not provisioned; cron suspended                                                                                                    | **Yes**                  |
| CI / tests                                                                      | Green locally: `test:backup` 6/6 PASS; prior CI run 46752523904 success; mocked e2e 111/111                                                                                                                                           | No                       |
| PR #36 (repo-quality/docs PR)                                                   | Open/unmerged on GitHub; **not present in this local tree** (local tree is at `a707f8f`); merging = push to `main` = automatic production build + promotion (no ignore mechanism)                                                     | Decision pending         |

**Most important outstanding blockers (in order):**

1. Owner decision on migrations 000001–000005 (none approved → GrowthOS stays impaired).
2. `growth_activity` RLS INSERT gap (decision F) — silent audit-data loss.
3. Backup destination provisioning + first verified off-site backup (G1–G5).
4. PR #36 merge timing — equals an automatic production no-op rebuild + promotion (decision H).

---

## 2. What is working today (verified)

- **Public site:** 19 public routes + 7 service pages + legal pages all HTTP 200 on desktop & mobile, with reduced-motion variants. Sole console error = Google Fonts CDN unreachable from this sandbox (environmental; reachable in production). `[LOCAL] docs/qa-2026-12-01/results.json`
- **Admin authentication:** `requireOwner()`/`ownerSession()` gate every admin action; all 9 sampled `/admin/*` URLs redirect to sign-in when unauthenticated. `[SRC] lib/admin-auth.ts · [LOCAL] qa results`
- **Prospect CRUD:** `saveProspect`/`changeStage`/`deleteProspect` write `growth_prospects`; audit via `growth_log_prospect` trigger. `[SRC] app/admin/growth-os/actions.ts`
- **Enquiry counting (post-fix):** `enquiriesActiveCount()` reads via service role (HEAD + `Prefer: count=exact`); returns `null` (not a fabricated `0`) on failure. `[SRC] lib/enquiry-store.ts`
- **Storage layer:** `growth-documents.ts` enforces 10 MB cap, 13-type MIME allow-list, filename sanitization, `x-upsert: false`, 120 s signed URLs after `requireOwner()`. `[SRC] lib/growth-documents.ts`
- **Backup crypto/tests:** AES-256-GCM + SHA-256, destination-safety gate F9 (fail-closed), `test:backup` **6/6 PASS locally**. `[LOCAL] npm run test:backup`
- **Supabase connector read-only access confirmed.** `[CONNECTOR] validate_credential success`

---

## 3. What is impaired / unavailable (verified)

| Feature                                                                   | Gap                                                                               | Required migration | Evidence                                                           |
| ------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | ------------------ | ------------------------------------------------------------------ |
| Lifecycle screens (pipeline, proposals, projects, retention, onboarding)  | 13 tables have RLS + **zero policies** → owner JWT sees 0 rows silently           | 000004             | `[PROD-RO] migration-review §7.4` + `[SRC] 000004.sql`             |
| Task status `in_progress`/`cancelled` + `closed_at`/`assignee`/`priority` | `growth_tasks` remotely = 8 base columns, status check `(open,done)` only         | 000002             | `[SRC] task-actions.ts` + `[PROD-RO] remote schema`                |
| Notifications inbox / unread badge / due-overdue sweep                    | `growth_notifications` / `_task_assignments` / `_notification_preferences` absent | 000002             | `[SRC] lib/growth-notifications.ts`                                |
| Document upload/download/soft-delete + audit events                       | `growth_documents` / `growth_document_events` absent; bucket absent               | 000003             | `[SRC] document-actions.ts` + `[PROD-RO] storage.buckets = 0 rows` |
| Backup run ledger on `/admin/backup`                                      | `growth_backup_runs` absent                                                       | 000005             | `[SRC] 000005.sql`                                                 |
| Attribution view least-privilege                                          | Wide PUBLIC/anon/authenticated grants persist                                     | 000001             | `[PROD-RO] migration-review §2.5`                                  |

---

## 4. Evidence key

| Label            | Meaning                                                                                               |
| ---------------- | ----------------------------------------------------------------------------------------------------- |
| `[PROD-RO]`      | Verified through production read-only inspection (Supabase connector, project `enhvqlqsuulfjyvmqxxv`) |
| `[SRC]`          | Verified through source-code inspection (repo working tree)                                           |
| `[LOCAL]`        | Verified through local execution or tests (this sandbox)                                              |
| `[PREVIEW]`      | Verified through preview deployment                                                                   |
| `[INFERRED]`     | Inferred but not directly tested                                                                      |
| `[NOT-VERIFIED]` | Not yet verified                                                                                      |

---

## 5. Standing constraints (honoured — nothing executed)

No SQL executed against production; no migrations applied/repaired/renamed; no `migration list/repair/reset`; no deploy/promote/rollback; no PR merge; no production backup/restore; no new paid infra/Supabase projects; no credentials created/exposed/stored; no destructive operations; migrations 000001–000005 and proposed 000006 **not approved**. Cron suspended.

---

## 6. Immediate next step

Owner written approval required for the decisions in `deliverables/11-owner-approval-register.md` (items A–I, incl. decision F on `growth_activity` INSERT and decision H on PR #36 timing). No execution proceeds without per-item written approval.
