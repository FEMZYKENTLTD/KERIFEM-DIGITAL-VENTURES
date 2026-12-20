-- D1: Design B (actor_kind) is a reviewed draft, not production authorization. The latest owner
-- instruction says D1-D8 remain unauthorized. Do not apply this migration to production.
-- This file has been exercised only in a disposable local Supabase-shaped PostgreSQL 17 cluster;
-- hosted-project checks and any production execution remain separate and unauthorized.
--
-- Creates growth_maintenance as NOLOGIN. D2 must provision LOGIN/password only through the
-- approved secret-management path; no credential is embedded in this migration.
--
-- Machine writes are always recorded as actor_kind='system', even if a maintenance connection
-- sets request.jwt.claim.sub. The database role context, not a caller-supplied JWT claim, is the
-- source of that distinction. Ordinary owner-session writes retain actor_kind='user'.
--
-- The auth.users FK remains enforced and is DEFERRABLE INITIALLY DEFERRED with ON DELETE NO ACTION.
-- Restore must still create placeholders for human actors before validating/restoring dependent
-- rows because auth.users is excluded from the backup. NO ACTION preserves attribution; SET NULL
-- would conflict with the actor-shape constraint.

begin;

-- This migration depends on the GrowthOS foundation and three existing audit trigger functions.
do $$
begin
  if to_regclass('public.growth_prospects') is null
     or to_regclass('public.growth_activity') is null
     or to_regclass('public.growth_evidence') is null
     or to_regclass('public.growth_tasks') is null
     or to_regprocedure('public.growth_log_prospect()') is null
     or to_regprocedure('public.growth_log_intelligence()') is null
     or to_regprocedure('public.growth_audit_task_assignment()') is null
     or to_regprocedure('auth.uid()') is null then
    raise exception 'C1 migration prerequisites are missing';
  end if;
end;
$$;

-- Create a non-inheriting, non-bypassing, non-privileged role without a credential. If D2 has
-- already provisioned LOGIN, reruns preserve it but still reject dangerous attributes/membership.
do $$
declare
  role_state record;
begin
  select rolsuper, rolinherit, rolcreaterole, rolcreatedb, rolbypassrls
    into role_state
    from pg_catalog.pg_roles
   where rolname = 'growth_maintenance';

  if not found then
    execute 'create role growth_maintenance nologin noinherit nosuperuser nocreatedb nocreaterole nobypassrls';
    select rolsuper, rolinherit, rolcreaterole, rolcreatedb, rolbypassrls
      into role_state
      from pg_catalog.pg_roles
     where rolname = 'growth_maintenance';
  end if;

  if role_state.rolsuper
     or role_state.rolinherit
     or role_state.rolcreaterole
     or role_state.rolcreatedb
     or role_state.rolbypassrls then
    raise exception 'growth_maintenance has unsafe role attributes';
  end if;

  -- PostgreSQL gives a CREATEROLE role admin authority over roles it creates. That can leave
  -- the migration runner as a member of growth_maintenance; it does not let maintenance inherit
  -- any other role. Reject all memberships *from* growth_maintenance and any other member besides
  -- the current migration runner, while allowing this unavoidable creator/admin edge.
  if exists (
    select 1 from pg_catalog.pg_auth_members
     where member = 'growth_maintenance'::regrole
        or (roleid = 'growth_maintenance'::regrole and member <> current_user::regrole)
  ) then
    raise exception 'growth_maintenance must not inherit roles or grant membership to other principals';
  end if;
end;
$$;

-- Keep the event ledger structurally attributable. Existing rows are human events; the default
-- backfills actor_kind='user' while actor_id is still NOT NULL, then the shape check is validated.
alter table public.growth_activity
  add column if not exists actor_kind text not null default 'user';
alter table public.growth_activity
  alter column actor_id drop not null;

alter table public.growth_activity
  drop constraint if exists growth_activity_actor_kind_check;
alter table public.growth_activity
  add constraint growth_activity_actor_kind_check
  check (actor_kind in ('user', 'system'));

alter table public.growth_activity
  drop constraint if exists growth_activity_actor_shape;
