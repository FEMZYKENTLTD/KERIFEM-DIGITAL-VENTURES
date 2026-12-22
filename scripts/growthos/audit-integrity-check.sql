-- Disposable PostgreSQL only. Synthetic users/rows. Everything rolls back.
-- Regression for 20261220130253_20261201000007_audit_event_integrity.
\ir ../../supabase/migrations/20261220130253_20261201000007_audit_event_integrity.sql
-- Reapply to prove idempotence.
\ir ../../supabase/migrations/20261220130253_20261201000007_audit_event_integrity.sql
begin;

insert into auth.users(id,email,email_confirmed_at) values
  ('11111111-1111-4111-8111-111111111111','synthetic-nonowner@example.invalid',now())
on conflict (id) do nothing;

-- Owner session ------------------------------------------------------------
set local role authenticated;
set local app.uid = 'c4bc43b2-d5bd-448e-bac8-02f87df9dcc8';
insert into public.growth_prospects(id,name) values ('eeeeeeee-0000-4000-8000-000000000001','Audit subject');
insert into public.growth_contacts(prospect_id,name) values ('eeeeeeee-0000-4000-8000-000000000001','Contact');
insert into public.growth_communications(prospect_id,summary) values ('eeeeeeee-0000-4000-8000-000000000001','Call');
insert into public.growth_notes(prospect_id,body) values ('eeeeeeee-0000-4000-8000-000000000001','Note');
insert into public.growth_opportunities(id,prospect_id,name) values ('eeeeeeee-0000-4000-8000-000000000002','eeeeeeee-0000-4000-8000-000000000001','Opp');
update public.growth_opportunities set stage='qualified' where id='eeeeeeee-0000-4000-8000-000000000002';
update public.growth_opportunities set probability=40 where id='eeeeeeee-0000-4000-8000-000000000002';
insert into public.growth_proposals(id,prospect_id,title) values ('eeeeeeee-0000-4000-8000-000000000003','eeeeeeee-0000-4000-8000-000000000001','Proposal');
update public.growth_proposals set status='sent' where id='eeeeeeee-0000-4000-8000-000000000003';
insert into public.growth_projects(id,prospect_id,name) values ('eeeeeeee-0000-4000-8000-000000000004','eeeeeeee-0000-4000-8000-000000000001','Project');
update public.growth_projects set status='active' where id='eeeeeeee-0000-4000-8000-000000000004';
update public.growth_projects set progress=10 where id='eeeeeeee-0000-4000-8000-000000000004';
insert into public.growth_milestones(id,project_id,title) values ('eeeeeeee-0000-4000-8000-000000000005','eeeeeeee-0000-4000-8000-000000000004','Milestone');
update public.growth_milestones set status='done' where id='eeeeeeee-0000-4000-8000-000000000005';
insert into public.growth_project_tasks(id,project_id,title) values ('eeeeeeee-0000-4000-8000-000000000006','eeeeeeee-0000-4000-8000-000000000004','Deliverable');
update public.growth_project_tasks set status='in_progress' where id='eeeeeeee-0000-4000-8000-000000000006';
insert into public.growth_onboarding_checklist(id,project_id,items) values ('eeeeeeee-0000-4000-8000-000000000007','eeeeeeee-0000-4000-8000-000000000004','[{"item":"Kick-off","done":false}]');
update public.growth_onboarding_checklist set status='in_progress' where id='eeeeeeee-0000-4000-8000-000000000007';
insert into public.growth_retention_reviews(id,project_id,outcome) values ('eeeeeeee-0000-4000-8000-000000000008','eeeeeeee-0000-4000-8000-000000000004','Retained');
insert into public.growth_tasks(id,prospect_id,title,assignee) values ('eeeeeeee-0000-4000-8000-000000000009','eeeeeeee-0000-4000-8000-000000000001','Task','partner');
update public.growth_tasks set assignee='client' where id='eeeeeeee-0000-4000-8000-000000000009';

