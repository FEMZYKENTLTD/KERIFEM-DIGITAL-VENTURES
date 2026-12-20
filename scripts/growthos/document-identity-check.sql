-- Only disposable PostgreSQL with mocked auth.uid; rolls back all data/DDL.
begin;
insert into auth.users(id,email,email_confirmed_at) values ('11111111-1111-4111-8111-111111111111','synthetic-nonowner@example.invalid',now()) on conflict do nothing;
set local role authenticated;
set local app.uid = 'c4bc43b2-d5bd-448e-bac8-02f87df9dcc8';
do $$ begin if not public.growth_document_audit_ready() then raise exception 'audit readiness false'; end if; end $$;
-- Both complementary document audit triggers are mandatory, and both must be
-- enabled. Regressions here must disable the app feature gate before writes run.
reset role;
alter table public.growth_documents disable trigger growth_document_audit_change;
set local role authenticated;
set local app.uid = 'c4bc43b2-d5bd-448e-bac8-02f87df9dcc8';
do $$ begin
 if public.growth_document_audit_ready() then raise exception 'readiness true with document-event trigger disabled'; end if;
end $$;
reset role;
alter table public.growth_documents enable trigger growth_document_audit_change;
alter table public.growth_documents disable trigger growth_documents_activity_audit;
set local role authenticated;
set local app.uid = 'c4bc43b2-d5bd-448e-bac8-02f87df9dcc8';
do $$ begin
 if public.growth_document_audit_ready() then raise exception 'readiness true with lifecycle trigger disabled'; end if;
end $$;
reset role;
alter table public.growth_documents enable trigger growth_documents_activity_audit;
set local role authenticated;
set local app.uid = 'c4bc43b2-d5bd-448e-bac8-02f87df9dcc8';
do $$ begin
 if not public.growth_document_audit_ready() then raise exception 'readiness false after triggers re-enabled'; end if;
end $$;
insert into public.growth_prospects(id,name) values ('aaaaaaaa-0000-4000-8000-000000000001','Synthetic prospect');
insert into public.growth_projects(id,prospect_id,name) values ('aaaaaaaa-0000-4000-8000-000000000005','aaaaaaaa-0000-4000-8000-000000000001','Synthetic project');
insert into public.growth_documents(id,entity_type,entity_id,file_name,content_type,size_bytes,storage_path) values
 ('dddddddd-0000-4000-8000-000000000001','prospect','aaaaaaaa-0000-4000-8000-000000000001','test.txt','text/plain',1,'synthetic/document-1'),
 ('dddddddd-0000-4000-8000-000000000002','project','aaaaaaaa-0000-4000-8000-000000000005','test.txt','text/plain',1,'synthetic/document-2');
select public.growth_authorize_document_access('dddddddd-0000-4000-8000-000000000001');
select public.growth_authorize_document_access('dddddddd-0000-4000-8000-000000000002');
update public.growth_documents set deleted_at=now(),deleted_by='c4bc43b2-d5bd-448e-bac8-02f87df9dcc8' where id='dddddddd-0000-4000-8000-000000000001';
do $$ declare n int; begin
 select count(*) into n from public.growth_document_events where document_id in ('dddddddd-0000-4000-8000-000000000001','dddddddd-0000-4000-8000-000000000002') and actor='c4bc43b2-d5bd-448e-bac8-02f87df9dcc8' and event in ('uploaded','download_authorized','deleted');
 if n <> 5 then raise exception 'unexpected event count %', n; end if;
 begin
   insert into public.growth_document_events(document_id,event,actor) values ('dddddddd-0000-4000-8000-000000000002','downloaded','11111111-1111-4111-8111-111111111111');
   raise exception 'owner forged actor';
 exception when insufficient_privilege then null; end;
 begin
   update public.growth_document_events set actor='11111111-1111-4111-8111-111111111111';
   raise exception 'owner modified audit';
 exception when insufficient_privilege then null; end;
 begin
   delete from public.growth_document_events;
   raise exception 'owner deleted audit';
 exception when insufficient_privilege then null; end;
 begin
   insert into public.growth_documents(entity_type,entity_id,file_name,content_type,size_bytes,storage_path,uploaded_by) values ('prospect','aaaaaaaa-0000-4000-8000-000000000001','x','text/plain',1,'synthetic/spoof','11111111-1111-4111-8111-111111111111');
   raise exception 'spoofed uploader accepted';
 exception when insufficient_privilege then null; end;
 begin
   update public.growth_documents set uploaded_by='11111111-1111-4111-8111-111111111111' where id='dddddddd-0000-4000-8000-000000000002';
   raise exception 'uploader rewrite accepted';
 exception when insufficient_privilege then null; end;
 begin
   update public.growth_documents set deleted_at=now(),deleted_by='11111111-1111-4111-8111-111111111111' where id='dddddddd-0000-4000-8000-000000000002';
   raise exception 'spoofed deletion accepted';
 exception when insufficient_privilege then null; end;
 begin
   perform public.growth_authorize_document_access('dddddddd-0000-4000-8000-000000000001');
   raise exception 'deleted document authorized';
 exception when no_data_found then null; end;