alter table public.growth_activity
  add constraint growth_activity_actor_shape
  check ((actor_kind = 'user') = (actor_id is not null));

-- Preserve the FK and human attribution, but allow the restore transaction to insert actor rows
-- before its auth.users placeholders. Its default NO ACTION behavior is intentional.
alter table public.growth_activity
  drop constraint if exists growth_activity_actor_id_fkey;
alter table public.growth_activity
  add constraint growth_activity_actor_id_fkey
  foreign key (actor_id) references auth.users(id)
  on delete no action deferrable initially deferred;

-- This SECURITY DEFINER helper can read auth.uid() under its owner privileges without granting
-- growth_maintenance direct access to the protected auth schema. The trusted database role context
-- wins over caller-supplied JWT claims for maintenance writes.
create or replace function public.growth_c1_actor_id() returns uuid
language plpgsql stable security definer set search_path = '' as $$
begin
  if session_user = 'growth_maintenance'
     or current_setting('role', true) = 'growth_maintenance' then
    return null;
  end if;
  return auth.uid();
end;
$$;
revoke all on function public.growth_c1_actor_id() from public, anon, authenticated, service_role;
grant execute on function public.growth_c1_actor_id() to authenticated, growth_maintenance;

create or replace function public.growth_log_prospect() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  actor_id uuid;
  actor_kind text;
begin
  actor_id := public.growth_c1_actor_id();
  actor_kind := case when actor_id is null then 'system' else 'user' end;

  if tg_op = 'INSERT' then
    insert into public.growth_activity(prospect_id, actor_id, actor_kind, event, detail)
      values (new.id, actor_id, actor_kind, 'created', 'Prospect added');
  else
    if old.stage is distinct from new.stage then
      insert into public.growth_activity(prospect_id, actor_id, actor_kind, event, detail)
        values (new.id, actor_id, actor_kind, 'stage_changed', old.stage || ' → ' || new.stage);
    else
      insert into public.growth_activity(prospect_id, actor_id, actor_kind, event, detail)
        values (new.id, actor_id, actor_kind, 'updated', 'Prospect details updated');
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.growth_log_intelligence() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  actor_id uuid;
  actor_kind text;
begin
  actor_id := public.growth_c1_actor_id();
  actor_kind := case when actor_id is null then 'system' else 'user' end;

  if tg_table_name = 'growth_evidence' then
    insert into public.growth_activity(prospect_id, actor_id, actor_kind, event, detail)
      values (new.prospect_id, actor_id, actor_kind, 'research_added', 'Research evidence added');
  elsif tg_op = 'INSERT' then
    insert into public.growth_activity(prospect_id, actor_id, actor_kind, event, detail)
      values (new.prospect_id, actor_id, actor_kind, 'task_created', 'Follow-up task created');
  else
    insert into public.growth_activity(prospect_id, actor_id, actor_kind, event, detail)
      values (new.prospect_id, actor_id, actor_kind, 'task_updated', 'Follow-up task updated');
  end if;
  return new;
end;
$$;
revoke all on function public.growth_log_prospect() from public, anon, authenticated, service_role;
revoke all on function public.growth_log_intelligence() from public, anon, authenticated, service_role;
revoke all on function public.growth_touch_prospect() from public, anon, authenticated, service_role;

-- The task-assignment trigger is a separate audit path added after the original C1 triggers.
-- Keep owner-only assignment semantics for human sessions, but permit the restricted maintenance
-- role and attribute its event as system rather than trusting a caller-supplied JWT claim.
create or replace function public.growth_audit_task_assignment() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  actor_id uuid;
  actor_kind text;
  maintenance_context boolean;
begin
  actor_id := public.growth_c1_actor_id();
  maintenance_context := session_user = 'growth_maintenance'
    or coalesce(current_setting('role', true) = 'growth_maintenance', false);

  if not maintenance_context and (actor_id is null or not public.growth_is_owner()) then
    raise exception 'audit requires an authenticated owner session' using errcode = '42501';
  end if;

  if old.assignee is distinct from new.assignee then
    actor_kind := case when actor_id is null then 'system' else 'user' end;
    insert into public.growth_activity(prospect_id, actor_id, actor_kind, event, detail)
      values (new.prospect_id, actor_id, actor_kind, 'task_assigned',
        'Task ' || new.id::text || ' assigned to ' || new.assignee);
  end if;
  return new;
