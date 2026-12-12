-- BASELINE — the production `enquiries` schema, captured from the live database.
--
-- Why this file exists.
--
-- Until now, `public.enquiries` had no migration. It was created directly against
-- production on 2026-11-21 through five ledger entries that have no repository migration:
--
--   20261121150119  create_private_enquiries
--   20261121174336  enquiry_admin_and_metrics
--   20261122135550  enquiry_notification_diagnostics
--   20261123055948  enquiry_workflow_and_recycle_bin
--   20261123060651  enquiry_metrics_orders_months
--
-- Those five are cumulative: each one extends the table the previous one created. Their
-- stored SQL was captured read-only from `supabase_migrations.schema_migrations.statements`
-- and is preserved verbatim in
-- `docs/production-reconciliation-2026-12-12/evidence/production-only-entries-2026-12-12.json`.
--
-- The consequence was that a fresh reconstruction could not build the enquiry layer at all.
-- Three separate files instead stubbed `enquiries` by hand — `supabase/enquiries.sql`,
-- `scripts/db/migration-sequence-check.mjs` and `scripts/backup/lib/shaped-db.mjs` — which is
-- three definitions of one table drifting independently. This file replaces all three as the
-- single definition.
--
-- WHAT THIS IS, AND WHAT IT IS NOT.
--
-- This is a BASELINE, not a re-run of those five migrations. It states the net schema they
-- produced, rather than replaying their intermediate steps, because:
--
--   * replaying them would re-run `create table` on a database that already has the table,
--     and their intermediate states are meaningless now;
--   * the intermediate form of `enquiry_metrics()` (UTC, then Lagos, then months) is not
--     something anyone wants to reproduce — only its final definition matters;
--   * it must be safe to `create ... if not exists` against production, so it can be
--     recorded as applied without touching existing data.
--
-- Consequence to be explicit about: applying this to production is effectively a no-op. It
-- does NOT reconcile the ledger. That is deliberate — see
-- `deliverables/production-reconciliation-2026-12-12/08-migration-reconciliation.md`.
--
-- VERIFIED LIVE 2026-12-12 against project enhvqlqsuulfjyvmqxxv: 8 columns, 3 constraints,
-- 4 indexes, RLS enabled with zero policies, table owner `postgres`, ACL
-- {postgres=arwdDxtm/postgres, service_role=arwdDxtm/postgres}. `enquiry_metrics()` is
-- SECURITY INVOKER, `search_path = ''`, ACL {postgres=X, service_role=X}.

begin;

create table if not exists public.enquiries (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  payload jsonb not null,
  notification text not null default 'pending'
    constraint enquiries_notification_check
    check (notification in ('pending', 'accepted', 'failed', 'not_configured', 'ambiguous')),
  notification_detail jsonb not null default '{}'::jsonb,
  notification_message_id text,
  workflow_status text not null default 'pending'
    constraint enquiries_workflow_status_check
    check (workflow_status in ('pending', 'completed', 'cancelled')),
  deleted_at timestamptz
);

-- The notification CHECK was widened by migration 20261122135550 to include 'ambiguous'.
-- `create table if not exists` above will not re-apply it on an existing table, so it is
-- restated here for a fresh build and left alone on production.
do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.enquiries'::regclass
       and conname = 'enquiries_notification_check'
  ) then
    alter table public.enquiries
      add constraint enquiries_notification_check
      check (notification in ('pending', 'accepted', 'failed', 'not_configured', 'ambiguous'));
  end if;
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.enquiries'::regclass
       and conname = 'enquiries_workflow_status_check'
  ) then
    alter table public.enquiries
      add constraint enquiries_workflow_status_check
      check (workflow_status in ('pending', 'completed', 'cancelled'));
  end if;
end $$;

create index if not exists enquiries_created_at_idx on public.enquiries (created_at desc);
create index if not exists enquiries_deleted_at_idx on public.enquiries (deleted_at);
create index if not exists enquiries_workflow_status_idx on public.enquiries (workflow_status);

alter table public.enquiries enable row level security;
-- Zero policies is the production state and is intentional: the table is reached only by
-- server-side code using the service-role key. RLS enabled with no policy denies every
-- non-owner, which is the desired posture.

-- Privileges. `revoke all ... from public, anon, authenticated` removes the roles Supabase's
-- default privileges would otherwise hand this table; `service_role` keeps full access
-- because the enquiry store runs server-side.
revoke all on public.enquiries from public, anon, authenticated;
grant select, insert, update, delete on public.enquiries
  to service_role;

-- `enquiry_metrics()` — the final definition, from ledger entry 20261123060651.
-- SECURITY INVOKER and an empty search_path: the body schema-qualifies `public.enquiries`
-- and calls only `jsonb_*`/`date_trunc`/`timezone`, which are in pg_catalog and reachable
-- with an empty search_path.
create or replace function public.enquiry_metrics()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with counts as (
    select payload->>'service' as service,
           coalesce(nullif(payload->>'budget', ''), 'Not provided') as budget,
           coalesce(workflow_status, 'pending') as workflow_status,
           (created_at at time zone 'Africa/Lagos')::date as day,
           date_trunc('month', created_at at time zone 'Africa/Lagos')::date as month
    from public.enquiries
    where deleted_at is null
  ), days as (
    select (timezone('Africa/Lagos', now()))::date - n as day
    from generate_series(29, 0, -1) as n
  ), months as (
    select (date_trunc('month', timezone('Africa/Lagos', now())) - (n * interval '1 month'))::date as month
    from generate_series(11, 0, -1) as n
  )
  select jsonb_build_object(
    'services', (select coalesce(jsonb_object_agg(service, n), '{}'::jsonb) from (select service, count(*) n from counts where service is not null group by service) s),
    'budgets', (select coalesce(jsonb_object_agg(budget, n), '{}'::jsonb) from (select budget, count(*) n from counts group by budget) b),
    'orders', (select coalesce(jsonb_object_agg(workflow_status, n), '{}'::jsonb) from (select workflow_status, count(*) n from counts group by workflow_status) o),
    'days', (select jsonb_agg(jsonb_build_object('day', days.day, 'count', coalesce(d.n, 0)) order by days.day) from days left join (select day, count(*) n from counts where day >= (timezone('Africa/Lagos', now()))::date - 29 group by day) d using (day)),
    'months', (
      select jsonb_agg(jsonb_build_object(
        'month', months.month,
        'count', coalesce(m.total, 0),
        'pending', coalesce(m.pending, 0),
        'completed', coalesce(m.completed, 0),
        'cancelled', coalesce(m.cancelled, 0)
      ) order by months.month)
      from months
      left join (
        select month,
               count(*)::int as total,
               count(*) filter (where workflow_status = 'pending')::int as pending,
               count(*) filter (where workflow_status = 'completed')::int as completed,
               count(*) filter (where workflow_status = 'cancelled')::int as cancelled
        from counts
        where month >= (date_trunc('month', timezone('Africa/Lagos', now())) - interval '11 months')::date
        group by month
      ) m using (month)
    )
  );
$$;

revoke all on function public.enquiry_metrics() from public, anon, authenticated;
grant execute on function public.enquiry_metrics() to service_role;

commit;