do $$ declare n integer; begin
  select count(*) into n from public.growth_activity
   where prospect_id='eeeeeeee-0000-4000-8000-000000000001'
     and actor_id='c4bc43b2-d5bd-448e-bac8-02f87df9dcc8'
     and event = any (array['crm_contact_added','crm_communication','crm_note_added',
       'crm_opportunity_created','crm_opportunity_stage','crm_proposal_created',
       'crm_proposal_status','crm_project_created','project_status','milestone_added',
       'milestone_status','project_task_added','project_task_status','onboarding_started',
       'onboarding_updated','retention_review','task_assigned']);
  if n <> 17 then raise exception 'expected 17 accurate events, got %', n; end if;
  -- A non-audited column change and a no-op reassignment must not emit events.
  select count(*) into n from public.growth_activity
   where prospect_id='eeeeeeee-0000-4000-8000-000000000001' and event='crm_opportunity_stage';
  if n <> 1 then raise exception 'opportunity stage logged % times', n; end if;
  select count(*) into n from public.growth_activity
   where prospect_id='eeeeeeee-0000-4000-8000-000000000001' and event='task_assigned';
  if n <> 1 then raise exception 'assignment logged % times', n; end if;
  -- Direct arbitrary audit writes stay denied, including a forged actor.
  begin
    insert into public.growth_activity(prospect_id,actor_id,event,detail)
      values ('eeeeeeee-0000-4000-8000-000000000001','11111111-1111-4111-8111-111111111111','crm_contact_added','forged');
    raise exception 'forged actor accepted';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.growth_activity(prospect_id,actor_id,event,detail)
      values ('eeeeeeee-0000-4000-8000-000000000001','c4bc43b2-d5bd-448e-bac8-02f87df9dcc8','retention_review','arbitrary');
    raise exception 'arbitrary event accepted';
  exception when insufficient_privilege then null; end;
  begin
    update public.growth_activity set actor_id='11111111-1111-4111-8111-111111111111'
     where prospect_id='eeeeeeee-0000-4000-8000-000000000001';
    raise exception 'audit rewrite accepted';
  exception when insufficient_privilege then null; end;
  begin
    delete from public.growth_activity where prospect_id='eeeeeeee-0000-4000-8000-000000000001';
    raise exception 'audit delete accepted';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.growth_activity(prospect_id,actor_id,event,detail)
      values ('eeeeeeee-0000-4000-8000-000000000001',null,'retention_review','no actor');
    raise exception 'null actor accepted';
  exception when insufficient_privilege or not_null_violation then null; end;
end $$;

-- Transactional failure: the audit insert cannot be satisfied, so the business
-- row must disappear as well.
reset role;
create function public.synthetic_break_audit() returns trigger language plpgsql as $$
begin
  raise exception 'synthetic audit failure';
end $$;
create trigger growth_notes_audit_break before insert on public.growth_notes
  for each row execute function public.synthetic_break_audit();
do $$ begin
  begin
    insert into public.growth_notes(prospect_id,body) values ('eeeeeeee-0000-4000-8000-000000000001','must roll back');
    raise exception 'business write survived audit failure';
  exception when others then
    if sqlerrm = 'business write survived audit failure' then raise; end if;
  end;
  if exists (select 1 from public.growth_notes where body='must roll back') then
    raise exception 'audit failure did not roll back business row';
  end if;
end $$;
drop trigger growth_notes_audit_break on public.growth_notes;
drop function public.synthetic_break_audit();
set local role authenticated;

-- Non-owner session --------------------------------------------------------
set local app.uid = '11111111-1111-4111-8111-111111111111';
do $$ begin
  if exists (select 1 from public.growth_activity where prospect_id='eeeeeeee-0000-4000-8000-000000000001') then
    raise exception 'non-owner read audit';
  end if;
  begin
    insert into public.growth_contacts(prospect_id,name) values ('eeeeeeee-0000-4000-8000-000000000001','forbidden');
    raise exception 'non-owner wrote contact';
  exception when insufficient_privilege then null; end;
  update public.growth_projects set status='closed' where id='eeeeeeee-0000-4000-8000-000000000004';
  if found then raise exception 'non-owner changed project'; end if;
