# FINAL Migration Decision Sheet — 000001…000005 (2026-12-01)

**Status: FINAL for owner review. Nothing in this document is applied, and no
migration is approved by it.** Production is untouched. PR #35 is open. Every
SQL statement below is embedded byte-exact in **Appendix A** and verified
byte- for-byte against `supabase/migrations/` at generation time (see
"Byte-exact verification"). The earlier long-form review with live
production read-only evidence remains at `docs/migration-review-2026-12-01.md`
(§§4–7, §14, §16–17); this sheet is the consolidated decision input.

---

## Byte-exact verification

Files (working tree, branch `arena/5c8774ef-kerifem-digital-ventures`):

| Migration                                  | SHA-256                                                            | Embedded here | Also embedded in migration-review |
| ------------------------------------------ | ------------------------------------------------------------------ | ------------- | --------------------------------- |
| 000001 `attribution_view_service_role`     | `04b0a288db0473760f9a63e2c1b3063f648a24c15d789e2d6ec8a81113c9166f` | Appendix A.1  | §4                                |
| 000002 `task_assignment_notifications`     | `4a9565b816dc9b8795090cf8527930680bac6d9531e20d08a6bce6d4361766cf` | Appendix A.2  | §5                                |
| 000003 `document_management`               | `51213cf1b69acfee3beaed9fdcd6dd70c611be2c3c0b76f5b10e33436e1fc3d3` | Appendix A.3  | §6                                |
| 000004 `growthos_lifecycle_owner_policies` | `f4b0f60d063d7d18bafca7b81a1229356672a2503ae0f79220b727884c69adfc` | Appendix A.4  | §7                                |
| 000005 `backup_runs`                       | `d9c2950b58052b354264517bb84a3cdbd6ef9ffb053ab042ac648fbe74be3206` | Appendix A.5  | §17                               |

Verification commands (all run 2026-12-01, outputs quoted):

    $ sha256sum supabase/migrations/2026120100000{1,2,3,4,5}_*.sql   # values above
    $ python3 -c "<byte-compare each file vs both docs>"
    20261201000001_attribution_view_service_role.sql -> EMBEDDED byte-exact
    20261201000002_task_assignment_notifications.sql  -> EMBEDDED byte-exact
    20261201000003_document_management.sql            -> EMBEDDED byte-exact
    20261201000004_growthos_lifecycle_owner_policies.sql -> EMBEDDED byte-exact
    20261201000005_backup_runs.sql                    -> EMBEDDED byte-exact

Appendix A was produced by a script that spliced the files verbatim between
generated fences; a second script re-extracts each Appendix A block and compares it
byte-for-byte with the source file (see "Appendix A verification"). If either
comparison fails for any file, **do not apply anything until it is re-verified**.

---

## Dependency map

    000001 attribution view ── independent (privileges only)
    000002 tasks/notifications ┐ shared idempotent re-add of
    000003 documents          ┘ growth_activity_event_check (identical widened list)
    000004 lifecycle policies ── independent
    000005 backup ledger    ── independent

Coupling to PR #35 (the release you are asked to protect):

| Migration not applied while #35 is merged | Runtime consequence                                                                                                                                                                                                                                            | Visibility                                        |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| 000002                                    | `setTaskStatus('in_progress'\|'cancelled')` → `UPDATE growth_tasks SET status…` fails `growth_tasks_status_check` (and `closed_at` does not exist) → user sees `?notice=failed`; notifications/assignment history degrade **silently** (never-throw by design) | Loud for status changes; silent for notifications |
| 000003                                    | document upload/metadata insert targets non-existent tables → `?docnotice=save-failed`; audit events silently dropped                                                                                                                                          | Loud failure + silent audit loss                  |
| 000004                                    | `requireOwner()` SSR client runs as `authenticated`; the 13 lifecycle tables have RLS and ZERO policies → **every lifecycle screen renders silently empty**                                                                                                    | Silent                                            |
| 000001                                    | attribution reads fail 42501 for non-service roles; app already reads via service role → **no breakage**                                                                                                                                                       | n/a                                               |
| 000005                                    | `/admin/backup` shows honest empty state; run JSON reports `recorded: 'skipped …'`                                                                                                                                                                             | None                                              |

