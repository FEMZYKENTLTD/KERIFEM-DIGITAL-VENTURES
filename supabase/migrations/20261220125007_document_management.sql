-- Provenance note: this repository file is SQL source, not execution-status metadata.
-- Authorization, ledger presence, catalog evidence, and chronology are documented separately in
-- docs/production-migration-execution-2026-12-06.md.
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
