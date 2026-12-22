-- Provenance note: this repository file is SQL source, not execution-status metadata.
-- Authorization, ledger presence, catalog evidence, and chronology are documented separately in
-- docs/production-migration-execution-2026-12-06.md.
-- Requires migrations 20261201000002/03/04.
-- Audit event integrity for GrowthOS task, CRM, prospect-document and
-- lifecycle/project records.
--
-- Problem being corrected (reproduced in a disposable PostgreSQL):
--   * app/admin/growth-os/crm-actions.ts and task-actions.ts inserted
--     growth_activity rows directly from the browser session and ignored the
--     returned error object. The event names (crm_*) were not in the
--     growth_activity_event_check constraint, so those audit rows were
--     SILENTLY DROPPED while the business action reported success.
--   * A client-supplied actor/timestamp was therefore the only audit
--     provenance for CRM/task side effects.
--
-- Correction:
--   * Every audited change writes its growth_activity row from a
--     security-definer trigger in the SAME transaction as the business row,
--     with actor := auth.uid() and a caller-independent event name.
--   * The trigger refuses to run unless the caller is the authenticated owner.
--     A request without a session, a non-owner session, an anonymous session
--     or a direct client write can neither create the business row nor the
--     audit row. There is no audit RPC and no direct INSERT grant.
--   * If the audit insert fails, the business statement fails and rolls back,
--     so audit failure can never be reported as success.
--
-- Known limits (do not overstate):
--   * A superuser or the table owner can still write these tables directly by
--     disabling triggers (session_replication_role = replica, or ALTER TABLE ...
--     DISABLE TRIGGER). RLS and triggers are not protection against a
--     compromised privileged credential. This is why audit immutability is not
--     claimed: an operator with the database password can rewrite audit rows.
--   * The Supabase service key is NOT such a route, and this was measured, not
--     assumed: service_role is BYPASSRLS but is not the table owner, so
--     growth_audit_lifecycle() runs and raises
--     'audit requires an authenticated owner session' (42501). A service-role
--     INSERT into an audited table therefore fails outright — the row is not
--     created and no audit row is written. That is intentional (an
--     unattributable write must not be recorded as an owner action), and it is
--     safe here because no server-side path writes an audited table: the
--     service key is used only for enquiries, site_analytics_events,
--     site_analytics_sessions and the growth_campaign_attribution view. Adding a
--     service-role write to any audited lifecycle table later WILL fail closed;
--     that is a deliberate behaviour change, not a bug.
--   * Removing a prospect cascades to its growth_activity rows; retention of
--     audit history is handled by the backup/retention system, not by making
--     this table immutable to privileged roles.
--   * Triggers are post-data objects in a pg_dump archive (verified: TABLE DATA
--     sections precede TRIGGER sections), so a physical pg_restore loads rows
--     before triggers exist and restored audit rows are exactly what the backup
--     contained — no re-derivation, no rejection.
--     This does NOT hold for a data-only restore into a target that already has
--     these triggers: each loaded lifecycle row re-fires the audit trigger, which
--     fails closed without an owner session (42501) or duplicates audit rows if
--     one is set. Restore must be DDL-first/drop-and-recreate (which is what
--     scripts/backup/restore.mjs does), never --data-only into a live schema.
--   * growth_projects.prospect_id is nullable; project-scoped changes without
--     a prospect cannot be attributed to a growth_activity subject and are
--     recorded only when a prospect is linked.
--   * growth_documents is audited by TWO triggers by design, into two different
--     ledgers, in the same transaction: this migration writes the CRM activity
--     row (document_uploaded / document_deleted / document_restored, keyed to
--     the prospect) and 000006 writes the document lifecycle row in
--     growth_document_events (uploaded / deleted / restored). Measured: one
--     insert produces exactly one row in each. They are complementary views,
--     not a duplicate write — but any future "count the document events"
--     reporting must pick one ledger, and a reader must not treat the two as
--     independent confirmations of two separate actions.
--
-- Rollback:
--   drop function if exists public.growth_audit_lifecycle() cascade;
--   drop function if exists public.growth_audit_task_assignment() cascade;
--   alter table public.growth_activity drop constraint if exists growth_activity_event_check;
--   alter table public.growth_activity add constraint growth_activity_event_check
--     check (event in ('created','updated','stage_changed','research_added',
--       'task_created','task_updated','agent_completed','agent_failed'));
--   -- then revert the app to its previous direct inserts (which lost the
--   -- crm_* rows silently). Prefer rolling forward.
begin;

