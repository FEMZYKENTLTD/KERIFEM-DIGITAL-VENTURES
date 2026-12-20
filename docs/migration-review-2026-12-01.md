# Migration review package — PR #35 (2026-12-01)

> **Historical proposal and production snapshot.** Its “not applied” and approval-pending statements
> describe the state at the 2026-12-01 review cutoff, not current production. The later owner
> instruction authorized D1/D8; earlier execution records, current ledger presence, and catalog
> checks support application. Stored statement comments for 000001–000009 still say proposed/not
> applied, while the repository source headers are neutral; neither set of comments is execution
> metadata. Exact chronology needs Supabase audit confirmation. See
> `docs/production-migration-execution-2026-12-06.md`.

_At the 2026-12-01 review cutoff, the migrations were proposals and had not been applied. PR #35, Vercel preview, and CI status below are also historical observations. This file is not current approval or execution guidance; use the canonical authorization register and current production report. Nothing in this proposal authorizes a new migration, production action, merge, email, or spend._

_Owner's stated priority: a secure, genuinely operational GrowthOS — not a green CI pipeline. This package exists so you can approve or reject each of the four migrations independently, with full SQL, rollback procedures, dependencies, and honest evidence._

How to respond: reply per migration ID — `000001 approve` / `000001 reject`, `000002 approve` / … etc. Any subset is fine. If you approve nothing, production stays exactly as it is today (public pages + sign-in + service-role backends; GrowthOS lifecycle surfaces render empty by design of the current zero-policy state, not by accident).

---

## 0. Contents