end;
$$;
revoke all on function public.growth_audit_task_assignment()
  from public, anon, authenticated, service_role;

-- System maintenance rows have no human created_by. The UI's authenticated path keeps auth.uid().
alter table public.growth_evidence
  alter column created_by drop not null,
  alter column created_by set default public.growth_c1_actor_id();
alter table public.growth_tasks
  alter column created_by drop not null,
  alter column created_by set default public.growth_c1_actor_id();

-- A role-scoped RLS path; no general auth.uid() IS NULL exception is introduced. The role can
-- read only the id columns (column grants below), write the three audited base tables, and cannot
-- write the audit ledger.
drop policy if exists growth_prospects_maintenance_id_read on public.growth_prospects;
create policy growth_prospects_maintenance_id_read on public.growth_prospects
  for select to growth_maintenance
  using (current_user = 'growth_maintenance');
drop policy if exists growth_prospects_maintenance_insert on public.growth_prospects;
create policy growth_prospects_maintenance_insert on public.growth_prospects
  for insert to growth_maintenance
  with check (current_user = 'growth_maintenance');
drop policy if exists growth_prospects_maintenance_update on public.growth_prospects;
create policy growth_prospects_maintenance_update on public.growth_prospects
  for update to growth_maintenance
  using (current_user = 'growth_maintenance')
  with check (current_user = 'growth_maintenance');

drop policy if exists growth_evidence_maintenance_id_read on public.growth_evidence;
create policy growth_evidence_maintenance_id_read on public.growth_evidence
  for select to growth_maintenance
  using (current_user = 'growth_maintenance');
drop policy if exists growth_evidence_maintenance_insert on public.growth_evidence;
create policy growth_evidence_maintenance_insert on public.growth_evidence
  for insert to growth_maintenance
  with check (current_user = 'growth_maintenance' and created_by is null);
drop policy if exists growth_evidence_maintenance_update on public.growth_evidence;
create policy growth_evidence_maintenance_update on public.growth_evidence
  for update to growth_maintenance
  using (current_user = 'growth_maintenance')
  with check (current_user = 'growth_maintenance');

drop policy if exists growth_tasks_maintenance_id_read on public.growth_tasks;
create policy growth_tasks_maintenance_id_read on public.growth_tasks
  for select to growth_maintenance
  using (current_user = 'growth_maintenance');
drop policy if exists growth_tasks_maintenance_insert on public.growth_tasks;
create policy growth_tasks_maintenance_insert on public.growth_tasks
  for insert to growth_maintenance
  with check (current_user = 'growth_maintenance' and created_by is null);
drop policy if exists growth_tasks_maintenance_update on public.growth_tasks;
create policy growth_tasks_maintenance_update on public.growth_tasks
  for update to growth_maintenance
  using (current_user = 'growth_maintenance')
  with check (current_user = 'growth_maintenance');

-- Remove any prior direct/column grants from the restricted role before applying the minimal set.
revoke all on schema public from growth_maintenance;
grant usage on schema public to growth_maintenance;

revoke all on table
  public.growth_prospects,
  public.growth_activity,
  public.growth_evidence,
  public.growth_tasks
  from growth_maintenance;
revoke all on sequence public.growth_activity_id_seq from growth_maintenance;
revoke all on function public.growth_log_prospect() from growth_maintenance;
revoke all on function public.growth_log_intelligence() from growth_maintenance;
revoke all on function public.growth_audit_task_assignment() from growth_maintenance;
revoke all on function public.growth_touch_prospect() from growth_maintenance;

do $$
declare
  table_name text;
  column_names text;