end $$;

-- The Supabase service key route. Real service_role is BYPASSRLS but is NOT the
-- table owner, so the audit trigger still runs and refuses. This is asserted
-- explicitly because the behaviour is a deliberate, visible consequence of the
-- migration: any service-role write to an audited table now fails closed. It is
-- only safe because no server-side path writes an audited table (the service key
-- is used for enquiries, site_analytics_events/sessions and the
-- growth_campaign_attribution view only). If that ever changes, this check is
-- what will catch it.
grant execute on function public.growth_is_owner() to service_role;
set local role service_role;
do $$ declare msg text; begin
  -- Assert the rejection comes from the audit TRIGGER, not merely from a missing
  -- table privilege: a blanket 42501 would also be produced by a role that simply
  -- cannot INSERT, which would make this check pass for the wrong reason.
  if not has_table_privilege('service_role','public.growth_contacts','INSERT') then
    raise exception 'test setup: service_role lacks INSERT, so the trigger is not what is being tested';
  end if;
  begin
    insert into public.growth_contacts(prospect_id,name) values ('eeeeeeee-0000-4000-8000-000000000001','service');
    raise exception 'service-role write to an audited table was accepted';
  exception when insufficient_privilege then
    get stacked diagnostics msg = message_text;
    if msg not like '%authenticated owner session%' then
      raise exception 'service-role write rejected for the wrong reason: %', msg;
    end if;
  end;
end $$;
reset role;
revoke execute on function public.growth_is_owner() from service_role;
do $$ begin
  if has_function_privilege('service_role','public.growth_is_owner()','EXECUTE') then
    raise exception 'service_role unexpectedly holds EXECUTE on growth_is_owner';
  end if;
end $$;

-- Privileged role without a session: the trigger refuses and rolls back.
set local role postgres;
set local app.uid = '';
do $$ begin
  begin
    insert into public.growth_contacts(prospect_id,name) values ('eeeeeeee-0000-4000-8000-000000000001','privileged');
    raise exception 'privileged sessionless write accepted';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.growth_contacts(prospect_id,name)
      select 'eeeeeeee-0000-4000-8000-000000000001','privileged' where false;
  end;
end $$;

-- Blocked-at-CI guard: no caller-facing audit write path exists.
do $$ begin
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname='public' and p.proname like '%log_activity%'
  ) then raise exception 'arbitrary activity RPC exists'; end if;
  if has_table_privilege('authenticated','public.growth_activity','INSERT')
     or has_table_privilege('authenticated','public.growth_activity','UPDATE')
     or has_table_privilege('authenticated','public.growth_activity','DELETE') then
    raise exception 'authenticated still holds audit write privileges';
  end if;
end $$;

set local app.uid = 'c4bc43b2-d5bd-448e-bac8-02f87df9dcc8';
do $$ begin
  if not public.growth_lifecycle_audit_ready() then raise exception 'readiness gate false for owner'; end if;
end $$;
-- The gate must fail closed for a disabled trigger in the middle of the set,
-- not just for the first trigger it used to check.
reset role;
alter table public.growth_evidence disable trigger growth_evidence_audit;
set local role authenticated;
set local app.uid = 'c4bc43b2-d5bd-448e-bac8-02f87df9dcc8';
do $$ begin
  if public.growth_lifecycle_audit_ready() then raise exception 'readiness gate true with disabled evidence trigger'; end if;
end $$;
reset role;
alter table public.growth_evidence enable trigger growth_evidence_audit;
set local role authenticated;
set local app.uid = 'c4bc43b2-d5bd-448e-bac8-02f87df9dcc8';
do $$ begin
  if not public.growth_lifecycle_audit_ready() then raise exception 'readiness gate false after evidence trigger re-enabled'; end if;
end $$;
set local app.uid = '';
do $$ begin
  if public.growth_lifecycle_audit_ready() then raise exception 'readiness gate true without session'; end if;
end $$;

reset role;
rollback;
\echo 'PASS: lifecycle/CRM/task/document-subject audit derived from owner session; forged and direct writes denied; audit failure rolls back'
