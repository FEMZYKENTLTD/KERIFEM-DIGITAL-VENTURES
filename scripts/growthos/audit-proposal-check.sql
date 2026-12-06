-- Test-only: DDL and all synthetic rows are rolled back. Run with ON_ERROR_STOP.
begin;
\ir ../../docs/proposals/task-assignment-audit.sql
-- Reapply to validate idempotence in this isolated schema.
\ir ../../docs/proposals/task-assignment-audit.sql
insert into auth.users(id,email,email_confirmed_at) values ('11111111-1111-4111-8111-111111111111','synthetic-nonowner@example.invalid',now());
set local role authenticated;
set local app.uid = 'c4bc43b2-d5bd-448e-bac8-02f87df9dcc8';
insert into public.growth_prospects(id,name) values ('bbbbbbbb-0000-4000-8000-000000000001','Synthetic audit');
insert into public.growth_tasks(id,prospect_id,title,assignee) values ('bbbbbbbb-0000-4000-8000-000000000002','bbbbbbbb-0000-4000-8000-000000000001','Synthetic task','partner');
update public.growth_tasks set assignee='client' where id='bbbbbbbb-0000-4000-8000-000000000002';
update public.growth_tasks set assignee='client' where id='bbbbbbbb-0000-4000-8000-000000000002';
do $$ declare n integer; begin
  select count(*) into n from public.growth_activity where prospect_id='bbbbbbbb-0000-4000-8000-000000000001' and event='task_assigned' and actor_id='c4bc43b2-d5bd-448e-bac8-02f87df9dcc8' and created_at=now();
  if n <> 2 then raise exception 'expected two accurate assignment records, got %',n; end if;
  if not exists (select 1 from public.growth_activity where prospect_id='bbbbbbbb-0000-4000-8000-000000000001' and detail like '%assigned to client') then raise exception 'missing new assignee'; end if;
  begin
    insert into public.growth_activity(prospect_id,actor_id,event,detail) values ('bbbbbbbb-0000-4000-8000-000000000001','c4bc43b2-d5bd-448e-bac8-02f87df9dcc8','task_assigned','forged');
    raise exception 'owner forged event';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.growth_activity(prospect_id,actor_id,event,detail) values ('bbbbbbbb-0000-4000-8000-000000000001','11111111-1111-4111-8111-111111111111','task_assigned','impersonation');
    raise exception 'impersonation succeeded';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.growth_activity(prospect_id,actor_id,event,detail) values ('bbbbbbbb-0000-4000-8000-000000000001','ffffffff-ffff-4fff-8fff-ffffffffffff','task_assigned','invalid actor');
    raise exception 'invalid actor inserted';
  exception when insufficient_privilege then null; end;
  begin
    update public.growth_activity set detail='forged' where prospect_id='bbbbbbbb-0000-4000-8000-000000000001';
    raise exception 'audit update succeeded';
  exception when insufficient_privilege then null; end;
  begin
    delete from public.growth_activity where prospect_id='bbbbbbbb-0000-4000-8000-000000000001';
    raise exception 'audit delete succeeded';
  exception when insufficient_privilege then null; end;
  begin
    update public.growth_tasks set assignee='not-valid' where id='bbbbbbbb-0000-4000-8000-000000000002';
    raise exception 'malformed assignment succeeded';
  exception when check_violation then null; end;
  if (select count(*) from public.growth_activity where prospect_id='bbbbbbbb-0000-4000-8000-000000000001' and event='task_assigned') <> 2 then raise exception 'failed update created audit'; end if;
end $$;
set local app.uid = '11111111-1111-4111-8111-111111111111';
do $$ begin
  if exists (select 1 from public.growth_activity where prospect_id='bbbbbbbb-0000-4000-8000-000000000001') then raise exception 'non-owner sees audit'; end if;
  begin
    insert into public.growth_activity(prospect_id,actor_id,event,detail) values ('bbbbbbbb-0000-4000-8000-000000000001','c4bc43b2-d5bd-448e-bac8-02f87df9dcc8','task_assigned','forged');
    raise exception 'non-owner forged event';
  exception when insufficient_privilege then null; end;
  update public.growth_tasks set assignee='owner' where id='bbbbbbbb-0000-4000-8000-000000000002';
  if found then raise exception 'non-owner modified task'; end if;
end $$;
rollback;
\echo 'PASS: proposed assignment trigger; actor and transaction checks; authenticated audit insert/update/delete denied; non-owner blocked'
