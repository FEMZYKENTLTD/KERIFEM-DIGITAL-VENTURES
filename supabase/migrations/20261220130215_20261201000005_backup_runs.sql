-- KERIFEM Backup & Recovery System — backup run ledger
-- Provenance note: this repository file is SQL source, not execution-status metadata.
-- Authorization, ledger presence, catalog evidence, and chronology are documented separately in
-- docs/production-migration-execution-2026-12-06.md.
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
