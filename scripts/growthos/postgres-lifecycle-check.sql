-- Disposable fixture only. Exercises actual SQL and RLS, not application/auth APIs.
-- Roll back all synthetic lifecycle rows at the end.
begin;
set local role authenticated;
set local app.uid = 'c4bc43b2-d5bd-448e-bac8-02f87df9dcc8';

do $$ begin
  if not public.growth_is_owner() then raise exception 'fixture owner was rejected'; end if;
  if not public.growth_begin_discovery() then raise exception 'discovery limiter refused owner'; end if;
end $$;
insert into public.growth_prospects(id, name, stage) values ('aaaaaaaa-0000-4000-8000-000000000001', 'Synthetic lifecycle', 'researching');
insert into public.growth_evidence(prospect_id,kind,claim,source_url) values ('aaaaaaaa-0000-4000-8000-000000000001','observed','Synthetic market evidence','https://example.com/');
insert into public.growth_contacts(id,prospect_id,name) values ('aaaaaaaa-0000-4000-8000-000000000002','aaaaaaaa-0000-4000-8000-000000000001','Synthetic contact');
insert into public.growth_opportunities(id,prospect_id,name,stage) values ('aaaaaaaa-0000-4000-8000-000000000003','aaaaaaaa-0000-4000-8000-000000000001','Synthetic opportunity','discovery');
update public.growth_opportunities set stage='proposal' where id='aaaaaaaa-0000-4000-8000-000000000003';
insert into public.growth_proposals(id,prospect_id,opportunity_id,title,status) values ('aaaaaaaa-0000-4000-8000-000000000004','aaaaaaaa-0000-4000-8000-000000000001','aaaaaaaa-0000-4000-8000-000000000003','Synthetic proposal','draft');
update public.growth_proposals set status='accepted' where id='aaaaaaaa-0000-4000-8000-000000000004';
insert into public.growth_projects(id,prospect_id,opportunity_id,proposal_id,name) values ('aaaaaaaa-0000-4000-8000-000000000005','aaaaaaaa-0000-4000-8000-000000000001','aaaaaaaa-0000-4000-8000-000000000003','aaaaaaaa-0000-4000-8000-000000000004','Synthetic project');
insert into public.growth_onboarding_checklist(project_id,status) values ('aaaaaaaa-0000-4000-8000-000000000005','complete');
insert into public.growth_project_tasks(project_id,title,assignee,status) values ('aaaaaaaa-0000-4000-8000-000000000005','Synthetic delivery','owner','in_progress');
insert into public.growth_retention_reviews(project_id,outcome) values ('aaaaaaaa-0000-4000-8000-000000000005','Synthetic retention');
insert into public.growth_tasks(id,prospect_id,title,assignee,priority) values ('aaaaaaaa-0000-4000-8000-000000000006','aaaaaaaa-0000-4000-8000-000000000001','Synthetic follow-up','partner','high');
update public.growth_tasks set status='in_progress' where id='aaaaaaaa-0000-4000-8000-000000000006';
update public.growth_tasks set status='done' where id='aaaaaaaa-0000-4000-8000-000000000006';
insert into public.growth_task_assignments(task_id,assignee) values ('aaaaaaaa-0000-4000-8000-000000000006','partner');

do $$ begin
  if (select count(*) from public.growth_activity where prospect_id='aaaaaaaa-0000-4000-8000-000000000001' and event in ('created','research_added','task_created','task_updated')) < 5 then
    raise exception 'trigger audit events missing';
  end if;
  if not exists (select 1 from public.growth_projects p join public.growth_proposals q on q.id=p.proposal_id join public.growth_opportunities o on o.id=q.opportunity_id join public.growth_prospects s on s.id=o.prospect_id join public.growth_retention_reviews r on r.project_id=p.id where s.id='aaaaaaaa-0000-4000-8000-000000000001') then
    raise exception 'lifecycle references missing';
  end if;
  begin
    insert into public.growth_activity(prospect_id,actor_id,event,detail) values ('aaaaaaaa-0000-4000-8000-000000000001','c4bc43b2-d5bd-448e-bac8-02f87df9dcc8','task_assigned','synthetic');
    raise exception 'unexpected direct owner audit insert succeeded';
  exception when insufficient_privilege then
    raise notice 'KNOWN GAP: owner cannot insert application activity directly';
  end;
  begin
    insert into public.growth_contacts(prospect_id,name) values ('ffffffff-ffff-4fff-8fff-ffffffffffff','missing prospect');
    raise exception 'missing foreign key accepted';
  exception when foreign_key_violation then null;
  end;
  begin
    update public.growth_tasks set status='invalid' where id='aaaaaaaa-0000-4000-8000-000000000006';
    raise exception 'invalid status accepted';
  exception when check_violation then null;
  end;
end $$;

set local app.uid = '11111111-1111-4111-8111-111111111111';
do $$ begin
  if public.growth_is_owner() then raise exception 'non-owner accepted as owner'; end if;
  if exists (select 1 from public.growth_projects where id='aaaaaaaa-0000-4000-8000-000000000005') then raise exception 'non-owner can read project'; end if;
  begin
    insert into public.growth_projects(name) values ('forbidden');
    raise exception 'non-owner insert succeeded';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.growth_begin_discovery();
    raise exception 'non-owner discovery succeeded';
  exception when raise_exception then
    if sqlerrm <> 'not authorized' then raise; end if;
  end;
end $$;
rollback;
\echo 'PASS: synthetic SQL lifecycle, owner/non-owner RLS, FKs, task transitions and trigger audit; direct owner audit gap confirmed'
