# KERIFEM DIGITAL VENTURES — Migration Decision Package (000001–000005)

**Generated:** 2026-12-02 (UTC) · Historical proposal snapshot; not current approval or application status. At that cutoff, migrations 000001–000005 were presented as proposed. The owner instruction recorded 2026-12-06 later authorized D8; the current 28-row ledger contains their rows, and earlier execution/catalog evidence supports application. Exact execution chronology and the stored-comment conflict are documented in `docs/production-migration-execution-2026-12-06.md`. Do not follow any proposal/pending wording below as a current instruction. SQL was byte-verified against the repository at package creation (SHA-256 in `docs/migration-decision-sheet-2026-12-01.md`).

> Application order (any order works mechanically): **000001 → 000005 → 000002+000003 (same sitting) → 000004**. Rollback is the reverse, with the 000002↔000003 shared-constraint rule. Each migration runs inside a single `begin/commit` transaction. Fix-forward preferred over rollback.

---

## Dependency graph

```
000001 attribution-view privileges ──── independent (DCL, 1 view)
000004 lifecycle owner policies ─────── independent (policy+DCL ×13 tables)
000002 tasks/notifications ┐ shared idempotent
000003 documents            ┘ growth_activity_event_check widening (identical)
000005 backup-runs ledger ──── independent (1 table + RLS)
```

**000002 ↔ 000003 shared contract** (byte-identical widening block):

```sql
alter table public.growth_activity drop constraint if exists growth_activity_event_check;
alter table public.growth_activity add constraint growth_activity_event_check
  check (event in ('created','updated','stage_changed','research_added',
    'task_created','task_updated','agent_completed','agent_failed',
    'task_assigned','document_uploaded','document_deleted'));
```

Rules: (1) applying one without the other is safe (second is a no-op on same list); (2) **never** restore the narrow 8-event check when only one of them is rolled back; (3) restore the 8-event check only when BOTH are rolled back AND PR #35 audit-event code is reverted/disabled AND `count(growth_activity where event in ('task_assigned','document_uploaded','document_deleted')) = 0`; (4) constraint change takes a brief `ACCESS EXCLUSIVE` lock on `growth_activity` — run outside business hours, verify no long-running transaction holds it first.

---

## Per-migration recommendations

### 000001 — `attribution_view_service_role.sql` (sha256 `04b0a288…`) · Risk: **VERY LOW** · Data: none

| Field          | Detail                                                                                                                                                                                                               |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| What it does   | Revokes all on `growth_campaign_attribution` from public/anon/authenticated; `service_role` → SELECT only; restates `security_invoker=on`.                                                                           |
| Blast radius   | None for app — `lib/growth/attribution.ts` already reads via service role (analytics page, business-summary route, both owner-gated). Non-service roles already fail 42501 today. `[PROD-RO: migration-review §4.4]` |
| Rollback       | Re-grant block (file header) + revert 2 call sites. No data loss.                                                                                                                                                    |
| Recommendation | **APPROVE** (first). Hygiene + attack-surface reduction.                                                                                                                                                             |
| Decision       | **C**                                                                                                                                                                                                                |

### 000002 — `task_assignment_notifications.sql` (sha256 `4a9565b8…`) · Risk: **MEDIUM** · Data: new tables only

| Field          | Detail                                                                                                                                                                                                                                                                                                                                                                                                                       |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| What it does   | Widens `growth_activity_event_check` (shared with 000003); adds `growth_tasks.assignee/priority/closed_at` (NOT NULL defaults, existing rows valid); widens status check to `(open,in_progress,done,cancelled)`; creates `growth_task_assignments`, `growth_notifications`, `growth_notification_preferences`; RLS owner-only; grants `authenticated` exactly what app uses. `email_digest` defaults false, read by nothing. |
| Coupling       | Required for PR #35 tasks end-to-end. Without it: `setTaskStatus('in_progress'\|'cancelled')` fails → `notice=failed`; notifications/history silent.                                                                                                                                                                                                                                                                         |
| Rollback       | Drops new tables/columns; re-narrows status check (fails if rows are `in_progress`/`cancelled` — update to `open` first). Loses post-apply assignment/notification data only.                                                                                                                                                                                                                                                |
| Recommendation | **APPROVE as a pair with 000003**, before/with #35 merge. Brief maintenance window (constraint lock).                                                                                                                                                                                                                                                                                                                        |
| Decision       | **B**                                                                                                                                                                                                                                                                                                                                                                                                                        |

### 000003 — `document_management.sql` (sha256 `51213cf1…`) · Risk: **MEDIUM** · Data: new tables + new storage bucket

