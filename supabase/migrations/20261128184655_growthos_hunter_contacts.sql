begin;
-- Owner-only, user-initiated Hunter Domain Search. No email is sent.
create table public.growth_hunter_contact_requests (
  id bigint generated always as identity primary key,
  actor_id uuid not null references auth.users(id),
  prospect_id uuid references public.growth_prospects(id) on delete set null,
  created_at timestamptz not null default now()
);
create index growth_hunter_contact_requests_actor_idx on public.growth_hunter_contact_requests(actor_id, created_at desc);
alter table public.growth_hunter_contact_requests enable row level security;
revoke all on public.growth_hunter_contact_requests from public, anon, authenticated, service_role;
revoke all on sequence public.growth_hunter_contact_requests_id_seq from public, anon, authenticated, service_role;
create policy growth_hunter_requests_owner on public.growth_hunter_contact_requests for select to authenticated using (public.growth_is_owner());
grant select on public.growth_hunter_contact_requests to authenticated;

create table public.growth_hunter_contacts (
  id uuid primary key default gen_random_uuid(),
  prospect_id uuid not null references public.growth_prospects(id) on delete cascade,
  email text not null check (length(email) between 3 and 254),
  name text not null default '' check (length(name) <= 200),
  position text not null default '' check (length(position) <= 200),
  kind text not null default '' check (length(kind) <= 30),
  provenance text not null default '' check (length(provenance) <= 50),
  confidence integer check (confidence between 0 and 100),
  verification_status text not null default '' check (length(verification_status) <= 50),
  verification_date text not null default '' check (length(verification_date) <= 30),
  source_url text not null default '' check (length(source_url) <= 500 and (source_url = '' or source_url ~* '^https?://')),
  created_at timestamptz not null default now(),
  unique(prospect_id, email)
);
create index growth_hunter_contacts_prospect_idx on public.growth_hunter_contacts(prospect_id, created_at desc);
alter table public.growth_hunter_contacts enable row level security;
revoke all on public.growth_hunter_contacts from public, anon, authenticated, service_role;
grant select, insert on public.growth_hunter_contacts to authenticated;
create policy growth_hunter_contacts_read on public.growth_hunter_contacts for select to authenticated using (public.growth_is_owner());
create policy growth_hunter_contacts_insert on public.growth_hunter_contacts for insert to authenticated with check (public.growth_is_owner() and exists (select 1 from public.growth_prospects p where p.id = prospect_id and p.stage <> 'suppressed'));

create function public.growth_begin_hunter_contacts(p_prospect uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not public.growth_is_owner() then raise exception 'not authorized'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('growth_hunter_contacts'), pg_catalog.hashtext(auth.uid()::text));
  if not exists(select 1 from public.growth_prospects where id=p_prospect and stage <> 'suppressed') then raise exception 'prospect unavailable'; end if;
  if exists(select 1 from public.growth_hunter_contact_requests where actor_id=auth.uid() and created_at > now() - interval '1 minute')
     or (select count(*) from public.growth_hunter_contact_requests where actor_id=auth.uid() and created_at > now() - interval '31 days') >= 10 then
    raise exception 'rate limited';
  end if;
  insert into public.growth_hunter_contact_requests(actor_id,prospect_id) values(auth.uid(),p_prospect);
  return true;
end; $$;
revoke all on function public.growth_begin_hunter_contacts(uuid) from public, anon, authenticated, service_role;
grant execute on function public.growth_begin_hunter_contacts(uuid) to authenticated;

commit;
