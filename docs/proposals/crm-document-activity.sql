-- DISPOSABLE TEST PROPOSAL ONLY: not an executable production package.
-- Requires 20261201000002/03/04. Preserves existing allowed events.
-- NO client INSERT grant. Trigger rows and business mutation share a transaction.
alter table public.growth_activity drop constraint if exists growth_activity_event_check;
alter table public.growth_activity add constraint growth_activity_event_check check (event in (
 'created','updated','stage_changed','research_added','task_created','task_updated','agent_completed','agent_failed',
 'task_assigned','document_uploaded','document_deleted','crm_contact_added','crm_communication','crm_note_added',
 'crm_opportunity_created','crm_opportunity_stage','crm_proposal_created','crm_proposal_status','crm_project_created'
));

create or replace function public.growth_audit_crm_document() returns trigger
language plpgsql security definer set search_path = '' as $$
declare subject uuid; event_name text; row_id uuid;
begin
  if not public.growth_is_owner() or auth.uid() is null then
    raise exception 'not authorized' using errcode='42501';
  end if;
  row_id := new.id;
  case tg_table_name
    when 'growth_contacts' then subject := new.prospect_id; event_name := 'crm_contact_added';
    when 'growth_communications' then subject := new.prospect_id; event_name := 'crm_communication';
    when 'growth_notes' then subject := new.prospect_id; event_name := 'crm_note_added';
    when 'growth_opportunities' then
      subject := new.prospect_id;
      if tg_op='INSERT' then event_name := 'crm_opportunity_created';
      elsif old.stage is distinct from new.stage then event_name := 'crm_opportunity_stage'; end if;
    when 'growth_proposals' then
      subject := new.prospect_id;
      if tg_op='INSERT' then event_name := 'crm_proposal_created';
      elsif old.status is distinct from new.status then event_name := 'crm_proposal_status'; end if;
    when 'growth_projects' then subject := new.prospect_id; event_name := 'crm_project_created';
    when 'growth_documents' then
      if new.entity_type = 'prospect' then
        subject := new.entity_id;
        if tg_op='INSERT' then event_name := 'document_uploaded';
        elsif old.deleted_at is null and new.deleted_at is not null then event_name := 'document_deleted'; end if;
      end if;
    else raise exception 'unsupported audit source';
  end case;
  if event_name is not null and subject is not null then
    insert into public.growth_activity(prospect_id,actor_id,event,detail)
    values (subject,auth.uid(),event_name,tg_table_name || ':' || row_id::text);
  end if;
  return new;
end; $$;
revoke all on function public.growth_audit_crm_document() from public, anon, authenticated;

drop trigger if exists growth_contacts_activity on public.growth_contacts;
create trigger growth_contacts_activity after insert on public.growth_contacts for each row execute function public.growth_audit_crm_document();
drop trigger if exists growth_communications_activity on public.growth_communications;
create trigger growth_communications_activity after insert on public.growth_communications for each row execute function public.growth_audit_crm_document();
drop trigger if exists growth_notes_activity on public.growth_notes;
create trigger growth_notes_activity after insert on public.growth_notes for each row execute function public.growth_audit_crm_document();
drop trigger if exists growth_opportunities_activity on public.growth_opportunities;
create trigger growth_opportunities_activity after insert or update of stage on public.growth_opportunities for each row execute function public.growth_audit_crm_document();
drop trigger if exists growth_proposals_activity on public.growth_proposals;
create trigger growth_proposals_activity after insert or update of status on public.growth_proposals for each row execute function public.growth_audit_crm_document();
drop trigger if exists growth_projects_activity on public.growth_projects;
create trigger growth_projects_activity after insert on public.growth_projects for each row execute function public.growth_audit_crm_document();
drop trigger if exists growth_documents_activity on public.growth_documents;
create trigger growth_documents_activity after insert or update of deleted_at on public.growth_documents for each row execute function public.growth_audit_crm_document();