-- 1. Event vocabulary: a strict superset of every event previously allowed by
-- 000002/000003 plus the events this migration actually emits.
alter table public.growth_activity drop constraint if exists growth_activity_event_check;
alter table public.growth_activity add constraint growth_activity_event_check check (
  event in (
    'created','updated','stage_changed','research_added',
    'task_created','task_updated','task_assigned',
    'agent_completed','agent_failed',
    'document_uploaded','document_deleted','document_restored',
    'crm_contact_added','crm_communication','crm_note_added',
    'crm_opportunity_created','crm_opportunity_stage',
    'crm_proposal_created','crm_proposal_status','crm_project_created',
    'project_status','milestone_added','milestone_status',
    'project_task_added','project_task_status',
    'onboarding_started','onboarding_updated','retention_review'
  )
);

-- 2. No client role may write the audit ledger directly (defence in depth;
-- the foundation migration already granted only SELECT to authenticated).
revoke insert, update, delete, truncate on public.growth_activity
  from public, anon, authenticated, service_role;
revoke usage, update on sequence public.growth_activity_id_seq
  from public, anon, authenticated, service_role;

-- 3. One trigger function derives actor, subject and event from the row that
-- actually changed.
create or replace function public.growth_audit_lifecycle() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  actor_id uuid := auth.uid();
  subject_id uuid;
  event_name text;
  detail_text text;
begin
  if actor_id is null or not public.growth_is_owner() then
    raise exception 'audit requires an authenticated owner session' using errcode = '42501';
  end if;

  case tg_table_name
    when 'growth_contacts' then
      subject_id := new.prospect_id;
      event_name := 'crm_contact_added';
    when 'growth_communications' then
      subject_id := new.prospect_id;
      event_name := 'crm_communication';
    when 'growth_notes' then
      subject_id := new.prospect_id;
      event_name := 'crm_note_added';
    when 'growth_opportunities' then
      subject_id := new.prospect_id;
      if tg_op = 'INSERT' then
        event_name := 'crm_opportunity_created';
      elsif old.stage is distinct from new.stage then
        event_name := 'crm_opportunity_stage';
      end if;
    when 'growth_proposals' then
      subject_id := new.prospect_id;
      if tg_op = 'INSERT' then
        event_name := 'crm_proposal_created';
      elsif old.status is distinct from new.status then
        event_name := 'crm_proposal_status';
      end if;
    when 'growth_projects' then
      subject_id := new.prospect_id;
      if tg_op = 'INSERT' then
        event_name := 'crm_project_created';
      elsif old.status is distinct from new.status then
        event_name := 'project_status';
      end if;
    when 'growth_milestones' then
      select p.prospect_id into subject_id
        from public.growth_projects p where p.id = new.project_id;
      if tg_op = 'INSERT' then
        event_name := 'milestone_added';
      elsif old.status is distinct from new.status then
        event_name := 'milestone_status';
      end if;
    when 'growth_project_tasks' then
      select p.prospect_id into subject_id
        from public.growth_projects p where p.id = new.project_id;
      if tg_op = 'INSERT' then
        event_name := 'project_task_added';
      elsif old.status is distinct from new.status then
        event_name := 'project_task_status';
      end if;
    when 'growth_onboarding_checklist' then
      select p.prospect_id into subject_id
        from public.growth_projects p where p.id = new.project_id;
      if tg_op = 'INSERT' then
        event_name := 'onboarding_started';
      else
        event_name := 'onboarding_updated';
      end if;
    when 'growth_documents' then
      if new.entity_type = 'prospect' then
        subject_id := new.entity_id;
      else
        select p.prospect_id into subject_id
          from public.growth_projects p where p.id = new.entity_id;
      end if;
      if tg_op = 'INSERT' then
        event_name := 'document_uploaded';
      elsif old.deleted_at is null and new.deleted_at is not null then
        event_name := 'document_deleted';
      elsif old.deleted_at is not null and new.deleted_at is null then
        event_name := 'document_restored';
      end if;
    when 'growth_retention_reviews' then
      select p.prospect_id into subject_id
        from public.growth_projects p where p.id = new.project_id;
      event_name := 'retention_review';
    else
      raise exception 'unsupported audit source %', tg_table_name;
  end case;

  if event_name is not null and subject_id is not null then
    detail_text := tg_table_name || ':' || coalesce(new.id::text, '');
    insert into public.growth_activity(prospect_id, actor_id, event, detail)
    values (subject_id, actor_id, event_name, detail_text);
  end if;
  return new;