end $$;
set local app.uid = '11111111-1111-4111-8111-111111111111';
do $$ begin
 if public.growth_document_audit_ready() then raise exception 'non-owner readiness succeeded'; end if;
 begin perform public.growth_authorize_document_access('dddddddd-0000-4000-8000-000000000002'); raise exception 'non-owner access authorized'; exception when insufficient_privilege then null; end;
 begin insert into public.growth_document_events(document_id,event,actor) values ('dddddddd-0000-4000-8000-000000000002','downloaded','c4bc43b2-d5bd-448e-bac8-02f87df9dcc8'); raise exception 'non-owner forged actor'; exception when insufficient_privilege then null; end;
end $$;
set local app.uid = '';
do $$ begin
 if public.growth_document_audit_ready() then raise exception 'missing session readiness succeeded'; end if;
 begin perform public.growth_authorize_document_access('dddddddd-0000-4000-8000-000000000002'); raise exception 'missing session authorized'; exception when insufficient_privilege then null; end;
end $$;
set local app.uid = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
do $$ begin
 if public.growth_document_audit_ready() then raise exception 'invalid session readiness succeeded'; end if;
 begin perform public.growth_authorize_document_access('dddddddd-0000-4000-8000-000000000002'); raise exception 'invalid session authorized'; exception when insufficient_privilege then null; end;
end $$;
set local role anon;
do $$ begin
 begin perform public.growth_authorize_document_access('dddddddd-0000-4000-8000-000000000002'); raise exception 'anon rpc allowed'; exception when insufficient_privilege then null; end;
end $$;
set local role service_role;
do $$ begin
 begin perform public.growth_authorize_document_access('dddddddd-0000-4000-8000-000000000002'); raise exception 'service rpc allowed'; exception when insufficient_privilege then null; end;
end $$;
reset role;
-- Explicit privileged no-session mutation is also rejected by trigger.
set local app.uid = '';
do $$ begin
 begin insert into public.growth_documents(entity_type,entity_id,file_name,content_type,size_bytes,storage_path) values ('prospect','aaaaaaaa-0000-4000-8000-000000000001','x','text/plain',1,'synthetic/no-session'); raise exception 'privileged no-session write succeeded'; exception when insufficient_privilege then null; end;
end $$;
-- Fault injection: a constraint rejects new audit events and the document insert must roll back.
alter table public.growth_document_events add constraint fixture_inject_failure check (detail <> 'Document uploaded') not valid;
set local role authenticated;
set local app.uid = 'c4bc43b2-d5bd-448e-bac8-02f87df9dcc8';
do $$ begin
 begin insert into public.growth_documents(entity_type,entity_id,file_name,content_type,size_bytes,storage_path) values ('prospect','aaaaaaaa-0000-4000-8000-000000000001','x','text/plain',1,'synthetic/audit-failure'); raise exception 'audit fault accepted'; exception when check_violation then null; end;
 if exists(select 1 from public.growth_documents where storage_path='synthetic/audit-failure') then raise exception 'failed audit left document row'; end if;
end $$;
rollback;
\echo 'PASS: document actor identity, authorization, direct-write denial and transactional failure on disposable fixture'