begin
  foreach table_name in array array[
    'growth_prospects', 'growth_activity', 'growth_evidence', 'growth_tasks'
  ] loop
    select string_agg(pg_catalog.quote_ident(a.attname), ', ' order by a.attnum)
      into column_names
      from pg_catalog.pg_attribute a
     where a.attrelid = pg_catalog.to_regclass(format('public.%I', table_name))
       and a.attnum > 0
       and not a.attisdropped;

    if column_names is not null then
      execute format(
        'revoke all privileges (%s) on table public.%I from growth_maintenance',
        column_names,
        table_name
      );
    end if;
  end loop;
end;
$$;

grant insert on table
  public.growth_prospects,
  public.growth_evidence,
  public.growth_tasks
  to growth_maintenance;

-- The runtime role cannot rewrite primary keys. Evidence/task creator identity is immutable too:
-- new machine rows have created_by NULL; existing creator values cannot be rewritten by this role.
do $$
declare
  table_name text;
  column_names text;
begin
  foreach table_name in array array[
    'growth_prospects', 'growth_evidence', 'growth_tasks'
  ] loop
    select string_agg(pg_catalog.quote_ident(a.attname), ', ' order by a.attnum)
      into column_names
      from pg_catalog.pg_attribute a
     where a.attrelid = pg_catalog.to_regclass(format('public.%I', table_name))
       and a.attnum > 0
       and not a.attisdropped
       and a.attname <> 'id'
       and (table_name = 'growth_prospects' or a.attname <> 'created_by');

    if column_names is not null then
      execute format(
        'grant update (%s) on table public.%I to growth_maintenance',
        column_names,
        table_name
      );
    end if;
  end loop;
end;
$$;

grant select (id) on table
  public.growth_prospects,
  public.growth_evidence,
  public.growth_tasks
  to growth_maintenance;

-- Preserve the deliberate service_role boundary on all four audit-related tables, including any
-- column-level privileges that may have been granted separately.
revoke all on table
  public.growth_prospects,
  public.growth_activity,
  public.growth_evidence,
  public.growth_tasks
  from service_role;

do $$
declare
  table_name text;
  column_names text;
begin
  foreach table_name in array array[
    'growth_prospects', 'growth_activity', 'growth_evidence', 'growth_tasks'
  ] loop
    select string_agg(pg_catalog.quote_ident(a.attname), ', ' order by a.attnum)
      into column_names
      from pg_catalog.pg_attribute a
     where a.attrelid = pg_catalog.to_regclass(format('public.%I', table_name))
       and a.attnum > 0
       and not a.attisdropped;

    if column_names is not null then
      execute format(
        'revoke all privileges (%s) on table public.%I from service_role',
        column_names,
        table_name
      );
    end if;
  end loop;
end;
$$;

-- Fail the migration if any effective service_role table/column privilege remains.
do $$
declare
  table_name text;
  privilege_name text;
  qualified_name text;
begin
  foreach table_name in array array[
    'growth_prospects', 'growth_activity', 'growth_evidence', 'growth_tasks'
  ] loop
    qualified_name := format('public.%I', table_name);

    foreach privilege_name in array array[
      'SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'
    ] loop
      if pg_catalog.has_table_privilege('service_role', qualified_name, privilege_name) then
        raise exception 'service_role retains % on %', privilege_name, qualified_name;
      end if;
    end loop;

    foreach privilege_name in array array['SELECT', 'INSERT', 'UPDATE', 'REFERENCES'] loop
      if pg_catalog.has_any_column_privilege('service_role', qualified_name, privilege_name) then
        raise exception 'service_role retains column-level % on %', privilege_name, qualified_name;
      end if;
    end loop;

    if current_setting('server_version_num')::integer >= 170000
       and pg_catalog.has_table_privilege('service_role', qualified_name, 'MAINTAIN') then
      raise exception 'service_role retains MAINTAIN on %', qualified_name;
    end if;
  end loop;
end;
$$;

