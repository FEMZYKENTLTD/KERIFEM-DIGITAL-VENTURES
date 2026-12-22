-- Provenance note: this repository file is SQL source, not execution-status metadata.
-- Authorization, ledger presence, catalog evidence, and chronology are documented separately in
-- docs/production-migration-execution-2026-12-06.md.
-- Requires migration 000003. Document events describe row changes and issued download
-- authorizations, not proof that a recipient downloaded the bytes.
begin;

-- Existing history is retained. No authenticated client can insert, update or
-- delete event rows directly, even with a forged actor or timestamp.
revoke insert, update, delete on public.growth_document_events from public, anon, authenticated, service_role;
drop policy if exists growth_document_events_owner on public.growth_document_events;
drop policy if exists growth_document_events_owner_read on public.growth_document_events;
create policy growth_document_events_owner_read on public.growth_document_events
  for select to authenticated using (public.growth_is_owner());

alter table public.growth_document_events drop constraint if exists growth_document_events_event_check;
alter table public.growth_document_events add constraint growth_document_events_event_check
  check (event in ('uploaded','downloaded','deleted','restored','download_authorized'));

create or replace function public.growth_document_audit_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare event_name text;
begin
  if auth.uid() is null or not public.growth_is_owner() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if tg_op = 'INSERT' then
    if new.deleted_at is not null or new.deleted_by is not null then
      raise exception 'new document must be active' using errcode = '42501';
    end if;
    if (new.entity_type = 'prospect' and not exists (select 1 from public.growth_prospects p where p.id = new.entity_id))
       or (new.entity_type = 'project' and not exists (select 1 from public.growth_projects p where p.id = new.entity_id)) then
      raise exception 'document parent not found' using errcode = '23503';
    end if;
    if new.uploaded_by is distinct from auth.uid() then
      raise exception 'invalid uploader' using errcode = '42501';
    end if;
    event_name := 'uploaded';
  else
    if new.uploaded_by is distinct from old.uploaded_by
      or new.entity_type is distinct from old.entity_type
      or new.entity_id is distinct from old.entity_id
      or new.storage_path is distinct from old.storage_path then
      raise exception 'document origin is immutable' using errcode = '42501';
    end if;
    if new.deleted_by is distinct from old.deleted_by
      and not (old.deleted_at is null and new.deleted_at is not null)
      and not (old.deleted_at is not null and new.deleted_at is null) then
      raise exception 'invalid deletion actor change' using errcode = '42501';
    end if;
  end if;
  if tg_op = 'UPDATE' and old.deleted_at is null and new.deleted_at is not null then
    if new.deleted_by is distinct from auth.uid() then
      raise exception 'invalid deletion actor' using errcode = '42501';
    end if;
    event_name := 'deleted';
  elsif tg_op = 'UPDATE' and old.deleted_at is not null and new.deleted_at is null then
    if new.deleted_by is not null then
      raise exception 'restored document retains deletion actor' using errcode = '42501';
    end if;
    event_name := 'restored';
  end if;
  if event_name is not null then
    insert into public.growth_document_events(document_id,event,actor,detail)
    values(new.id,event_name,auth.uid(),'Document ' || event_name);
  end if;
  return new;
end; $$;
revoke all on function public.growth_document_audit_change() from public, anon, authenticated, service_role;
drop trigger if exists growth_document_audit_change on public.growth_documents;
create trigger growth_document_audit_change after insert or update on public.growth_documents
for each row execute function public.growth_document_audit_change();

-- The RPC records an authorization request by the session, not proof of an
-- actual download. The server issues its signed URL only after this succeeds.
create or replace function public.growth_authorize_document_access(p_document uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.growth_is_owner() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if not exists (select 1 from public.growth_documents d where d.id = p_document and d.deleted_at is null) then
    raise exception 'document not found' using errcode = 'P0002';
  end if;
  insert into public.growth_document_events(document_id,event,actor,detail)
  values(p_document,'download_authorized',auth.uid(),'Short-lived document access authorized');
end; $$;
revoke all on function public.growth_authorize_document_access(uuid) from public, anon, authenticated, service_role;
grant execute on function public.growth_authorize_document_access(uuid) to authenticated;
-- Fail-closed feature gate for app/database rollout skew. Both document ledgers
-- are required: this table's event history and the lifecycle activity entry. A
-- single surviving trigger is not a fully audited document change.
create or replace function public.growth_document_audit_ready() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.growth_is_owner(), false)
    and exists (
      select 1 from pg_catalog.pg_trigger t
        join pg_catalog.pg_class c on c.oid = t.tgrelid
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relname = 'growth_documents'
         and t.tgname = 'growth_document_audit_change' and not t.tgisinternal
         and t.tgenabled in ('O', 'A')
         and t.tgfoid = pg_catalog.to_regprocedure('public.growth_document_audit_change()')
    )
    and exists (
      select 1 from pg_catalog.pg_trigger t
        join pg_catalog.pg_class c on c.oid = t.tgrelid
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relname = 'growth_documents'
         and t.tgname = 'growth_documents_activity_audit' and not t.tgisinternal
         and t.tgenabled in ('O', 'A')
         and t.tgfoid = pg_catalog.to_regprocedure('public.growth_audit_lifecycle()')
    )
    and not pg_catalog.has_table_privilege('authenticated', 'public.growth_document_events', 'INSERT')
    and not pg_catalog.has_table_privilege('authenticated', 'public.growth_document_events', 'UPDATE')
    and not pg_catalog.has_table_privilege('authenticated', 'public.growth_document_events', 'DELETE')
    and not pg_catalog.has_table_privilege('authenticated', 'public.growth_document_events', 'TRUNCATE');
$$;
revoke all on function public.growth_document_audit_ready() from public, anon, authenticated, service_role;
grant execute on function public.growth_document_audit_ready() to authenticated;
commit;