end; $$;
revoke all on function public.growth_audit_lifecycle()
  from public, anon, authenticated, service_role;

-- 4. Task reassignment is audited only when the assignee actually changes, so
-- a repeated save does not fabricate an assignment event. Task creation and
-- task updates stay audited by growth_tasks_audit (20261123010000).
create or replace function public.growth_audit_task_assignment() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.growth_is_owner() then
    raise exception 'audit requires an authenticated owner session' using errcode = '42501';
  end if;
  if old.assignee is distinct from new.assignee then
    insert into public.growth_activity(prospect_id, actor_id, event, detail)
    values (new.prospect_id, auth.uid(), 'task_assigned',
      'Task ' || new.id::text || ' assigned to ' || new.assignee);
  end if;
  return new;
end; $$;
revoke all on function public.growth_audit_task_assignment()
  from public, anon, authenticated, service_role;

-- 5. Attach the triggers (idempotent).
drop trigger if exists growth_contacts_audit on public.growth_contacts;
create trigger growth_contacts_audit after insert on public.growth_contacts
  for each row execute function public.growth_audit_lifecycle();

drop trigger if exists growth_communications_audit on public.growth_communications;
create trigger growth_communications_audit after insert on public.growth_communications
  for each row execute function public.growth_audit_lifecycle();

drop trigger if exists growth_notes_audit on public.growth_notes;
create trigger growth_notes_audit after insert on public.growth_notes
  for each row execute function public.growth_audit_lifecycle();

drop trigger if exists growth_opportunities_audit on public.growth_opportunities;
create trigger growth_opportunities_audit after insert or update of stage on public.growth_opportunities
  for each row execute function public.growth_audit_lifecycle();

drop trigger if exists growth_proposals_audit on public.growth_proposals;
create trigger growth_proposals_audit after insert or update of status on public.growth_proposals
  for each row execute function public.growth_audit_lifecycle();

drop trigger if exists growth_projects_audit on public.growth_projects;
create trigger growth_projects_audit after insert or update of status on public.growth_projects
  for each row execute function public.growth_audit_lifecycle();

drop trigger if exists growth_milestones_audit on public.growth_milestones;
create trigger growth_milestones_audit after insert or update of status on public.growth_milestones
  for each row execute function public.growth_audit_lifecycle();

drop trigger if exists growth_project_tasks_audit on public.growth_project_tasks;
create trigger growth_project_tasks_audit after insert or update of status on public.growth_project_tasks
  for each row execute function public.growth_audit_lifecycle();

drop trigger if exists growth_onboarding_checklist_audit on public.growth_onboarding_checklist;
create trigger growth_onboarding_checklist_audit after insert or update on public.growth_onboarding_checklist
  for each row execute function public.growth_audit_lifecycle();

drop trigger if exists growth_retention_reviews_audit on public.growth_retention_reviews;
create trigger growth_retention_reviews_audit after insert on public.growth_retention_reviews
  for each row execute function public.growth_audit_lifecycle();