-- Assert the resulting role attributes and the absence of direct audit-ledger access.
do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_roles
     where rolname = 'growth_maintenance'
       and not rolsuper
       and not rolinherit
       and not rolcreaterole
       and not rolcreatedb
       and not rolbypassrls
  ) then
    raise exception 'growth_maintenance role attributes are not least-privilege';
  end if;

  if pg_catalog.has_table_privilege('growth_maintenance', 'public.growth_activity', 'SELECT')
     or pg_catalog.has_table_privilege('growth_maintenance', 'public.growth_activity', 'INSERT')
     or pg_catalog.has_table_privilege('growth_maintenance', 'public.growth_activity', 'UPDATE')
     or pg_catalog.has_table_privilege('growth_maintenance', 'public.growth_activity', 'DELETE')
     or pg_catalog.has_table_privilege('growth_maintenance', 'public.growth_activity', 'TRUNCATE')
     or pg_catalog.has_any_column_privilege('growth_maintenance', 'public.growth_activity', 'SELECT')
     or pg_catalog.has_any_column_privilege('growth_maintenance', 'public.growth_activity', 'INSERT')
     or pg_catalog.has_any_column_privilege('growth_maintenance', 'public.growth_activity', 'UPDATE') then
    raise exception 'growth_maintenance has direct access to the audit ledger';
  end if;

  if not pg_catalog.has_table_privilege('growth_maintenance', 'public.growth_prospects', 'INSERT')
     or not pg_catalog.has_any_column_privilege('growth_maintenance', 'public.growth_prospects', 'UPDATE')
     or not pg_catalog.has_table_privilege('growth_maintenance', 'public.growth_evidence', 'INSERT')
     or not pg_catalog.has_any_column_privilege('growth_maintenance', 'public.growth_evidence', 'UPDATE')
     or not pg_catalog.has_table_privilege('growth_maintenance', 'public.growth_tasks', 'INSERT')
     or not pg_catalog.has_any_column_privilege('growth_maintenance', 'public.growth_tasks', 'UPDATE') then
    raise exception 'growth_maintenance is missing its scoped DML grants';
  end if;

  if pg_catalog.has_column_privilege(
       'growth_maintenance', 'public.growth_prospects', 'id', 'UPDATE'
     )
     or pg_catalog.has_column_privilege(
       'growth_maintenance', 'public.growth_evidence', 'id', 'UPDATE'
     )
     or pg_catalog.has_column_privilege(
       'growth_maintenance', 'public.growth_tasks', 'id', 'UPDATE'
     )
     or pg_catalog.has_column_privilege(
       'growth_maintenance', 'public.growth_evidence', 'created_by', 'UPDATE'
     )
     or pg_catalog.has_column_privilege(
       'growth_maintenance', 'public.growth_tasks', 'created_by', 'UPDATE'
     ) then
    raise exception 'growth_maintenance may not rewrite C1 ids or evidence/task created_by';
  end if;

  if pg_catalog.has_schema_privilege('growth_maintenance', 'auth', 'USAGE')
     or pg_catalog.has_schema_privilege('growth_maintenance', 'public', 'CREATE') then
    raise exception 'growth_maintenance has direct auth-schema access or public CREATE';
  end if;

  if pg_catalog.has_sequence_privilege('growth_maintenance', 'public.growth_activity_id_seq', 'USAGE')
     or pg_catalog.has_sequence_privilege('growth_maintenance', 'public.growth_activity_id_seq', 'SELECT')
     or pg_catalog.has_sequence_privilege('growth_maintenance', 'public.growth_activity_id_seq', 'UPDATE') then
    raise exception 'growth_maintenance has direct audit sequence access';
  end if;

  if pg_catalog.has_function_privilege('growth_maintenance', 'public.growth_log_prospect()', 'EXECUTE')
     or pg_catalog.has_function_privilege('growth_maintenance', 'public.growth_log_intelligence()', 'EXECUTE')
     or pg_catalog.has_function_privilege('growth_maintenance', 'public.growth_audit_task_assignment()', 'EXECUTE')
     or pg_catalog.has_function_privilege('growth_maintenance', 'public.growth_touch_prospect()', 'EXECUTE')
     or not pg_catalog.has_function_privilege('growth_maintenance', 'public.growth_c1_actor_id()', 'EXECUTE') then
    raise exception 'growth_maintenance trigger/helper function grants are not least-privilege';
  end if;
end;
$$;

commit;