Application order (any order works mechanically): **000001 → 000005 → 000002+000003 (same sitting) → 000004**.
Rollback is the reverse, with the 000002↔000003 rule in §Rollback.

---

## Shared contract — 000002 ↔ 000003 (read before any decision)

Both migrations execute, identically and idempotently:

    alter table public.growth_activity drop constraint if exists growth_activity_event_check;
    alter table public.growth_activity add constraint growth_activity_event_check
      check (event in ('created','updated','stage_changed','research_added','task_created','task_updated','agent_completed','agent_failed','task_assigned','document_uploaded','document_deleted'));

Rules:

1. Applying one without the other is safe — the second's re-add is a no-op against the same list.
2. **Never run the "restore 8-event check" rollback step when only one of them is rolled back.** It would reject `document_uploaded`/`document_deleted` (000003's events) or `task_assigned`/`document_*` (the widened list) still emitted by the app and by the surviving migration — event inserts are wrapped in never-throw audit paths, so the loss would be **silent**.
3. Restore the 8-event check only when BOTH are rolled back, and only after confirming the app no longer emits widened events (it will still emit them until #35 code is reverted — so in practice the 8-event restore is only coherent **after reverting PR #35 code too**).
4. Constraint change on `growth_activity` requires a brief `ACCESS EXCLUSIVE` lock; table is small and write-light (audit log) — sub-second expected, but run outside business hours and verify no long-running transaction holds it first (`select pid from pg_stat_activity where …`).

---

## Rollback master procedure (all five)

Reverse of apply. Each step is independently reversible; none rewrites data except as noted. Execute only on the owner's explicit instruction, after a fresh `pg_dump -Fc --exclude-schema=auth` snapshot exists (restore target: disposal branch or local fixture).

| Step         | Action                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Data loss                                                                         | Notes                                                                                                                                                                               |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R5           | `drop table if exists public.growth_backup_runs;`                                                                                                                                                                                                                                                                                                                                                                                                                                                           | ledger history (dump first if wanted)                                             | `/admin/backup` shows empty state again                                                                                                                                             |
| R4           | drop the 13 `*_owner` policies; `grant all on public.<t> to public, anon, authenticated;` ×13                                                                                                                                                                                                                                                                                                                                                                                                               | none                                                                              | re-opens the default grants 000004 removed; prefer fix-forward                                                                                                                      |
| R3           | `drop table if exists public.growth_document_events; drop table if exists public.growth_documents;` `delete from storage.buckets where id='growth-os-documents';` **only when empty**                                                                                                                                                                                                                                                                                                                       | document metadata + audit trail; **files only if bucket emptied**                 | export files first (Storage API, owner-authorised); do NOT run the 8-event constraint restore yet                                                                                   |
| R2           | `drop table if exists public.growth_notifications; drop table if exists public.growth_task_assignments; drop table if exists public.growth_notification_preferences;` `alter table public.growth_tasks drop column if exists assignee, drop column if exists priority, drop column if exists closed_at;` `alter table public.growth_tasks drop constraint if exists growth_tasks_status_check; alter table public.growth_tasks add constraint growth_tasks_status_check check (status in ('open','done'));` | assignment history, notifications, prefs; task assignee/priority/closed_at values | still no 8-event restore (see rule 2)                                                                                                                                               |
| R2+R3 shared | ONLY when BOTH of the above rolled back AND PR #35 audit-event code reverted/disabled: `alter table public.growth_activity drop constraint if exists growth_activity_event_check; … add … check (event in ('created','updated','stage_changed','research_added','task_created','task_updated','agent_completed','agent_failed'));`                                                                                                                                                                          | none (constraint only)                                                            | validates against any lingering widened-event rows: `select count(*) from growth_activity where event in ('task_assigned','document_uploaded','document_deleted');` must be 0 first |
| R1           | `grant all on public.growth_campaign_attribution to public, anon, authenticated, service_role; grant select on public.growth_campaign_attribution to service_role;` (revoke the SELECT-only first: `revoke select on … from service_role;`)                                                                                                                                                                                                                                                                 | none                                                                              | companion code change (service-role readers in `lib/growth/attribution.ts`) can stay — it reads via service role either way                                                         |
| R1 verify    | as `authenticated`: select the view → permission denied (restored behaviour)                                                                                                                                                                                                                                                                                                                                                                                                                                | —                                                                                 | confirms rollback took effect                                                                                                                                                       |

Post-rollback verification for every step: re-run the counts probes from the review (tables/policies/functions/RLS-enabled) against a fresh read-only connection and compare with pre-rollback evidence.

---

## Migration-specific risk assessment

### 000001 — attribution view → service-role SELECT only

- Class: DCL. Objects: 1 view (privileges only). Locking: none (catalog ACL edit). Idempotent: yes (revoke/grant are absolute). Blast radius: none for the app — `lib/growth/attribution.ts` reads via service role (`enquiryApi` → `SUPABASE_SECRET_KEY`/`SUPABASE_SERVICE_ROLE_KEY`, verified this session); admin analytics/CSV unchanged. Non-service roles already fail with 42501 today; after apply they fail with grant-level denial instead — same outcome, cleaner error, narrower exposure.
- Failure modes: none expected; if `security_invoker` restatement conflicts with a concurrent view recreate (nothing recreates it), statement errors and the txn aborts (begin/commit).
- Rollback: R1.
- Risk: LOW. Hygiene + attack-surface reduction. Recommend APPROVE (first).

### 000002 — task assignment & in-app notifications

- Class: CONSTRAINT (2×) + DDL-new (3 tables, 3 columns). Locking: brief `ACCESS EXCLUSIVE` on `growth_activity` and `growth_tasks` for constraint re-add; sub-second at current table sizes. Idempotent: yes by design (drop-if-exists + if-not-exists). NOT NULL defaults: `assignee='owner'`, `priority='normal'` — existing rows valid, no rewrite.
- Data risk: none to existing rows. New columns carry defaults; new tables start empty.
- Behaviour coupling: this migration is **required** for PR #35's tasks feature end-to-end (see coupling table). Without it, task status actions fail loudly to the UI; notifications/history vanish silently.
- `email_digest`: created, defaults `false`, **no code path reads it** — enabling sends nothing until a sending channel is separately approved. State this to the owner when smoke-testing "preferences".
- Rollback: R2 (+ R2+R3 shared rule).
- Risk: MEDIUM (constraint coupling + app coupling). Recommend APPROVE **as a pair with 000003**, before or with #35 merge.

### 000003 — document management (private bucket)

- Class: CONSTRAINT (shared) + DDL-new (2 tables) + storage DDL (`storage.buckets` insert). Locking: same brief `ACCESS EXCLUSIVE` shared constraint note; storage insert is a single catalog row. Idempotent: yes; bucket `on conflict (id) do nothing`.
- Hosting nuance: assumes hosted Supabase `storage.buckets` accepts direct inserts with these columns (`file_size_limit`, `allowed_mime_types`). If this project rejects it, the txn aborts at that statement — **nothing else applies** (atomic begin/commit). Fallback documented in the migration header: create the bucket in the dashboard, apply the rest. Owner must confirm bucket `growth-os-documents` is **private** after apply.
- Security model: NO `storage.objects` policies → anon/authenticated cannot read bytes; service-role server actions only, short-lived signed URLs after owner-session check; bucket MIME allow-list + table CHECKs (10 MB) + app validation (defence in depth); soft delete only, `growth_document_events` append-only audit.
- Rollback: R3 (+ R2+R3 shared rule). Files are NOT covered by database backups — export before any rollback involving bucket deletion.
- Risk: MEDIUM (hosted-storage DDL assumption; shared constraint). Recommend APPROVE as a pair with 000002.

### 000004 — lifecycle owner policies (Finding B)

- Class: POLICY + DCL ×(revoke anon all / revoke authenticated all / grant SELECT,INSERT,UPDATE / revoke public no-op) ×13 tables. Locking: brief `ACCESS EXCLUSIVE`-adjacent catalog edits, sub-second. Idempotent: yes (drop policy if exists + create; revokes/grants absolute).
- **Regression investigation result (owner ask):** zero DELETE/TRUNCATE/REFERENCES/TRIGGER call sites anywhere in `app/`, `lib/`, `components/`, `scripts/` against the 13 tables; all observed access is SELECT/INSERT/UPDATE via the owner JWT (`requireOwner()` → SSR client → `authenticated`). Grant reduction covers 100% of current usage. Non-owner sessions remain zero-row after apply (RLS `growth_is_owner()` unchanged — security definer, `search_path=''`, pinned to `femzykenterprisesltd@gmail.com` + confirmed).
- The defect being fixed: RLS with zero policies ⇒ owner sees zero rows ⇒ **lifecycle screens silently empty** — current production behaviour.
- Residual risks: (1) future delete features get 42501 until grants widened — intended tightening; will surface as UI error, not corruption; (2) rollback re-opens default grants to anon — prefer fix-forward; (3) `service_role` unaffected (bypasses RLS).
- Rollback: R4.
- Risk: MEDIUM (inverts silent-empty into working while removing grants). Requires post-apply screen smoke (pipeline/proposals/projects/retention/notifications). Recommend APPROVE after pre-apply smoke plan (see decision grid).

### 000005 — backup run ledger

- Class: DDL-new (1 table + 2 indexes + RLS + SELECT-only grant). Locking: none beyond catalog. Idempotent: yes. Append-mostly; no secrets; `status` enum enforced by CHECK at the DB layer; writes only via service key.
- Failure modes: none on existing paths. Without it: dashboard honest empty state; workflow `recorded: 'skipped'`.
- Rollback: R5.
- Risk: LOW. Recommend APPROVE (unblocks G3/G5 ledger evidence).

---

## Decision grid (owner completes)

| #              | Decision (APPROVE / REJECT / HOLD) | Pre-apply conditions                                                    | Post-apply verification                                                                                                                                                   |
| -------------- | ---------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 000001         |                                    | none                                                                    | admin analytics renders rows; business-summary CSV downloads                                                                                                              |
| 000002         |                                    | pair with 000003; brief maintenance window                              | create task → assign → notification appears; status open→in*progress→done→cancelled; prefs toggle; \*\*no `document*\*`/`task_assigned`violations in`growth_activity`\*\* |
| 000003         |                                    | pair with 000002; bucket confirmed private                              | upload PDF → metadata + event rows; signed-URL download; soft-delete; owner JWT cannot read bytes (signed URL only)                                                       |
| 000004         |                                    | pre-apply smoke plan for lifecycle screens; maintenance window optional | owner sees rows on pipeline/proposals/projects/retention; non-owner sees 0; admin pages (service role) unchanged                                                          |
| 000005         |                                    | none                                                                    | owner SELECT ok; authenticated INSERT denied; one workflow/dispatch run writes `verified` row                                                                             |
| merge #35      |                                    | **separate decision**; only after the applied set is smoke-clean        | —                                                                                                                                                                         |
| cron re-enable |                                    | **separate decision**; only after first verified off-site backup        | —                                                                                                                                                                         |

Nothing in this document approves anything. Application, smoke, merge, promotion and cron re-enablement are separate explicit owner actions.

---

## Appendix A — Byte-exact SQL

Each block is a verbatim `cat` of the migration file. Verifier below re-extracts and byte-compares.

### A.1 `20261201000001_attribution_view_service_role.sql` — sha256 `04b0a288db0473760f9a63e2c1b3063f648a24c15d789e2d6ec8a81113c9166f`

```sql
-- PROPOSED — NOT APPLIED. Owner approval required (PR #35 review).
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
```

### A.2 `20261201000002_task_assignment_notifications.sql` — sha256 `4a9565b816dc9b8795090cf8527930680bac6d9531e20d08a6bce6d4361766cf`

```sql
-- PROPOSED — NOT APPLIED. Owner approval required (PR #35 review).
-- Task assignment & in-app notifications — additive only.
--
-- Extends growth_tasks with assignee/priority/closing metadata, adds
-- assignment history, in-app notifications with read/unread state, and a
-- singleton notification-preferences record. No external communication
-- happens here: notifications live in-app; the email_digest flag defaults to
-- false and is ignored by all code paths until the owner explicitly enables
-- it (which itself needs separate approval for a sending channel).
--
-- Rollback:
--   alter table public.growth_activity drop constraint if exists growth_activity_event_check;
--   alter table public.growth_activity add constraint growth_activity_event_check
--     check (event in ('created','updated','stage_changed','research_added','task_created','task_updated','agent_completed','agent_failed'));
--   (do this step only when BOTH 000002 and 000003 are being rolled back)
--   drop table if exists public.growth_notifications;
--   drop table if exists public.growth_task_assignments;
--   drop table if exists public.growth_notification_preferences;
--   alter table public.growth_tasks
--     drop column if exists assignee,
--     drop column if exists priority,
--     drop column if exists closed_at;
--   alter table public.growth_tasks drop constraint if exists growth_tasks_status_check;
--   alter table public.growth_tasks add constraint growth_tasks_status_check
--     check (status in ('open','done'));
begin;

-- Widen growth_activity events additively (idempotent). Needed for the app-level
-- assignment/document events; the intelligence trigger's events stay valid.
alter table public.growth_activity drop constraint if exists growth_activity_event_check;
alter table public.growth_activity add constraint growth_activity_event_check
  check (event in ('created','updated','stage_changed','research_added','task_created','task_updated','agent_completed','agent_failed','task_assigned','document_uploaded','document_deleted'));

-- 1. Extend growth_tasks additively (new columns only; default keeps existing rows valid).
alter table public.growth_tasks
  add column if not exists assignee text not null default 'owner'
    check (assignee in ('owner','client','partner','contractor')),
  add column if not exists priority text not null default 'normal'
    check (priority in ('low','normal','high','urgent')),
  add column if not exists closed_at timestamptz;

-- Widen the status check to the states the UI can now set. Expanding an
-- allowed-value set: existing rows ('open','done') remain valid.
alter table public.growth_tasks drop constraint if exists growth_tasks_status_check;
alter table public.growth_tasks add constraint growth_tasks_status_check
  check (status in ('open','in_progress','done','cancelled'));

-- 2. Assignment history — one row per (re)assignment, written by server actions.
create table if not exists public.growth_task_assignments (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.growth_tasks(id) on delete cascade,
  assignee text not null check (assignee in ('owner','client','partner','contractor')),
  assigned_by uuid,
  note text not null default '' check (char_length(note) <= 500),
  created_at timestamptz not null default now()
);
create index if not exists growth_task_assignments_task_idx
  on public.growth_task_assignments (task_id, created_at desc);

-- 3. In-app notifications with read/unread state.
create table if not exists public.growth_notifications (
  id uuid primary key default gen_random_uuid(),
  kind text not null
    check (kind in ('task_assigned','task_due','task_overdue','task_status','system')),
  title text not null check (char_length(title) <= 200),
  body text not null default '' check (char_length(body) <= 1000),
  link text not null default '' check (char_length(link) <= 500),
  task_id uuid references public.growth_tasks(id) on delete cascade,
  read_at timestamptz,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists growth_notifications_unread_idx
  on public.growth_notifications (created_at desc) where read_at is null;
create index if not exists growth_notifications_created_idx
  on public.growth_notifications (created_at desc);

-- 4. Singleton notification preferences for the owner workspace.
create table if not exists public.growth_notification_preferences (
  id smallint primary key default 1 check (id = 1),
  in_app_enabled boolean not null default true,
  assignment_alert boolean not null default true,
  due_today_alert boolean not null default true,
  overdue_alert boolean not null default true,
  email_digest boolean not null default false,
  updated_at timestamptz not null default now()
);
insert into public.growth_notification_preferences (id)
values (1)
on conflict (id) do nothing;

-- 5. RLS: owner-only via the existing security-definer growth_is_owner().
alter table public.growth_task_assignments enable row level security;
alter table public.growth_notifications enable row level security;
alter table public.growth_notification_preferences enable row level security;

create policy growth_task_assignments_owner on public.growth_task_assignments
  for all using (growth_is_owner()) with check (growth_is_owner());
create policy growth_notifications_owner on public.growth_notifications
  for all using (growth_is_owner()) with check (growth_is_owner());
create policy growth_notification_preferences_owner on public.growth_notification_preferences
  for all using (growth_is_owner()) with check (growth_is_owner());

-- 6. Privileges: owner JWT gets exactly what the app uses; anon gets nothing.
revoke all on public.growth_task_assignments from public, anon, authenticated;
revoke all on public.growth_notifications from public, anon, authenticated;
revoke all on public.growth_notification_preferences from public, anon, authenticated;
grant select, insert on public.growth_task_assignments to authenticated;
grant select, insert, update on public.growth_notifications to authenticated;
grant select, insert, update on public.growth_notification_preferences to authenticated;
-- service_role keeps its default full privileges (bypasses RLS) for server-side readers.

commit;
```

### A.3 `20261201000003_document_management.sql` — sha256 `51213cf1b69acfee3beaed9fdcd6dd70c611be2c3c0b76f5b10e33436e1fc3d3`

```sql
-- PROPOSED — NOT APPLIED. Owner approval required (PR #35 review).
-- Document management — additive only. Nothing here is public.
--
-- Creates:
--   * private bucket growth-os-documents (public = false, 10 MB cap, MIME allow-list);
--   * public.growth_documents — file metadata, linked to a prospect or project;
--   * public.growth_document_events — append-only upload/download/delete history.
--
-- Strict rules enforced:
--   * bucket is PRIVATE; no storage.objects policies are added, so only the
--     service role (server actions) can read bytes — downloads are short-lived
--     signed URLs created after an owner-session check;
--   * size cap 10 MB and image/PDF/Office/text MIME allow-list at both the
--     bucket and the table layer (defence in depth) plus app-level validation;
--   * soft delete only (deleted_at/deleted_by) + audit events; no row is ever
--     destroyed by the app;
--   * RLS owner-only via growth_is_owner(); anon receives nothing.
--
-- Rollback:
--   alter table public.growth_activity drop constraint if exists growth_activity_event_check;
--   alter table public.growth_activity add constraint growth_activity_event_check
--     check (event in ('created','updated','stage_changed','research_added','task_created','task_updated','agent_completed','agent_failed'));
--   (do this step only when BOTH 000002 and 000003 are being rolled back)
--   drop table if exists public.growth_document_events;
--   drop table if exists public.growth_documents;
--   delete from storage.buckets where id = 'growth-os-documents';  -- only when empty
--
-- The bucket insert uses the hosted Supabase storage schema. If this project's
-- storage schema rejects direct inserts, create the bucket in the dashboard
-- instead (Storage → New bucket → name growth-os-documents, private, 10 MB,
-- allowed MIME types as listed) and keep the rest of the migration.
begin;

-- Widen growth_activity events additively (idempotent). Needed for the app-level
-- assignment/document events; the intelligence trigger's events stay valid.
alter table public.growth_activity drop constraint if exists growth_activity_event_check;
alter table public.growth_activity add constraint growth_activity_event_check
  check (event in ('created','updated','stage_changed','research_added','task_created','task_updated','agent_completed','agent_failed','task_assigned','document_uploaded','document_deleted'));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'growth-os-documents',
  'growth-os-documents',
  false,
  10485760,
  array[
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'image/png',
    'image/jpeg',
    'image/webp',
    'image/gif',
    'text/plain',
    'text/csv',
    'text/markdown'
  ]
)
on conflict (id) do nothing;

create table if not exists public.growth_documents (
  id uuid primary key default gen_random_uuid(),
  entity_type text not null check (entity_type in ('prospect','project')),
  entity_id uuid not null,
  category text not null default 'other'
    check (category in ('brief','brand_assets','contract','scope','invoice','handover','research','other')),
  file_name text not null check (char_length(file_name) between 1 and 255),
  content_type text not null check (char_length(content_type) <= 120),
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 10485760),
  storage_path text not null unique check (char_length(storage_path) <= 600),
  uploaded_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by uuid
);
create index if not exists growth_documents_entity_idx
  on public.growth_documents (entity_type, entity_id) where deleted_at is null;
create index if not exists growth_documents_created_idx
  on public.growth_documents (created_at desc);

create table if not exists public.growth_document_events (
  id bigint generated always as identity primary key,
  document_id uuid not null references public.growth_documents(id) on delete cascade,
  event text not null check (event in ('uploaded','downloaded','deleted','restored')),
  actor uuid default auth.uid(),
  detail text not null default '' check (char_length(detail) <= 500),
  created_at timestamptz not null default now()
);
create index if not exists growth_document_events_document_idx
  on public.growth_document_events (document_id, created_at desc);

alter table public.growth_documents enable row level security;
alter table public.growth_document_events enable row level security;

create policy growth_documents_owner on public.growth_documents
  for all using (growth_is_owner()) with check (growth_is_owner());
create policy growth_document_events_owner on public.growth_document_events
  for all using (growth_is_owner()) with check (growth_is_owner());

revoke all on public.growth_documents from public, anon, authenticated;
revoke all on public.growth_document_events from public, anon, authenticated;
grant select, insert, update on public.growth_documents to authenticated;
grant select, insert on public.growth_document_events to authenticated;

commit;
```

### A.4 `20261201000004_growthos_lifecycle_owner_policies.sql` — sha256 `f4b0f60d063d7d18bafca7b81a1229356672a2503ae0f79220b727884c69adfc`

```sql
-- PROPOSED — NOT APPLIED. Owner approval required (PR #35 review).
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
```

### A.5 `20261201000005_backup_runs.sql` — sha256 `d9c2950b58052b354264517bb84a3cdbd6ef9ffb053ab042ac648fbe74be3206`

```sql
-- KERIFEM Backup & Recovery System — backup run ledger
-- 2026-12-01 (PROPOSED — NOT APPLIED. Apply only after owner approval.)
--
-- Records every backup attempt with clear created vs verified status.
-- Used by the admin backup dashboard to show: last successful backup,
-- last failed backup, history, integrity status.
--
-- Design notes:
--   * RLS: owner-only (growth_is_owner()), mirroring the other GrowthOS
--     owner tables. No anon access; authenticated gets SELECT only
--     (the app reads via the owner session; inserts happen through the
--     backup workflow using the service key, which bypasses RLS).
--   * No public grants. No DELETE grant — history is append-mostly.
--   * Holds no secrets: sha256 hashes, sizes, statuses, destination id.
--     Never store encryption keys here.
--
-- Rollback:
--   drop table if exists public.growth_backup_runs;
begin;

create table if not exists public.growth_backup_runs (
  id                bigint generated always as identity primary key,
  kind              text        not null default 'database'
                    check (kind in ('database','storage','full')),
  status            text        not null
                    check (status in ('created','uploaded','verified','failed','expired')),
  destination       text        not null default 'local',
  started_at        timestamptz not null default now(),
  finished_at       timestamptz,
  size_bytes        bigint,
  sha256            text,
  verify_detail     text,
  manifest          jsonb       not null default '{}'::jsonb,
  created_at        timestamptz not null default now()
);

comment on table public.growth_backup_runs is
  'KERIFEM Backup & Recovery System run ledger. No secrets. Owner-read via RLS; writes via service key.';

create index if not exists growth_backup_runs_finished_idx
  on public.growth_backup_runs (finished_at desc nulls last);
create index if not exists growth_backup_runs_status_idx
  on public.growth_backup_runs (status);

alter table public.growth_backup_runs enable row level security;

-- Owner-only read; no insert/update/delete for any client role.
revoke all on public.growth_backup_runs from public;
revoke all on public.growth_backup_runs from anon;
revoke all on public.growth_backup_runs from authenticated;
grant select on public.growth_backup_runs to authenticated;

drop policy if exists growth_backup_runs_owner_select on public.growth_backup_runs;
create policy growth_backup_runs_owner_select on public.growth_backup_runs
  for select using (growth_is_owner());

commit;
```

---

## Appendix A verification

_Appended by generator; the verification transcript is recorded in the commit message and reproducible with:_

````
python3 - << 'EOF'
import re, glob, hashlib
doc = open('docs/migration-decision-sheet-2026-12-01.md').read()
for mf in sorted(glob.glob('supabase/migrations/2026120100000*.sql')):
    body = open(mf).read()
    m = re.search(r'### A\.\d+ `' + re.escape(mf.split('/')[-1]) + r'` — sha256 `[0-9a-f]{64}`\n\n```sql\n(.*?)```\n', doc, re.S)
    assert m, mf
    print(mf.split('/')[-1], 'byte-exact' if m.group(1) == body else 'MISMATCH')
EOF
````
