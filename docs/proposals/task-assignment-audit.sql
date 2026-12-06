-- PROPOSAL ONLY; do not deploy. Depends on 20261201000002 and its event check.
-- Derive the audit row from an actual task change in the SAME transaction.
-- No direct INSERT privilege or callable arbitrary-event logging RPC is granted.
create or replace function public.growth_audit_task_assignment() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not public.growth_is_owner() or auth.uid() is null then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if tg_op = 'INSERT' or old.assignee is distinct from new.assignee then
    insert into public.growth_activity(prospect_id, actor_id, event, detail)
    values (new.prospect_id, auth.uid(), 'task_assigned',
      'Task ' || new.id::text || ' assigned to ' || new.assignee);
  end if;
  return new;
end;
$$;
revoke all on function public.growth_audit_task_assignment() from public, anon, authenticated;
drop trigger if exists growth_task_assignment_audit on public.growth_tasks;
create trigger growth_task_assignment_audit after insert or update of assignee on public.growth_tasks
for each row execute function public.growth_audit_task_assignment();