| Field          | Detail                                                                                                                                                                                                                                                                                              |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| What it does   | Shared activity-check widening; `insert into storage.buckets` → private bucket `growth-os-documents` (10 MB, 13-type MIME allow-list, `on conflict do nothing`); creates `growth_documents` (soft-delete) + `growth_document_events` (append-only); RLS owner-only; grants.                         |
| Hosting nuance | Assumes hosted Supabase `storage.buckets` accepts direct insert with `file_size_limit`/`allowed_mime_types`; if rejected, txn aborts (atomic — nothing else applies). Fallback: create bucket in dashboard, apply rest. Owner must confirm bucket is private after apply. `[SRC: migration header]` |
| Security       | No `storage.objects` policies → bytes only via service-role signed URLs (120 s) after `requireOwner()`. Triple MIME/size enforcement. `[SRC: document-actions.ts, growth-documents.ts]`                                                                                                             |
| Rollback       | Drop tables + `delete from storage.buckets where id='growth-os-documents'` **only when empty**. Files are NOT in DB backups — export before bucket deletion. Loses document metadata + audit + files if bucket emptied.                                                                             |
| Recommendation | **APPROVE as a pair with 000002**.                                                                                                                                                                                                                                                                  |
| Decision       | **B**                                                                                                                                                                                                                                                                                               |

### 000004 — `growthos_lifecycle_owner_policies.sql` (sha256 `f4b0f60d…`) · Risk: **MEDIUM** · Data: none

| Field            | Detail                                                                                                                                                                                                                                |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| What it does     | Creates `*_owner` policy `FOR ALL … growth_is_owner()` on 13 lifecycle tables; revokes all from `public`/`anon`; revokes all from `authenticated`, re-grants SELECT/INSERT/UPDATE only.                                               |
| Why              | Fixes silent-empty lifecycle screens (owner JWT saw 0 rows with zero policies). Zero DELETE/TRUNCATE/REFERENCES/TRIGGER call sites in app against these tables — grant reduction covers 100% of current usage. `[SRC: grep-verified]` |
| Regression check | Owner INSERT/UPDATE/SELECT verified in rolled-back simulation; unrelated identity → 0 rows / 42501 on INSERT; `anon` → 42501. `[PROD-RO: migration-review §7.4]`                                                                      |
| Rollback         | Re-grant all to public/anon/authenticated ×13 — re-opens default exposure. Prefer fix-forward.                                                                                                                                        |
| Recommendation   | **APPROVE** — restores visibility to lifecycle surfaces. Post-apply smoke: pipeline/proposals/projects/retention show rows; non-owner sees 0.                                                                                         |
| Decision         | **A**                                                                                                                                                                                                                                 |

### 000005 — `backup_runs.sql` (sha256 `d9c2950b…`) · Risk: **LOW** · Data: new table only

| Field          | Detail                                                                                                                                                               |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| What it does   | Creates `growth_backup_runs` ledger (kind/status/destination/timestamps/sha256/manifest), RLS owner-only SELECT, `authenticated` SELECT only, no DELETE, no secrets. |
| Purpose        | Powers `/admin/backup` dashboard (last success/failure/history/integrity). Without it: honest empty state; workflow `recorded: 'skipped'`.                           |
| Rollback       | `drop table if exists public.growth_backup_runs;` — ledger history lost (dump first if wanted); backups unaffected.                                                  |
| Recommendation | **APPROVE** — unblocks G3/G5 ledger evidence.                                                                                                                        |
| Decision       | **C**                                                                                                                                                                |

---

## Cross-migration production-risk ranking

| Rank | Risk                        | If unapplied                                                        | Visibility             |
| ---- | --------------------------- | ------------------------------------------------------------------- | ---------------------- |
| 1    | 000004                      | Lifecycle screens silently empty                                    | Silent                 |
| 2    | 000001                      | Attribution view wide grants persist                                | No leak today; hygiene |
| 3    | 000002/000003 rollback      | Post-apply data loss (assignments, notifications, documents, files) | Loud UI + silent audit |
| 4    | Storage bytes not backed up | Document files have no managed backup                               | —                      |
| 5    | Vercel promotion            | Separate approval; merging ≠ promoting                              | —                      |

---

## Approval gates

| Gate | Operation                    | Requires                                              |
| ---- | ---------------------------- | ----------------------------------------------------- |
| A    | Apply 000004                 | Owner written approval                                |
| B    | Apply 000002 + 000003 (pair) | Owner written approval (bucket confirmed private)     |
| C    | Apply 000001 + 000005        | Owner written approval                                |
| —    | Merge PR #35                 | Separate decision; only after applied set smoke-clean |
| —    | Vercel promote               | Separate approval (= production build)                |

Nothing in this package approves any migration. `docs/migration-decision-sheet-2026-12-01.md` holds the full byte-exact SQL and the owner decision grid.
