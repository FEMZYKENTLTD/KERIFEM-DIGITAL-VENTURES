**STATUS UPDATE (2026-12-01): SUPERSEDED BY IMPLEMENTATION.** This proposal is now implemented in PR #35:
extended `growth_tasks` (assignee/priority/closed_at), append-only assignment history, in-app
notifications with read/unread state, a singleton preferences record (email digest permanently
off until separately approved), activity records in `growth_activity`, a notifications inbox at
`/admin/growth-os/notifications`, and a header unread badge. The additive migration
`supabase/migrations/20261201000002_task_assignment_notifications.sql` is READY but NOT applied
(owner approval required). See `docs/acceptance-matrix-2026-12-01.md` items A2/D.

---

# Proposal — GrowthOS task assignment & notifications (needs owner approval)

_Status: PROPOSAL ONLY. Nothing here has been applied. Awaiting owner decision before any migration, code or message channel is created._

## Why blocked today

- `growth_tasks` has no assignee concept: columns are `prospect_id, title, due_date, status, created_by` (owner-only). There is one owner account; "assignment" today means assigning to yourself, which is what the current UI implies.
- Notifications (email, push, WhatsApp) are an **external communication channel** — enabling any of them without approval violates the no-unapproved-communications rule.

## Proposed minimal design (zero new vendors, additive migration)

```sql
-- proposal only — do not apply without approval
alter table public.growth_tasks
  add column if not exists assignee text default 'owner'
    check (assignee in ('owner', 'client', 'partner', 'contractor')),
  add column if not exists closed_at timestamptz;
alter table public.growth_project_tasks
  add column if not exists notified_at timestamptz;
```

- `assignee` is a free-form role label (not a user id) — deliberately avoids a multi-user
  permission model that does not exist yet.
- **Notifications** stay in-app: a "Due today / overdue" lane on `/admin/growth-os/tasks` (already
  surfaced via recommended next actions) plus an optional Brevo email to the owner only, gated by
  `BREVO_API_KEY` + explicit `GROWTHOS_TASK_DIGEST=1`, off by default. No client-facing sending.
- Rollback: `alter table ... drop column assignee, drop column closed_at, drop column notified_at;` (drops only new columns).

## Explicitly out of scope without further approval

Client-facing assignment, SMS/WhatsApp delivery, scheduled digests via cron (needs platform/scheduling decision), and any third-party notification vendor.