drop trigger if exists growth_documents_activity_audit on public.growth_documents;
create trigger growth_documents_activity_audit after insert or update of deleted_at on public.growth_documents
  for each row execute function public.growth_audit_lifecycle();

drop trigger if exists growth_task_assignment_audit on public.growth_tasks;
create trigger growth_task_assignment_audit after update of assignee on public.growth_tasks
  for each row execute function public.growth_audit_task_assignment();

-- 6. Fail-closed feature gate for the application. Readiness is the conjunction
-- of the complete audit trigger set, enabled trigger state and a read-only audit
-- ledger for client roles. Checking one trigger was insufficient: an owner could
-- still write CRM rows while a sibling audit trigger was absent or disabled.
create or replace function public.growth_lifecycle_audit_ready() returns boolean
language sql stable security definer set search_path = '' as $$
  with expected(table_name, trigger_name, function_name) as (
    values
      ('growth_prospects', 'growth_prospect_audit', 'public.growth_log_prospect()'),
      ('growth_evidence', 'growth_evidence_audit', 'public.growth_log_intelligence()'),
      ('growth_tasks', 'growth_tasks_audit', 'public.growth_log_intelligence()'),
      ('growth_contacts', 'growth_contacts_audit', 'public.growth_audit_lifecycle()'),
      ('growth_communications', 'growth_communications_audit', 'public.growth_audit_lifecycle()'),
      ('growth_notes', 'growth_notes_audit', 'public.growth_audit_lifecycle()'),
      ('growth_opportunities', 'growth_opportunities_audit', 'public.growth_audit_lifecycle()'),
      ('growth_proposals', 'growth_proposals_audit', 'public.growth_audit_lifecycle()'),
      ('growth_projects', 'growth_projects_audit', 'public.growth_audit_lifecycle()'),
      ('growth_milestones', 'growth_milestones_audit', 'public.growth_audit_lifecycle()'),
      ('growth_project_tasks', 'growth_project_tasks_audit', 'public.growth_audit_lifecycle()'),
      ('growth_onboarding_checklist', 'growth_onboarding_checklist_audit', 'public.growth_audit_lifecycle()'),
      ('growth_retention_reviews', 'growth_retention_reviews_audit', 'public.growth_audit_lifecycle()'),
      ('growth_documents', 'growth_documents_activity_audit', 'public.growth_audit_lifecycle()'),
      ('growth_tasks', 'growth_task_assignment_audit', 'public.growth_audit_task_assignment()')
  )
  select coalesce(public.growth_is_owner(), false)
    and not exists (
      select 1 from expected e
       where not exists (
         select 1
           from pg_catalog.pg_trigger t
           join pg_catalog.pg_class c on c.oid = t.tgrelid
           join pg_catalog.pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'public' and c.relname = e.table_name
            and t.tgname = e.trigger_name and not t.tgisinternal
            and t.tgenabled in ('O', 'A')
            and t.tgfoid = pg_catalog.to_regprocedure(e.function_name)
       )
    )
    and not pg_catalog.has_table_privilege('authenticated', 'public.growth_activity', 'INSERT')
    and not pg_catalog.has_table_privilege('authenticated', 'public.growth_activity', 'UPDATE')
    and not pg_catalog.has_table_privilege('authenticated', 'public.growth_activity', 'DELETE')
    and not pg_catalog.has_table_privilege('authenticated', 'public.growth_activity', 'TRUNCATE')
    and not pg_catalog.has_sequence_privilege('authenticated', 'public.growth_activity_id_seq', 'USAGE')
    and not pg_catalog.has_sequence_privilege('authenticated', 'public.growth_activity_id_seq', 'UPDATE');
$$;
revoke all on function public.growth_lifecycle_audit_ready()
  from public, anon, authenticated, service_role;
grant execute on function public.growth_lifecycle_audit_ready() to authenticated;

commit;
