-- Provenance note: this repository file is SQL source, not execution-status metadata.
-- Authorization, ledger presence, catalog evidence, and chronology are documented separately in
-- docs/production-migration-execution-2026-12-06.md.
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