1. [Bottom line](#1-bottom-line)
2. [Verified live database state (2026-12-01, read-only / rolled-back evidence)](#2-verified-live-database-state)
3. [Security model in one page](#3-security-model-in-one-page)
4. [Migration 000001 — attribution view service-role hardening](#4-migration-000001--attribution-view-service-role-hardening)
5. [Migration 000002 — task assignment & in-app notifications](#5-migration-000002--task-assignment--in-app-notifications)
6. [Migration 000003 — document management (private bucket)](#6-migration-000003--document-management-private-bucket)
7. [Migration 000004 — lifecycle owner policies (Finding B)](#7-migration-000004--lifecycle-owner-policies-finding-b)
   - 7a. Second-pass PUBLIC / effective-privilege & `growth_is_owner()` verification
8. [Lifecycle-table root-cause analysis (complete)](#8-lifecycle-table-root-cause-analysis-complete)
9. [Attribution-view security correction — confirmation with evidence](#9-attribution-view-security-correction--confirmation-with-evidence)
10. [Document-management security model review](#10-document-management-security-model-review)
11. [Backup verification — exactly where to look (dashboard-only)](#11-backup-verification--exactly-where-to-look-dashboard-only)
12. [QA documentation — what was browser-tested and what was not](#12-qa-documentation)
13. [What this PR fixed in code this round (commits d68561f, 6cb5cf1)](#13-code-fixes-this-round)
14. [Cross-migration dependencies, rollback summary & production risks](#14-cross-migration-dependencies-rollback-summary--production-risks)
15. [Incidents, defects & hardening follow-ups (honest list)](#15-incidents-defects--hardening-follow-ups-honest-list)
16. [Owner decision sheet](#16-owner-decision-sheet)

---

## 1. Bottom line

| #                        | Item                                                                                                                                                                                                                                                                                                     | State                                                  |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| CI                       | `quality` job at head of `arena/5c8774ef-kerifem-digital-ventures` (…6cb5cf1)                                                                                                                                                                                                                            | green in pipeline; mocked e2e 111/111                  |
| Preview                  | Vercel preview of PR #35                                                                                                                                                                                                                                                                                 | live and available for your review                     |
| Prod                     | No migration applied. No merge/promotion/email/paid action taken                                                                                                                                                                                                                                         | unchanged                                              |
| Migrations pending       | `20261201000001` … `20261201000004`                                                                                                                                                                                                                                                                      | all four embedded below, each independently approvable |
| Known prod gaps          | (a) attribution view grants wider than needed (hygiene; no leak — reads fail 42501 for non-service roles), (b) owner JWT sees 0 rows on the 13 lifecycle tables (silent; admin lifecycle pages render empty), (c) enquiry counts on two owner-only screens silently showed 0 until this round's code fix | fixes proposed, not applied                            |
| Owner approvals required | 4 migrations · PR merge · Vercel promotion · backup confirmation · integration-test decision                                                                                                                                                                                                             | see §16                                                |

The four migrations are **additive-only**: no table is dropped, no column is removed, no data is rewritten (two CHECK constraints are widened; one CHECK rollback note included). Every statement in them was executed against the live database **inside a transaction that was rolled back**, so the evidence below is from the real production schema, not a local copy.

---

## 2. Verified live database state

Project `enhvqlqsuulfjyvmqxxv` (“Kerifem Enquiries”), eu-west-1, PostgreSQL 17.12, `ACTIVE_HEALTHY` (checked via Supabase connector, 2026-12-01).

### 2.1 Tables with RLS enabled and **zero policies** — complete list (18)

| Table                           | Why it exists / access path                                                                                                                                       | Fix in this PR                 |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| `growth_contacts`               | lifecycle: prospect contacts                                                                                                                                      | **000004**                     |
| `growth_opportunities`          | lifecycle: pipeline opportunities                                                                                                                                 | **000004**                     |
| `growth_communications`         | lifecycle: outreach/communication log                                                                                                                             | **000004**                     |
| `growth_notes`                  | lifecycle: notes on prospects                                                                                                                                     | **000004**                     |
| `growth_tags`                   | lifecycle: tag catalogue                                                                                                                                          | **000004**                     |
| `growth_prospect_tags`          | lifecycle: prospect↔tag join                                                                                                                                      | **000004**                     |
| `growth_proposals`              | lifecycle: proposals                                                                                                                                              | **000004**                     |
| `growth_proposal_revisions`     | lifecycle: proposal revision history                                                                                                                              | **000004**                     |
| `growth_projects`               | lifecycle: delivery projects                                                                                                                                      | **000004**                     |
| `growth_milestones`             | lifecycle: project milestones                                                                                                                                     | **000004**                     |
| `growth_project_tasks`          | lifecycle: project tasks                                                                                                                                          | **000004**                     |
| `growth_onboarding_checklist`   | lifecycle: client onboarding                                                                                                                                      | **000004**                     |
| `growth_retention_reviews`      | lifecycle: retention cadence                                                                                                                                      | **000004**                     |
| `enquiries`                     | website enquiries; **intentionally not JWT-readable** — admin reads via service role (server actions/REST)                                                        | none — by design (see §13 fix) |
| `growth_gmail_connection`       | Gmail OAuth refresh token, encrypted; **all roles revoked incl. service_role**; access only via security-definer RPCs (`growth_gmail_status`, connect/disconnect) | none — by design               |
| `growth_gmail_connection_audit` | audit of connect/disconnect                                                                                                                                       | none — by design               |
| `site_analytics_events`         | first-party analytics events; writes + reads via service-role REST (`app/api/analytics/collect`, `lib/analytics/server.ts`)                                       | none — by design               |
| `site_analytics_sessions`       | first-party analytics sessions                                                                                                                                    | none — by design               |

Tables **with** policies (10): `growth_prospects`, `growth_activity`, `growth_agent_runs`, `growth_deletion_audit`, `growth_discovery_requests`, `growth_hunter_contact_requests`, `growth_tasks`, `growth_evidence` (2 policies), `growth_hunter_contacts` (2), `growth_campaigns` (4) — following the `growth_is_owner()` foundation pattern.

### 2.2 Pre-fix table grants on the 13 lifecycle tables (labeled probes, 2026-12-01, second pass)

Effective privileges were verified at the ACL level, not by reading statements (second-pass review, §7a):

- `relacl` on all 13 tables = `{postgres=arwdDxtm, anon=arwdDxtm, authenticated=arwdDxtm, service_role=arwdDxtm}` — identical for every table. `m` = the PostgreSQL 17 `MAINTAIN` privilege; the set is `INSERT(a) SELECT(r) UPDATE(w) DELETE(d) TRUNCATE(D) REFERENCES(x) TRIGGER(t) MAINTAIN(m)`.
- **No PUBLIC (empty-grantee) entries exist on any of the 13 tables, and none exist in the schema default privileges (`pg_default_acl`)** for either `postgres` or `supabase_admin` as grantor — the wide grants come from _explicit_ Supabase default privileges for anon/authenticated/service_role applied at CREATE TABLE time, **not** from PUBLIC inheritance (§7a.1).
- `anon` / `authenticated` / `service_role` held FULL (`arwdDxtm`) effective privileges; `postgres` likewise.
- RLS with zero policies was therefore the **only** barrier — grants were never scoped. `TRUNCATE`/`MAINTAIN` are never gated by RLS (PostgREST does not expose either over the API, which is why nothing broke — this was still far wider than necessary).

### 2.3 The one and only user

`auth.users` contains exactly **1** user: `femzykenterprisesltd@gmail.com`, `email_confirmed_at` set, id `c4bc43b2-d5bd-448e-bac8-02f87df9dcc8`. There are no other authenticated identities today. The proposed policies still do not rely on that fact — they rely on `growth_is_owner()`, verified against an unrelated identity in simulation (§8.4).

### 2.4 Storage

`storage.objects` and `storage.buckets` carry **zero policies** (checked). No `growth-os-documents` bucket exists yet (created only by proposed 000003). Consequence: no Supabase-role can read or write any object via PostgREST/storage API except through policies — and there are none — so **only the service role (server) can touch object bytes**, and only through signed URLs the server creates on your behalf after the owner-session check.

### 2.5 Grants on the attribution view (pre-fix)

`growth_campaign_attribution` is `security_invoker=true` (set by the 2026-11-30 lifecycle migration) with `PUBLIC`/`anon`/`authenticated`/`service_role`/`postgres` holding full privileges today. Any non-privileged read errors with `42501 permission denied for table enquiries` (the view reads `enquiries`, which is postgres+service_role only) — so no aggregates leak today, but the grant is needlessly wide and the noise is needlessly confusing. Amended 000001 reduces this to least privilege (§9).

---

## 3. Security model in one page

```
Browser (anon)                Admin app (server-side only)          Supabase
─────────────                 ───────────────────────────          ─────────
 public pages ──────────────► no DB access at all
 enquiry form POST ─────────► server action ──► service-role REST ──► enquiries (RLS on, 0 policies;
                                                                     service role bypasses RLS)
 /admin/* ── sign-in ───────► Supabase Auth (publishable key,         auth.users (1 owner)
                              session cookie httpOnly/lax/secure)
 authenticated owner ───────► server components/actions
   owner session verified by requireOwner()/ownerSession()          JWT role = authenticated
   ├─ owner-JWT queries ─────────────────────────────────────────► tables w/ growth_is_owner()
   │                                                              policies → owner sees own rows
   └─ service-role REST (server-only modules) ───────────────────► enquiries / analytics /
                                                                    attribution view / storage
 Gmail tokens ─────────────► never leave the server; RPCs only; all roles revoked
 Documents ────────────────► bucket growth-os-documents (private); signed URLs (120 s)
                             minted server-side after owner check
```

Key invariants, all verified this round:

1. `growth_is_owner()` is `security definer`, `set search_path = ''`, checks **`auth.users`** (authoritative; not user-editable metadata) for `auth.uid()` with `lower(email) = 'femzykenterprisesltd@gmail.com'` and `email_confirmed_at is not null`. `EXECUTE` revoked from `public`, granted to `authenticated` only.
2. `requireOwner()` (`lib/admin-auth.ts`) re-fetches the user from the auth server on every call and requires confirmed email == owner. `requireOwner()` is called by **every** admin action/page before any data access.
3. Service-role key usage is server-only (`lib/enquiry-store.ts`, `lib/growth-documents.ts`, `lib/analytics/server.ts`), never rendered, never in client bundles (verified: no client component imports these modules; `lib/enquiry-store.ts` now also carries `import 'server-only'`, build-enforced).
4. Settings/integration screens show **presence booleans only**, never key values.
5. No client-side Supabase browser client exists anywhere in the app.
6. `anon` has no secrets, no data path, and (after proposed 000004) no table grants on lifecycle tables.

---

## 4. Migration 000001 — attribution view service-role hardening

**File:** `supabase/migrations/20261201000001_attribution_view_service_role.sql` · **Risk: very low** · **Data: none** · **Independently approvable: yes**

### 4.1 Complete SQL (verbatim from the file — this is exactly what would run)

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

### 4.2 What it changes

| Object                               | Before                                                                                                                    | After                                                                                                                                                                                                                    |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `growth_campaign_attribution` (view) | PUBLIC/anon/authenticated/service_role/postgres — all full CRUD (SELECT/INSERT/UPDATE/DELETE/TRUNCATE/REFERENCES/TRIGGER) | **anon/authenticated/PUBLIC: nothing.** `service_role`: **SELECT only** (it is a view; nothing writes through it). `postgres`: unchanged (owner of the view). `security_invoker=on` restated (idempotent; already true). |
| Tables created/altered/dropped       | —                                                                                                                         | none                                                                                                                                                                                                                     |
| Data                                 | —                                                                                                                         | none (privilege change only)                                                                                                                                                                                             |

### 4.3 Precise security implications

- Non-privileged roles lose the ability to even receive a `42501` from the view — they get `42501 permission denied for view growth_campaign_attribution` (or `permission denied` at the REST layer), which is strictly better than today’s confusing-but-safe error.
- `service_role` retains exactly what the server needs (SELECT). The write privileges it had were never used and are dropped.
- **No data can appear or disappear** because reads still flow through the view’s own `security_invoker=true` semantics: the view reads `enquiries` with the _querying_ role’s privileges. `service_role` can read `enquiries`; nobody else can.
- Rollback is a single re-grant block (see §4.6) plus reverting two call sites — both included in the file header.

### 4.4 Verified evidence (BEGIN … ROLLBACK simulation, 2026-12-01, rolled back, nothing persisted)

After applying the exact statements inside a transaction:

- `information_schema.role_table_grants` for the view → `postgres` FULL, `service_role` SELECT; anon/authenticated/PUBLIC absent. ✔
- As `service_role`: `select count(*) from growth_campaign_attribution` → **returned rows** (2 direct/untagged enquiries aggregated) — server path keeps working. ✔
- As owner-JWT `authenticated` (`sub=c4bc43b2-…`, owner email): same select → **`42501 permission denied for view growth_campaign_attribution`** — owner can no longer read it via JWT (by design; admin reads it through the service role since commit 0443646). ✔
- `ROLLBACK` discarded everything; production untouched. ✔

### 4.5 Dependencies & code coupling

- **No dependency** on 000002/000003/000004.
- Code shipped in this PR already reads the view only via the service role (`lib/growth/attribution.ts` → `restStore` → `enquiryApi`; called by `app/admin/growth-os/analytics/page.tsx` and `app/admin/export/business-summary/route.ts`, both owner-gated). Settings page shows configuration booleans only.
- If you reject 000001, the admin keeps working (it reads via service role either way); you simply retain the wide grants.

### 4.6 Rollback (only if ever needed)

```sql
grant all on public.growth_campaign_attribution to public;
grant all on public.growth_campaign_attribution to anon, authenticated;
grant all on public.growth_campaign_attribution to service_role;
-- security_invoker can stay on; it only tightens future accidental grants.
-- then revert lib/growth/attribution.ts to the owner-JWT reader (commit history has it).
```

- Can rolling back lose data? **No.** Can it interrupt functionality? Only if code had been left pointing at owner-JWT reads — it has not.
- Approve/reject this migration independently of the others.

---

## 5. Migration 000002 — task assignment & in-app notifications

**File:** `supabase/migrations/20261201000002_task_assignment_notifications.sql` · **Risk: low** · **Data: new tables only** · **Independently approvable: yes**

### 5.1 Complete SQL (verbatim from the file — this is exactly what would run)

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

### 5.2 What it changes

| Object                                      | Before                                     | After                                                                                                                                                                                                                                                                  |
| ------------------------------------------- | ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `growth_tasks` columns                      | …                                          | + `assignee` (owner/client/partner/contractor, default `owner`), `priority` (low/normal/high/urgent, default `normal`), `closed_at` (timestamptz, null)                                                                                                                |
| `growth_tasks_status_check`                 | `status in ('open','done')`                | widened to `('open','in_progress','done','cancelled')` — additive on an existing value set; all existing rows stay valid                                                                                                                                               |
| `growth_activity_event_check`               | 8 events (no `task_assigned`/`document_*`) | widened additively with 3 new events; existing rows stay valid; **same idempotent widening block is duplicated in 000003** so either migration works alone                                                                                                             |
| new table `growth_task_assignments`         | —                                          | append-only assignment/reassignment history (task_id → cascade, assignee, assigned_by, note ≤500 chars, created_at)                                                                                                                                                    |
| new table `growth_notifications`            | —                                          | in-app notifications: kind (`task_assigned`/`task_due`/`task_overdue`/`task_status`/`system`), title ≤200, body ≤1000, link ≤500, optional task_id → cascade, `read_at`, `created_by default auth.uid()`                                                               |
| new table `growth_notification_preferences` | —                                          | singleton row (id = 1): in-app + per-event flags, **`email_digest` defaults false and is read by no sending code** — no email path is introduced here                                                                                                                  |
| RLS                                         | —                                          | RLS enabled on the 3 new tables; owner-only `*_owner` policies via `growth_is_owner()` (SELECT/INSERT/UPDATE/ALL as appropriate)                                                                                                                                       |
| Grants                                      | —                                          | `public`/`anon`/`authenticated`: ALL revoked; then `authenticated` granted exactly SELECT/INSERT (`assignments`), SELECT/INSERT/UPDATE (`notifications`, `preferences`). `service_role` keeps default full (bypasses RLS; server-side readers, e.g. due/overdue sweep) |

### 5.3 Precise security implications

- **`anon` receives nothing** on the new tables (revoked), and owner RLS means an unrelated `authenticated` user — should one ever exist — passes no rows and cannot insert (`WITH CHECK (growth_is_owner())`).
- The singleton preferences row is owner-only; `email_digest=false` default is enforced in both schema and code defaults. **No outbound email can be triggered by this migration.**
- `created_by default auth.uid()` and `assigned_by uuid` are _informational_ (nullable for assignments by server), not used to bypass anything; ownership is enforced by RLS alone.
- In-app notifications are read via owner session through PostgREST — they never leave Supabase.

### 5.4 Verified evidence (BEGIN … ROLLBACK simulation, 2026-12-01, rolled back, nothing persisted)

Inside one transaction: applied the exact statements above, set `role authenticated` with the owner JWT, then:

- Inserted a prospect + task (`assignee='client'`, `priority='high'`), moved it `open → in_progress → done` (with `closed_at` set): all accepted. ✔
- Inserted a reassignment row and a `task_assigned` notification; marked it read; read the preferences singleton (`in_app_enabled=true, email_digest=false`). ✔
- `growth_activity` trigger fired automatically: `created`, `task_created`, `task_updated` ×2. (The manual `task_created` insert that duplicated the trigger was removed in commit d68561f — see §13.)
- Post-widening constraint definition verified: `CHECK ((event = ANY (ARRAY['created','updated','stage_changed','research_added','task_created','task_updated','agent_completed','agent_failed','task_assigned','document_uploaded','document_deleted'])))`. ✔
- `ROLLBACK` discarded the simulation. ✔

A direct write-side check of the widened `growth_tasks_status_check` on production data is unnecessary: existing rows only ever contained `open`/`done`, both remain allowed.

### 5.5 Dependencies & code coupling

- **000003** duplicates the `growth_activity_event_check` widening (identical, idempotent). Applying both is safe; applying only one leaves the constraint widened by that one. **Rollback caveat:** only restore the narrow 8-event constraint once **both** 000002 and 000003 are rolled back (or neither depends on the 3 new events). If you roll back 000002 but keep 000003, keep the widened constraint (000003 writes `document_uploaded`/`document_deleted`).
- **000001 / 000004**: independent.
- Code: `app/admin/growth-os/task-actions.ts` (create/assign/status), `lib/growth-notifications.ts` (inbox queries, preferences), notifications inbox page, header unread badge. All owner-gated via `requireOwner()`.
- UI tolerates pre-migration state: if the migration is **not** applied, the notifications/assignments queries error and the UI renders an “unavailable” state rather than crashing (by design; `lib/growth-notifications.ts`).

### 5.6 Rollback (only if ever needed)

```sql
alter table public.growth_activity drop constraint if exists growth_activity_event_check;
alter table public.growth_activity add constraint growth_activity_event_check
  check (event in ('created','updated','stage_changed','research_added','task_created','task_updated','agent_completed','agent_failed'));
--   ^ do this step only when BOTH 000002 and 000003 are being rolled back
drop table if exists public.growth_notifications;
drop table if exists public.growth_task_assignments;
drop table if exists public.growth_notification_preferences;
alter table public.growth_tasks
  drop column if exists assignee,
  drop column if exists priority,
  drop column if exists closed_at;
alter table public.growth_tasks drop constraint if exists growth_tasks_status_check;
-- re-adding the narrow check fails if any row is 'in_progress' or 'cancelled';
-- first: update those rows, e.g. update growth_tasks set status='open' where status in ('in_progress','cancelled');
alter table public.growth_tasks add constraint growth_tasks_status_check
  check (status in ('open','done'));
```

- **Can rollback lose data?** Yes, limited to data created after the migration is applied: assignment history, notifications, and preference state; plus the task `assignee`/`priority`/`closed_at` column values. Nothing pre-existing is destroyed (no pre-existing objects are touched).
- **Can rollback interrupt functionality?** Yes — the notifications inbox, badge, assignment UI, and assignment history stop working until re-applied. Public site and enquiries are unaffected.
- Approve/reject independently.

---

## 6. Migration 000003 — document management (private bucket)

**File:** `supabase/migrations/20261201000003_document_management.sql` · **Risk: low** · **Data: new tables + new storage bucket** · **Independently approvable: yes**

### 6.1 Complete SQL (verbatim from the file — this is exactly what would run)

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

### 6.2 What it changes

| Object                             | Before                                      | After                                                                                                                                                                                                                                                                                                   |
| ---------------------------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `storage.buckets`                  | bucket `growth-os-documents` does not exist | **private** (`public=false`), 10 MB `file_size_limit` (10485760), 13-type MIME allow-list (PDF, Word, Excel, PowerPoint, PNG/JPEG/WebP/GIF, plain/CSV/Markdown text). `on conflict (id) do nothing` — idempotent.                                                                                       |
| `storage.objects` policies         | zero (verified)                             | **still zero — deliberately.** No role except `postgres`/`service_role` (server) can read/write objects. Downloads happen exclusively through server-minted signed URLs (120 s).                                                                                                                        |
| new table `growth_documents`       | —                                           | metadata: `entity_type` (prospect/project), `entity_id` (uuid, no FK — see §6.5 note), `category` (8 values), `file_name` ≤255, `content_type` ≤120, `size_bytes` 1..10485760, `storage_path` unique ≤600, `uploaded_by default auth.uid()`, `created_at`, **soft delete** (`deleted_at`, `deleted_by`) |
| new table `growth_document_events` | —                                           | append-only audit: `uploaded`/`downloaded`/`deleted`/`restored`, actor, detail ≤500                                                                                                                                                                                                                     |
| indexes                            | —                                           | `growth_documents_entity_idx` (partial, `deleted_at is null`), `growth_documents_created_idx`, `growth_document_events_document_idx`                                                                                                                                                                    |
| `growth_activity_event_check`      | 8 events                                    | same idempotent widening as 000002 (see §5.5 rollback caveat)                                                                                                                                                                                                                                           |
| RLS                                | —                                           | owner-only policies on both new tables; `public`/`anon`/`authenticated` all revoked; then `authenticated` granted SELECT/INSERT/UPDATE (`growth_documents`) and SELECT/INSERT (`growth_document_events`)                                                                                                |

### 6.3 Precise security implications

- **Bucket is private; object bytes are unreadable without a server-minted signed URL.** The server mints one only after `requireOwner()` + fetching the `storage_path` from `growth_documents` by id (owner JWT → RLS → owner sees all rows, is the only owner). Signed URL TTL is 120 seconds.
- **Defence in depth on every axis:** size cap enforced at bucket (10485760) **and** table CHECK (`size_bytes <= 10485760`) **and** app (`MAX_DOCUMENT_BYTES`). MIME allow-list enforced at bucket **and** table (`content_type` length-checked; app validates membership in `ALLOWED_DOCUMENT_TYPES`) and extension allow-list for browsers that report `application/octet-stream`.
- **Filename safety:** `sanitizeDocumentFileName` strips path separators, control characters, and leading dots; storage path is `{entity_type}/{entity_id}/{randomUUID()}-{sanitized}` with `x-upsert: false` — no overwrite, no traversal, no enumeration value.
- **Soft delete only**; events keep an append-only trail (`downloaded` included — you can see who downloaded what, even though there is exactly one who).
- **No storage policies means no direct client access**, ever, even with a valid owner session — all bytes flow through the server.

### 6.4 Verified evidence (BEGIN … ROLLBACK simulation, 2026-12-01, rolled back, nothing persisted)

Inside one transaction: applied the exact statements, set owner JWT, then:

- Inserted a prospect; uploaded metadata for `brief.pdf` (2048 bytes, `storage_path 'prospect/<id>/…-brief.pdf'`); recorded an `uploaded` event; soft-deleted the row (`deleted_at`, `deleted_by=auth.uid()`). ✔
- Read back: `growth_documents` returned 1 soft-deleted row; `growth_document_events` returned the `uploaded` entry. ✔
- Bucket query returned `id=growth-os-documents, public=false, file_size_limit=10485760`. ✔ (And `storage.objects` remains policy-free.)
- Application-layer flows (upload → list → download → soft delete → audit) are additionally covered by the mocked e2e suite (§14/`scripts/e2e/full-workflow-check.mjs`); **the real-storage path has not been exercised end-to-end** until this migration is applied and you run an upload — see §12.
- `ROLLBACK` discarded the simulation. ✔

### 6.5 Observations & honest limitations (none block approval; decide as you like)

1. `entity_id` is **not** constrained to reference an existing prospect/project. A manipulated hidden input could attach a document to a random UUID — it would still be owner-only and invisible everywhere else. Optional hardening: validate existence of the parent row inside `uploadDocument` before insert. (`document-actions.ts` already receives `entity_type`+`entity_id` from the entity page.)
2. The app does not validate the **bytes** match the declared MIME (e.g. a renamed executable labelled `application/pdf` would be stored with a PDF content-type). This is standard for browser-uploaded files; the bucket MIME list blocks only declared/extension types. If you want magic-byte sniffing, that’s an additive code change, not a migration change — say the word.
3. **Storage object bytes are not included in Supabase database backups** (DB backups cover metadata only — see §11). Treat the only copies of critical documents accordingly.
4. `uploaded_by`/`actor` default to `auth.uid()` — informational only.

### 6.6 Dependencies & code coupling

- **000002/000003** share the idempotent `growth_activity_event_check` widening; rollback caveat as §5.5.
- **000001/000004**: independent.
- Code: `lib/growth-documents.ts` (server-only storage client: `storageConfig()`, `storageFetch()`, `uploadDocumentObject`, `createSignedDocumentUrl` (120 s), `removeDocumentObject`), `app/admin/growth-os/document-actions.ts` (`uploadDocument`, `downloadDocument`, `deleteDocument` — all `requireOwner()` first), `components/DocumentsPanel`, action wiring on prospect/project pages.
- UI tolerates the migration being absent: readers return null → panels render “unavailable”.

### 6.7 Rollback (only if ever needed)

```sql
-- (order matters — see §5.5 for the shared constraint note)
drop table if exists public.growth_document_events;
drop table if exists public.growth_documents;
delete from storage.buckets where id = 'growth-os-documents';  -- only when empty
-- Restoring the narrow activity constraint: only when BOTH 000002 and 000003 are rolled back.
```

- **Deleting the bucket is irreversible for its objects themselves.** The bucket delete only succeeds when empty; object bytes are removed via the Storage API/dashboard first.
- **Can rollback lose data?** Yes: all document **metadata and audit history** (`growth_documents`, `growth_document_events`), and — if the bucket is emptied and deleted — the uploaded files. There is no backup of storage bytes (§11). Export anything you want to keep **before** rollback.
- **Can rollback interrupt functionality?** Yes — the documents panels disappear (they render “unavailable”).
- Approve/reject independently.

---

## 7. Migration 000004 — lifecycle owner policies (Finding B)

**File:** `supabase/migrations/20261201000004_growthos_lifecycle_owner_policies.sql` · **Risk: low** · **Data: none (policies + privileges)** · **Independently approvable: yes**
_Second-pass amendment: an explicit `revoke all … from public` now runs per table (no-op today — PUBLIC held no entries — defence in depth if default ACLs ever change). Effective privileges re-verified after the amendment: §7a._

### 7.1 Complete SQL (verbatim from the file — this is exactly what would run)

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

### 7.2 What it changes

| Object                                       | Before                              | After                                                                                                                                                                                                                                                                                                                         |
| -------------------------------------------- | ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 13 lifecycle tables — RLS                    | enabled, **zero policies**          | enabled, one owner policy each: `FOR ALL using (growth_is_owner()) with check (growth_is_owner())`                                                                                                                                                                                                                            |
| 13 lifecycle tables — `PUBLIC`               | none today (relacl verified, §7a.1) | explicit `revoke all from public` added anyway (defence in depth; idempotent)                                                                                                                                                                                                                                                 |
| 13 lifecycle tables — `anon` grants          | FULL (`arwdDxtm`)                   | **none** (revoked)                                                                                                                                                                                                                                                                                                            |
| 13 lifecycle tables — `authenticated` grants | FULL (`arwdDxtm`)                   | **SELECT, INSERT, UPDATE only** — DELETE/TRUNCATE/REFERENCES/TRIGGER/MAINTAIN revoked; nothing inherited via PUBLIC (nothing to inherit). App audit: zero `.delete()` call sites on lifecycle tables; upsert needs INSERT+UPDATE only; prospect purge runs through security-definer RPC + FK CASCADE at definer level (§7a.5) |
| `postgres`, `service_role`                   | FULL (`arwdDxtm`)                   | unchanged (server/postgres keep full — service role bypasses RLS by design for server-side readers; narrowing it is optional follow-up, §15)                                                                                                                                                                                  |
| Tables created/dropped, data                 | —                                   | none                                                                                                                                                                                                                                                                                                                          |

### 7.3 Precise security implications

- **The owner’s JWT now sees exactly the rows it should** — all rows (there is exactly one owner identity, and the policy is identity-based, not row-owner-based). Nothing about other users changes: any hypothetical unrelated `authenticated` identity still gets **zero** rows (verified, §8.4).
- **`TRUNCATE` is not gated by RLS**; removing it from `authenticated` closes the one privilege that bypassed the zero-policy wall in principle (PostgREST does not expose TRUNCATE today, so this was not exploitable through the API — defence in depth, not a live CVE).
- **`DELETE` removed from `authenticated`** — intentional: nothing in the app deletes lifecycle rows via the owner JWT; deletion flows (prospect purge, enquiry bin) are service-role or RPC-based and unaffected.
- Revoking from `anon` removes a privilege the app never used (public site has no Supabase client at all).
- Policies are `FOR ALL` with matching `USING`/`WITH CHECK`, so INSERT/UPDATE/DELETE/SELECT are all owner-gated symmetrically.

### 7.4 Verified evidence (BEGIN … ROLLBACK simulation, 2026-12-01, rolled back, nothing persisted)

With the amended statements (policies + `revoke anon` + `revoke authenticated` + grant select/insert/update) applied inside a transaction:

- Effective privileges, labeled and rolled back (§7a.2 matrix): **anon = none**; **authenticated = INSERT, SELECT, UPDATE**; **service_role = `{DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE}`**; **postgres = same FULL** — uniformly on all 13 tables; `PUBLIC` entries = 0 anywhere (aclexplode over relacl). ✔
- Owner JWT: INSERT (`sim-lifecycle`, planning), UPDATE (→ active), SELECT — all accepted (no error raised); nothing persisted. ✔
- Unrelated `authenticated` identity (`sub=11111111-…`, `unrelated@example.com`): SELECT on projects/proposals/contacts/project_tasks → **0 rows**; INSERT → **`42501 new row violates row-level security policy for table "growth_projects"`**. ✔
- `anon` after revoke: SELECT → **`42501 permission denied for table growth_projects`** (hard error, not zero rows). ✔
- All earlier 13-table `SELECT count(*) = 0` probes under owner JWT (pre-fix) confirm today’s silent-zero behaviour.

### 7.5 Dependencies & code coupling

- **None** on the other migrations; self-contained.
- Code that starts returning data once this is applied (and was silently empty before): GrowthOS pipeline/proposals/projects/retention/analytics screens, business-summary figures that read lifecycle tables, task lists on prospect pages.
- **If you reject 000004**, production keeps rendering silent zeros in those screens — no error, just empty. That is the status quo; the PR does not force you into this change.

### 7.6 Rollback (only if ever needed)

```sql
drop policy if exists growth_contacts_owner on public.growth_contacts;   -- ×13, one per table
grant all on public.growth_contacts to anon;                              -- ×13, restores default exposure
grant all on public.growth_contacts to authenticated;                     -- ×13, restores default grants
```

- **Can rollback lose data? No.** **Can it interrupt functionality?** It reverts to the silent-empty behaviour — not an error state, just empty screens; but the restored PUBLIC/anon grants are the exact exposure this migration removes, so prefer fixing forward over rolling back.
- Approve/reject independently.

### 7a. Second-pass security verification (explicit owner request, 2026-12-01)

#### 7a.1 Does PUBLIC hold anything? No — verified at the ACL level

`has_table_privilege()` does not accept `PUBLIC` as an argument (it is not a role — error `42704 role "PUBLIC" does not exist` is expected), so PUBLIC was verified directly on the catalogs, both before and inside the rolled-back amendment:

- `relacl` on each of the 13 tables (current, pre-migration): `{postgres=arwdDxtm/postgres, anon=arwdDxtm/postgres, authenticated=arwdDxtm/postgres, service_role=arwdDxtm/postgres}` — **no empty-grantee (`=/…`) PUBLIC entries on any table**.
- `pg_default_acl` for schema `public`, for both grantors (`supabase_admin` and `postgres`) and all object types (`r` tables, `f` functions, `S` sequences): grants to postgres/anon/authenticated/service_role only — **again no PUBLIC entries**.
- `aclexplode(relacl) … where grantee = 0` **after** the amendment: **0 rows across all 13 tables**.
- Therefore revoking from `anon`/`authenticated` does remove the effective exposure (there is nothing inherited via PUBLIC on these tables today), and the migration additionally `revoke all … from public` keeps that true even if default ACLs change later. No privilege on these tables is reachable through PUBLIC — now or after the amendment.

#### 7a.2 Effective privileges after the amendment (rolled-back; labeled; uniform across all 13)

`has_table_privilege(<role>, 'public.<table>', <priv>)` — which for real roles _includes_ any PUBLIC/role-membership inheritance (there is none here) — returned, identically for all 13 tables:

| Role               | Effective privileges                                                                                   |
| ------------------ | ------------------------------------------------------------------------------------------------------ |
| `PUBLIC`           | none (ACL verified: 0 grantee-0 entries; default ACLs clean)                                           |
| `anon`             | **none**                                                                                               |
| `authenticated`    | **INSERT, SELECT, UPDATE** — no DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN                        |
| `service_role`     | DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE (full; bypasses RLS by design) |
| `postgres` (owner) | DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE (full; table owner)            |

#### 7a.3 Owner policies vs unrelated authenticated identity (rolled-back)

With the amendment applied and claims set to the real owner (`sub=c4bc43b2-…`, femzykenterprisesltd@gmail.com): `growth_is_owner()` → **true**; INSERT `sim-public-probe`, UPDATE (→ active), SELECT — owner flow intact (verified in-transaction, rolled back).

With claims set to an unrelated identity (`sub=11111111-…`, unrelated@example.com): `growth_is_owner()` → **false**; `SELECT count(*)` on projects/proposals/contacts/project_tasks → **0, 0, 0, 0**; `UPDATE … WHERE id = <fixture>` → **0 rows affected** (RLS); `INSERT` → **`42501 new row violates row-level security policy for table "growth_projects"`** (grant present, policy rejects). `DELETE` by unrelated (and by the owner) is impossible at the grant level: `authenticated` holds no DELETE on any of the 13 tables (`has_table_privilege('authenticated', …, 'DELETE') = false` for all 13; `42501 permission denied for table growth_projects` observed live). Rollback discarded the fixture and all probe effects.

#### 7a.4 `growth_is_owner()` — live inspection (2026-12-01)

| Question                     | Answer (evidence)                                                                                                                                                                                                                                                                                                                                                                                 |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SECURITY DEFINER or INVOKER? | **SECURITY DEFINER** (`security_definer = true`) — reads `auth.users` as the definer; callers cannot probe the table directly                                                                                                                                                                                                                                                                     |
| Fixed search_path?           | **Yes — `SET search_path TO ''`** (`proconfig`); all references are schema-qualified (`auth.users`)                                                                                                                                                                                                                                                                                               |
| Function owner?              | **`postgres`**; only the owner/superuser can redefine it                                                                                                                                                                                                                                                                                                                                          |
| Volatility?                  | `STABLE` — safe for RLS policy evaluation                                                                                                                                                                                                                                                                                                                                                         |
| Execution permissions?       | ACL = `{postgres=X/postgres, authenticated=X/postgres}` — **EXECUTE only**, only `postgres` and `authenticated`; **no PUBLIC entry**; anon cannot execute (`has_function_privilege('anon', …, 'EXECUTE') = false`; authenticated / service_role / postgres = true / false / true — service_role intentionally without EXECUTE; it bypasses RLS so policies never call the function on its behalf) |
| Impersonation path?          | None identified: `auth.uid()` derives from the verified GoTrue session JWT (`request.jwt.claims`); users cannot mint a JWT for another `sub`; the function pins `lower(email) = 'femzykenterprisesltd@gmail.com'` **and** `email_confirmed_at IS NOT NULL` against the authoritative `auth.users` row (not user metadata). Unrelated identity simulated above (§7a.3) → `false`.                  |

#### 7a.5 Does the app require DELETE anywhere on the 13 tables? No

- Application code: zero `.delete()` calls on lifecycle tables (grep over `app/`, `lib/`, `scripts/`; only an unrelated `Map.delete` in the e2e mock).
- SQL: zero `DELETE FROM public.growth_<lifecycle>` statements anywhere in migrations.
- Deletion design: **hard delete happens only through `growth_delete_prospect(uuid)`** — a `security definer`, owner-checked (`growth_is_owner()`) RPC granted EXECUTE to `authenticated`; it deletes from `growth_prospects` and lifecycle rows follow via `ON DELETE CASCADE` (definer-level privilege) — or keep the row with `ON DELETE SET NULL` where designed (`growth_projects.prospect_id`). Soft-delete/status-transition patterns apply elsewhere (enquiries bin, documents `deleted_at`, `lost`/`cancelled`/`not_a_fit` states, revision supersession). Never row DELETE via the owner JWT.

Conclusion: **DELETE/TRUNCATE/REFERENCES/TRIGGER/MAINTAIN for `authenticated` is not required by any code path; retaining their removal is correct.** If a genuine delete case ever appears, add it explicitly with its own review.

#### 7a.6 Method notes & residual uncertainties (honest)

- `has_table_privilege()` for `PUBLIC` does not exist (PUBLIC is not a role) — PUBLIC was verified on `pg_class.relacl` / `pg_default_acl` directly (grantee = 0), the authoritative ACL-level check. For real roles, `has_table_privilege` **does** account for PUBLIC/role inheritance — the §7a.2 matrix is effective, not decorative.
- The unrelated-user isolation evidence uses **synthetic** `request.jwt.claims` inside rolled-back transactions — there is exactly one real user (you) and I will not create a second account in your production auth. The RLS policy itself is identity-complete and does not depend on heuristics.
- `service_role` keeps full privileges by design (server-only, bypasses RLS). Narrowing it is an optional follow-up (§15 item 5), left out to keep 000004 minimal.
- `MAINTAIN` (PG17) is part of FULL and is revoked from anon/authenticated; it is not exposed by PostgREST regardless.
- Storage/gmail/enquiries are unaffected by 000004 (their zero-policy states are deliberate; §2.1).

---

## 8. Lifecycle-table root-cause analysis (complete)

### 8.1 What the 2026-11-30 lifecycle migration did

`supabase/migrations/20261130000001_growthos_lifecycle.sql` created 13 tables (`growth_contacts … growth_retention_reviews`) with `enable row level security` and **no policies at all**, relying on default PUBLIC grants being harmless because zero policies = deny. That reasoning is correct for blocking access (deny-by-default works), but it has two side effects nobody accounted for:

1. **The owner’s own JWT also sees nothing.** Every GrowthOS lifecycle query from the admin app (via PostgREST with the publishable key + user JWT) silently returns zero rows. Not an error — an empty screen.
2. **The deny is policy-based only.** The underlying table privileges (`anon`, `authenticated`: FULL CRUD incl. TRUNCATE/REFERENCES/TRIGGER) are still in place; only RLS stops the rows. Grants were never scoped.

### 8.2 How access actually flows (so the fix is obvious in context)

- Browser → never touches Supabase directly (no browser client in the app).
- Public site → server actions/routes only.
- Admin → server components/actions → `requireOwner()` → either (a) owner-JWT queries via `@supabase/ssr` (`anon` key, user cookie → role `authenticated`), or (b) service-role REST for `enquiries`/analytics/attribution (`lib/enquiry-store.ts`).
- Foundation/intelligence tables (`growth_prospects`, `growth_activity`, `growth_tasks`, …) already carry `growth_is_owner()` policies, so the admin app works there (counts, lists, actions). The 13 lifecycle tables do not — hence empty pipeline/proposals/projects screens since 2026-11-30.

### 8.3 Owner identity mapping (verified)

- `auth.users`: exactly one row — id `c4bc43b2-d5bd-448e-bac8-02f87df9dcc8`, `email = femzykenterprisesltd@gmail.com`, `email_confirmed_at` set.
- `growth_is_owner()` (SQL, `security definer`, `search_path = ''`): `exists (select 1 from auth.users where id = auth.uid() and lower(email)='femzykenterprisesltd@gmail.com' and email_confirmed_at is not null)`.
- The admin gate (`ownerSession()` in `lib/admin-auth.ts`) requires the same confirmed email **server-side on every request** and redirects to `/admin/sign-in` otherwise.
- So the proposed policy’s `growth_is_owner()` is anchored to the _authoritative_ auth.users record — not to user-editable metadata, not to the `authenticated` role in general.

### 8.4 Unrelated-user isolation (verified by simulation, not assumed)

With the proposed policies applied inside a rolled-back transaction, as an arbitrary JWT (`sub=11111111-2222-4333-8444-555555555555`, `email=unrelated@example.com`):

- `select count(*)` on `growth_projects`, `growth_proposals`, `growth_contacts`, `growth_project_tasks` → **0, 0, 0, 0**.
- `insert into growth_projects …` → **`42501: new row violates row-level security policy for table "growth_projects"`** (repeatable for other tables; same `WITH CHECK` clause).

Because `auth.users` contains only the owner today, no real unrelated user exists yet — but the policy layer does not depend on that contingency; it enforces isolation on its own.

### 8.5 Anon isolation (verified by simulation)

After the proposed `revoke all … from anon`: `select … from growth_projects` as role `anon` → **`42501 permission denied`** (hard stop, not merely zero rows). Public pages remain unaffected (they hold no Supabase credentials).

### 8.6 Service-role discipline (server-side audit)

Every service-role (bypasses RLS) call site was audited this round:

| Module                                            | Used for                                                                     | Gate before use                                                                                                           |
| ------------------------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `lib/enquiry-store.ts` (`restStore`/`enquiryApi`) | enquiries REST, analytics events, attribution view, `enquiriesActiveCount()` | callers are owner-gated routes/pages/actions (`requireOwner`/`ownerSession`) or the public enquiry endpoint (writes only) |
| `lib/growth-documents.ts`                         | storage bytes: signed URLs, upload/delete objects                            | only called from `document-actions.ts` after `requireOwner()`                                                             |
| `lib/analytics/server.ts`                         | aggregated first-party analytics for admin                                   | `lib/analytics/server.ts` is imported only by admin analytics surfaces, themselves owner-gated                            |
| `lib/growth/attribution.ts`                       | attribution view rows                                                        | called by analytics page (`requireOwner()`) and business-summary route (`ownerSession()` + 401)                           |

No service-role usage exists in any client component (grep-verified; `import 'server-only'` added to `lib/enquiry-store.ts` as build-enforced belt-and-braces).

### 8.7 The fix proposed (000004) is the foundation pattern, not a broadening

- Policies are `FOR ALL … growth_is_owner()` — identical in shape to the foundation tables.
- No `authenticated` blanket access is granted: grants are narrowed (SELECT/INSERT/UPDATE only), anon gets nothing.
- RLS is not disabled anywhere; nothing is "solved" by turning security off.

### 8.8 Residual risks & honest notes

- `postgres` (the owner role used by the Supabase connector and migrations) keeps full privileges — unchanged, unavoidable, and not exposed to the app.
- `service_role` keeps full privileges on lifecycle tables by default (only the view is reduced in 000001). Leaking service-role key = full compromise, as always; key lives only in server env. If you want, a follow-up migration can narrow service_role to SELECT/INSERT/UPDATE as well — say the word and I’ll prepare it (not included now: it would exceed “additive, minimal” and needs its own review). (Effective privileges re-measured 2026-12-01 — §7a.2; PUBLIC inheritance verified absent — §7a.1.)
- `TRUNCATE` via PostgREST: not exposed by PostgREST at all; the revoke is defence in depth.

---

## 9. Attribution-view security correction — confirmation with evidence

**Amended migration 000001** now encodes least privilege: `revoke all … from public, anon, authenticated; revoke all … from service_role; grant select … to service_role; alter view … security_invoker = on`. (The earlier version granted service_role full CRUD; this round narrowed it to SELECT — the precise line is in the SQL embedded in §4.1.)

### 9.1 Effective grants (rolled-back simulation, labeled, 2026-12-01)

| Role                        | Privileges after applying amended 000001 | Can read view?                                                          |
| --------------------------- | ---------------------------------------- | ----------------------------------------------------------------------- |
| `postgres`                  | FULL                                     | (owner of view)                                                         |
| `service_role`              | **SELECT only**                          | **yes** — probe returned the 2 enquiries (direct/untagged bucket)       |
| `authenticated` (owner JWT) | **none**                                 | **no** — `42501 permission denied for view growth_campaign_attribution` |
| `anon` / `public`           | **none**                                 | no (same 42501)                                                         |

### 9.2 Why this is safe to approve alongside the code as written

Both call sites were converted in commit 0443646 to read via the service role:

- `app/admin/growth-os/analytics/page.tsx` — `requireOwner()` first, then `campaignAttribution(25)` → `restStore('growth_campaign_attribution?select=*…')` via `enquiryApi` (service-role key, `apikey` header; Bearer only for legacy JWTs).
- `app/admin/export/business-summary/route.ts` — `ownerSession()` + 401 otherwise, then `campaignAttribution(50)`.

No other reader of the view exists anywhere in the repo (grep-verified). If you reject 000001, both screens behave exactly as today.

### 9.3 Remaining exposure, stated precisely

- Between today and approval, the view grants remain as they are (PUBLIC full CRUD) — blocked only by the view’s `security_invoker=true` + `enquiries` zero-policy RLS. No data has leaked through it (any read errors out), but the grant list is not something to keep.
- `service_role` SELECT is the minimum needed by the admin UI; the view is not updatable meaningfully.

---

## 10. Document-management security model review

Scope: proposed migration 000003 + `lib/growth-documents.ts` + `app/admin/growth-os/document-actions.ts` + DocumentsPanel + events table.

### 10.1 Checklist against your requirements

| Requirement                          | Implementation                                                                                                                                                                                                                                        | Verdict                           |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| Private bucket `growth-os-documents` | `public=false`, `file_size_limit=10485760`, MIME allow-list; **no `storage.objects` policies** (verified 0) → no direct Supabase-role access at all                                                                                                   | ✔ (pending approval)              |
| MIME allow-list                      | 13 types, enforced at bucket + app (`ALLOWED_DOCUMENT_TYPES`) + extension map for `application/octet-stream` browsers                                                                                                                                 | ✔                                 |
| 10 MB cap                            | bucket limit + `size_bytes` CHECK ≤ 10485760 + app `MAX_DOCUMENT_BYTES`                                                                                                                                                                               | ✔                                 |
| 120 s signed URLs                    | `createSignedDocumentUrl(path, 120)`; minted only server-side via service role after `requireOwner()`                                                                                                                                                 | ✔                                 |
| Owner check on every document path   | `uploadDocument`, `downloadDocument`, `deleteDocument` each call `requireOwner()` **before** touching storage or DB                                                                                                                                   | ✔ (code-read this round)          |
| Manipulated-ID safety                | `downloadDocument` fetches the row **by id** with the owner JWT; RLS limits to owner (only owner exists) — a guessed/foreign UUID returns no row → `redirect(…?docnotice=download-missing)`; no signed URL is created, nothing logged except the miss | ✔                                 |
| Cross-entity lists                   | DocumentsPanel lists by entity with owner-JWT queries; other users have no rows to see (zero policies + no policies → deny)                                                                                                                           | ✔                                 |
| Soft delete                          | `deleted_at`/`deleted_by`; list queries filter `deleted_at is null`; row never hard-deleted by the app                                                                                                                                                | ✔                                 |
| Audit trail                          | `growth_document_events`: uploaded/downloaded/deleted(+restored) with actor + detail; written best-effort, never blocking                                                                                                                             | ✔                                 |
| Activity integration                 | prospect documents also log `document_uploaded`/`document_deleted` to `growth_activity` (allowed by widened constraint — §5)                                                                                                                          | ✔                                 |
| Signed URL scope                     | path is `{entity_type}/{entity_id}/{uuid}-{name}`, URL-safe, no wildcard; token embedded; expires 120 s                                                                                                                                               | ✔                                 |
| Orphan cleanup                       | upload succeeds but row insert fails → `removeDocumentObject()` best-effort delete                                                                                                                                                                    | ✔                                 |
| Restore flow                         | `document_events.event` includes `restored`; no restore UI yet — honest gap, listed in §15                                                                                                                                                            | ⚠ pending (feature, not security) |

### 10.2 Attack walk-through (what an attacker can and cannot do)

1. **Unrelated authenticated user guesses a document id** → owner-JWT/RLS returns 0 rows → no signed URL, generic notice. Cannot read metadata, cannot download.
2. **Unrelated user calls the storage API directly** → no `storage.objects` policy exists → `400/403`; bucket is private; anon revoked.
3. **Anonymous internet user** → no credentials; public site never links to storage paths; signed URLs are minted per owner action and expire in 2 minutes.
4. **Owner’s XSS → token theft** → attacker inherits owner privileges for the session cookie lifetime (httpOnly mitigates exfiltration; SameSite=Lax; secure in production). Same exposure as any session auth; noted, not solvable in this PR.
5. **Path traversal via filename** → `sanitizeDocumentFileName` strips separators/control chars; storage path prefixed with entity UUID + random file UUID; `x-upsert:false`.
6. **Oversized / wrong-type upload** → rejected at app (typed/declared + size), at storage bucket (10 MB + MIME list), at table CHECK (size). Triple enforcement.
7. **Enumeration of storage paths** → signed URLs are capability URLs; unguessable path (randomUUID) + short TTL + no listing endpoint exposed.

### 10.3 One follow-up worth your decision (not part of 000003)

Add a **restore** action (undo soft delete) — the event taxonomy already anticipates it. One server action + button; say the word and I’ll prepare it as a separate, approval-gated change.

---

## 11. Backup verification — exactly where to look (dashboard-only)

**No backup is claimed — none is verified.** Backup configuration lives only in the Supabase Dashboard; the authorised connector has no backup endpoint, and I have not seen your dashboard. Do the following yourself (≈5 minutes) and paste the outcome into `docs/cto-handover-2026-11-30.md`:

1. Open the Supabase Dashboard → project **enhvqlqsuulfjyvmqxxv** → **Database → Backups** (scheduled backups: `…/dashboard/project/_/database/backups/scheduled`).
   - Record: is a backups page shown? What is the **timestamp of the latest successful backup**? What **retention window** (7/14/30 days)?
   - Docs (verified 2026-12-01, pgbackrest/physical backups; this project is PG 17.12 ≥ 15.8.1.079 so physical daily backups apply on paid plans): **Pro = daily, 7 days; Team = 14 days; Enterprise = 30 days.** The **Free plan has no managed backups** — you would need `supabase db dump` exports.
2. Check **Database → Backups → Point in Time** (`…/dashboard/project/_/database/backups/pitr`):
   - PITR is a paid add-on (Pro and above). It is **not** evidenced here (branching already failed with HTTP 402 `entitlement_required`, i.e. current plan gates these features — strong but not conclusive for PITR specifically).
   - If enabled: note the earliest/latest recovery points and timezone. Docs: ~2-minute WAL cadence (RPO ≈ 2 min); enabling PITR replaces daily backups.
3. Note the **Billing/Plan** page line only (Free/Pro/Team) — no other billing detail needed.

Explicitly **not** to do (and not done): no restore, no PITR activation, no rehearsal against a scratch target (branching blocked by plan; a throwaway project is a paid decision — your call). Recovery procedure notes remain in `docs/production-recovery-2026-12-01.md` §3 (dashboard restore → PITR → logical salvage → rebuild schema from repo → Vercel rollback).

Two hard facts to carry forward:

- **Database backups do NOT include Storage API object bytes** (only metadata). If 000003 is approved and documents are uploaded, those files have no managed-backup protection; the DB side (metadata/audit) does. Keep independent copies of anything indispensable.
- Deleting a Supabase project permanently deletes its backups; restores make the project inaccessible while running. Neither is performed or proposed.

---

## 12. QA documentation

Full memo: `docs/qa-2026-12-01.md` (+ `docs/qa-2026-12-01/results.json`, 8 screenshots). The memo is now re-scoped into the five distinct quality strata below — **do not let “QA passed” blur them**:

| #   | Stratum                                                        | Status                             | Evidence                                                                                                                                                                                                                                                                                          |
| --- | -------------------------------------------------------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **Public-page browser QA** (real Chromium vs production build) | **Verified**                       | 19 public routes × 1440/390 px + 7 service pages + legal + reduced-motion pass + client-side post-navigation; screenshots + results.json. Sole console error = Google Fonts CDN unreachable from this sandbox (environmental; production reachable).                                              |
| 2   | **Unauthenticated admin-route browser checks**                 | **Verified**                       | 9 admin URLs all render the sign-in shell; no workspace content painted; `/admin/growth-os` etc. protected.                                                                                                                                                                                       |
| 3   | **Authenticated admin UI browser tests**                       | **Outstanding — not executed**     | Requires owner credentials in a browser; not used without approval. Mocked e2e covers logic paths (assign/notify/documents soft-delete/etc.) but is **not** a browser verification. Owner spot-check recommended after merge.                                                                     |
| 4   | **Mocked e2e** (CI)                                            | Passing 111/111                    | `scripts/e2e/full-workflow-check.mjs`; deterministic fakes for Supabase/storage/network; sections include document + notification flows. CI runs this only. **Not an integration test.**                                                                                                          |
| 5   | **Real Supabase integration tests**                            | **Blocked (platform entitlement)** | `npm run test:integration` → `scripts/integration/real-preview-check.mjs`; refuses production ref; would exercise real auth/RLS/persistence on a **preview** branch. Supabase branching → HTTP 402 `entitlement_required` (Pro plan). **Never run — no real-persistence claim is made anywhere.** |

Mocked e2e is deliberately _not_ described as integration testing anywhere in the docs. Authenticated admin surfaces are explicitly marked not-browser-verified in the acceptance matrix.

---

## 13. Code fixes this round

Commits on the branch (pushed, CI green): `d68561f`, `6cb5cf1`, plus the second-pass 000004 amendment (explicit PUBLIC revoke + effective-privilege re-verification, documented in §7a). Nothing applied to production; migrations remain proposals.

1. **Silent-zero enquiries counts (defect, fixed).** `app/admin/growth-os/analytics/page.tsx` and `app/admin/export/business-summary/route.ts` counted `enquiries` with the **owner JWT** — but `enquiries` carries RLS with zero policies, so the count was always **0** (no error). The admin business summary CSV and the analytics page would have reported “0 enquiries” forever. Both now call `enquiriesActiveCount()` (`lib/enquiry-store.ts` → service-role REST, `Prefer: count=exact`, `HEAD` on `enquiries?select=id&deleted_at=is.null`). Failure mode is `null` → renders “not measured”, never a fabricated 0.
2. **`import 'server-only'`** added to `lib/enquiry-store.ts` (holds the service key) — build now fails if a client component ever imports it. `lib/analytics/server.ts` and `lib/growth-documents.ts` already had it.
3. **Activity-log double-write / silent-drop (defect, fixed).** `task-actions.ts` manually inserted `task_created` (duplicating the `growth_tasks_audit` trigger) and `task_status_changed` — the latter **violated** the old `growth_activity_event_check` constraint and was silently swallowed by the `try/catch`, so nothing was logged at all. Manual inserts removed in favour of the trigger; app-level `task_assigned`/`document_uploaded`/`document_deleted` events added to the widened CHECK (§5/§6).
4. **Migration 000001 amended** — `service_role` narrowed from full CRUD to SELECT-only (§9).
5. **Migration 000002/000003** — `growth_activity_event_check` widened idempotently (both files, so either applies standalone); rollback ordering documented in both headers.
6. **Migration 000004 amended** — `authenticated` narrowed to SELECT/INSERT/UPDATE; `anon` revoked; `TRUNCATE/REFERENCES/TRIGGER/DELETE` removed; rollback documented (§7). Header corrected (13 tables, not 15).

Validation after changes: `npm run lint` clean · `npm run build` compiled · mocked e2e **111/111** · `git diff` limited to the files named above.

---

## 14. Cross-migration dependencies, rollback summary & production risks

### 14.1 Interdependency graph

```
000001 (view privileges)     — independent
000002 (tasks/notifications) — shares idempotent activity-CHECK widening with 000003
000003 (documents)           — shares idempotent activity-CHECK widening with 000002
000004 (lifecycle policies)  — independent
```

Application order if you approve all four: **000001 → 000004 → 000002 → 000003** (any order works; this keeps “fix visibility first, features second”). Applying none is a legitimate option; applying only 000004 stops the silent-empty screens; only 000001 tightens the view; only 000002/000003 bring their UI surfaces online.

### 14.2 Rollback decision table

| Migration | Undo =                                                   | Data lost on undo                                                                                                            | Interrupts                                             |
| --------- | -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| 000001    | re-grant block (file header) + revert 2 call sites (git) | none                                                                                                                         | nothing (admin already service-role)                   |
| 000002    | §5.6                                                     | assignment history, notifications, prefs, task assignee/priority/closed_at                                                   | tasks/notifications UI                                 |
| 000003    | §6.7                                                     | document metadata + audit trail (+ **files** if bucket emptied/deleted — export first; storage bytes have no managed backup) | documents UI                                           |
| 000004    | §7.6                                                     | none                                                                                                                         | restores silent-empty lifecycle screens (not an error) |

### 14.3 Production risks, ranked & honest

1. **Unapplied 000004 = silent emptiness** on every GrowthOS lifecycle surface after merge/deploy (current behaviour; not an outage, but functionally blind). Accept only knowingly.
2. **Unapplied 000001 =** wide view grants persist. No leak today; lingering hygiene debt.
3. **000002/000003 rollback =** real but post-apply data only; rehearse drop order on a preview if ever needed.
4. **Storage bytes ≠ backed up.** Independent copies of critical documents are on you (Supabase backups cover DB metadata only).
5. **Vercel promotion** remains a separate approval; merging without promoting does nothing to production.
6. **Gmail/Brevo/Hunter/OpenAI** remain dark until you separately approve credentials/flags; the enquiry → owner-email path has never been live-tested (by design).

---

## 15. Incidents, defects & hardening follow-ups (honest list)

**Found & fixed this round (code only, in PR #35):** silent-zero enquiries (§13.1) · lost/duplicate activity events (§13.3) · missing `server-only` guard (§13.2) · stale migration header count (§13.6).

**Open, owner decisions outstanding — none blocking, all yours:**

1. Apply/reject the four migrations (§4–§7).
2. Backup confirmation in the dashboard (§11).
3. Enquiry `email_digest` — defaults off; enabling sends email = needs separate approval + Brevo sender verified.
4. Document **restore** action (undo soft delete) — event taxonomy ready; additive server action + button (§10.3).
5. Optional hardening: narrow `service_role` on the 13 lifecycle tables to SELECT/INSERT/UPDATE (mirror of 000004 for the service role) — additive migration, needs your approval.
6. Optional hardening: magic-byte MIME sniffing for uploads (§6.5.2).
7. Optional hardening: `entity_id` existence check in `uploadDocument` (§6.5.1).
8. Integration tests unblocked only by a plan upgrade (branching) or a throwaway preview project — your call; `npm run test:integration` is ready and refuses the production ref.
9. Authenticated admin UI visual pass with you present (or with a one-time session you grant me) — §12 stratum 3.

**Never claimed, still true:** backups unverified · real persistence/RLS unexercised · authenticated UI unverified · nothing merged/applied/emailed/deployed/paid · Google Fonts console error is environmental, not fixed by silencing.

---

## 16. Owner decision sheet

Reply with any subset (nothing is applied without you):

```
000001 — approve / reject      view hardening (SELECT-only service_role)
000002 — approve / reject      task assignment + in-app notifications
000003 — approve / reject      private document bucket + metadata/audit
000004 — approve / reject      lifecycle owner policies + least-privilege grants
000005 — approve / reject      backup run ledger (powers the /admin/backup dashboard)
merge    — approve / not yet   PR #35 merge (separate from migrations)
promote  — approve / not yet   Vercel production promotion (separate again)
```

Recommended if you approve migrations: **000001 + 000004 first** (visibility + hygiene), then 000002/000003 (features). After applying, I will smoke-check (counts > 0, one notification round-trip, one test document upload→download→soft-delete on your say-so) and report before any merge.

Reminders: preview stays up during review; production untouched regardless of your answers here; any external communication, paid action, or live enquiry test needs its own explicit approval.

## 17. Addendum (2026-12-01, backup mandate) — Migration 000005

A fifth, optional migration was added with the Backup & Recovery System. It is **additive-only, zero data changes, independently rejectable**. Full SQL lives at `supabase/migrations/20261201000005_backup_runs.sql` (byte-exact copy below; verified identical by diff before commit).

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

**Purpose.** Append-mostly ledger (`public.growth_backup_runs`) recording kind/status/destination/timestamps/size/SHA-256/verify detail of each backup attempt. `status` check-constrains to `created | uploaded | verified | failed | expired`, enforcing the created-vs-verified distinction at the database layer.

**Security analysis.**

- Table has **no client-writable privileges**: `authenticated`/`anon`/`public` are revoked entirely except a bare `SELECT` for `authenticated`, gated by policy `growth_backup_runs_owner_select` (`growth_is_owner()`). The app reads history via the owner session; the backup workflow writes via the service key (bypasses RLS), same pattern as `enquiries`.
- Policy is SELECT-only, `growth_is_owner()`-gated; owner identity verified in §7a.4 (SECURITY DEFINER, `search_path=''`, `email_confirmed_at` pinned).
- No secrets are stored — only hashes/sizes/statuses. Losing this table leaks operational metadata only.
- Additive; no changes to existing tables, functions, or policies.

**Rollback.** `drop table if exists public.growth_backup_runs;` — the dashboard then reports “ledger not readable”; backups themselves are unaffected.

**Evidence.** Applied on the disposable PG16 drill cluster (real migrations, real roles): authenticated owner SELECT → OK (0 rows, no error); authenticated unrelated user SELECT → 0 rows (policy hides); authenticated INSERT → permission denied; authenticated DELETE → permission denied; anon SELECT → permission denied. Lint/typecheck/build green. Not applied to production.

**Recommendation.** Approve 000005 if you want the `/admin/backup` dashboard to show live history; reject otherwise — the workflow still logs full evidence to Actions.
