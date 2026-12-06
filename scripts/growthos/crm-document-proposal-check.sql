-- Disposable database only. All DDL and fixture data are rolled back.
begin;
\ir ../../docs/proposals/crm-document-activity.sql
\ir ../../docs/proposals/crm-document-activity.sql
insert into auth.users(id,email,email_confirmed_at) values ('11111111-1111-4111-8111-111111111111','synthetic-nonowner@example.invalid',now());
set local role authenticated;
set local app.uid = 'c4bc43b2-d5bd-448e-bac8-02f87df9dcc8';
insert into public.growth_prospects(id,name) values ('cccccccc-0000-4000-8000-000000000001','Synthetic');
insert into public.growth_contacts(prospect_id,name) values ('cccccccc-0000-4000-8000-000000000001','Synthetic contact');
insert into public.growth_communications(prospect_id,summary) values ('cccccccc-0000-4000-8000-000000000001','Synthetic communication');
insert into public.growth_notes(prospect_id,body) values ('cccccccc-0000-4000-8000-000000000001','Synthetic note');
insert into public.growth_opportunities(id,prospect_id,name) values ('cccccccc-0000-4000-8000-000000000002','cccccccc-0000-4000-8000-000000000001','Synthetic opportunity');
update public.growth_opportunities set stage='qualified' where id='cccccccc-0000-4000-8000-000000000002';
update public.growth_opportunities set stage='qualified' where id='cccccccc-0000-4000-8000-000000000002';
insert into public.growth_proposals(id,prospect_id,title) values ('cccccccc-0000-4000-8000-000000000003','cccccccc-0000-4000-8000-000000000001','Synthetic proposal');
update public.growth_proposals set status='sent' where id='cccccccc-0000-4000-8000-000000000003';
insert into public.growth_projects(prospect_id,name) values ('cccccccc-0000-4000-8000-000000000001','Synthetic project');
insert into public.growth_documents(id,entity_type,entity_id,file_name,content_type,size_bytes,storage_path) values ('cccccccc-0000-4000-8000-000000000004','prospect','cccccccc-0000-4000-8000-000000000001','synthetic.txt','text/plain',1,'synthetic/test');
update public.growth_documents set deleted_at=now() where id='cccccccc-0000-4000-8000-000000000004';
do $$ declare n integer; begin
  select count(*) into n from public.growth_activity where prospect_id='cccccccc-0000-4000-8000-000000000001' and event in ('crm_contact_added','crm_communication','crm_note_added','crm_opportunity_created','crm_opportunity_stage','crm_proposal_created','crm_proposal_status','crm_project_created','document_uploaded','document_deleted') and actor_id='c4bc43b2-d5bd-448e-bac8-02f87df9dcc8' and created_at=now();
  if n <> 10 then raise exception 'incorrect event count %',n; end if;
  -- Reproduce existing separate document-event forgery; this proposal does NOT fix it.
  insert into public.growth_document_events(document_id,event,actor,detail) values ('cccccccc-0000-4000-8000-000000000004','downloaded','11111111-1111-4111-8111-111111111111','synthetic forged actor');
  if not exists(select 1 from public.growth_document_events where actor='11111111-1111-4111-8111-111111111111' and detail='synthetic forged actor') then raise exception 'expected document event gap not reproduced'; end if;
  begin
    insert into public.growth_documents(entity_type,entity_id,file_name,content_type,size_bytes,storage_path) values ('prospect','ffffffff-ffff-4fff-8fff-ffffffffffff','invalid.txt','text/plain',1,'synthetic/invalid');
    raise exception 'invalid prospect document succeeded';
  exception when foreign_key_violation then null; end;
  if exists(select 1 from public.growth_documents where storage_path='synthetic/invalid') then raise exception 'failed audit did not roll back document'; end if;
  begin
    insert into public.growth_activity(prospect_id,actor_id,event,detail) values ('cccccccc-0000-4000-8000-000000000001','11111111-1111-4111-8111-111111111111','crm_contact_added','forged');
    raise exception 'forged activity succeeded';
  exception when insufficient_privilege then null; end;
end $$;
set local app.uid = '11111111-1111-4111-8111-111111111111';
do $$ begin
  begin
    insert into public.growth_contacts(prospect_id,name) values ('cccccccc-0000-4000-8000-000000000001','forbidden');
    raise exception 'non-owner inserted contact';
  exception when insufficient_privilege then null; end;
  if exists(select 1 from public.growth_activity where prospect_id='cccccccc-0000-4000-8000-000000000001') then raise exception 'non-owner read activity'; end if;
end $$;
rollback;
\echo 'PASS: proposed CRM and prospect document triggers; separate document_events actor forgery reproduced; all rolled back'
