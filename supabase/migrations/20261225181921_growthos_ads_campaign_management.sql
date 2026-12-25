begin;

-- Owner-only connections for Google Ads and Meta Marketing API.
-- Credentials are AES-256-GCM ciphertext produced by the server; plaintext
-- access/refresh tokens and the encryption key are never sent to Postgres.
-- The web app only creates PAUSED campaigns and can only pause existing ones.
create table if not exists public.growth_ads_connections (
  provider text primary key check (provider in ('google_ads', 'meta_ads')),
  account_id text not null,
  account_name text not null check (char_length(account_name) between 1 and 200),
  currency_code text not null default '' check (currency_code = '' or currency_code ~ '^[A-Z]{3}$'),
  encrypted_credential text not null check (
    char_length(encrypted_credential) between 30 and 16000
    and encrypted_credential ~ '^v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]+$'
  ),
  credential_expires_at timestamptz,
  connected_by uuid not null references auth.users(id),
  updated_at timestamptz not null default now(),
  constraint growth_ads_account_id_format check (
    (provider = 'google_ads' and account_id ~ '^[0-9]{10}$')
    or (provider = 'meta_ads' and account_id ~ '^[0-9]{5,20}$')
  )
);

create table if not exists public.growth_ads_events (
  id bigint generated always as identity primary key,
  provider text not null check (provider in ('google_ads', 'meta_ads')),
  account_id text not null,
  action text not null check (action in (
    'connected', 'disconnected',
    'campaign_create_requested', 'campaign_created_paused',
    'campaign_pause_requested', 'campaign_paused',
    'campaign_action_failed', 'campaign_action_unknown'
  )),
  campaign_id text check (campaign_id is null or campaign_id ~ '^[0-9]{1,40}$'),
  actor_id uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);
create index if not exists growth_ads_events_recent_idx on public.growth_ads_events (created_at desc, id desc);

alter table public.growth_ads_connections enable row level security;
alter table public.growth_ads_events enable row level security;
revoke all on public.growth_ads_connections, public.growth_ads_events from public, anon, authenticated, service_role;
revoke all on sequence public.growth_ads_events_id_seq from public, anon, authenticated, service_role;

create or replace function public.growth_ads_connect(
  p_provider text,
  p_account_id text,
  p_account_name text,
  p_currency_code text,
  p_encrypted_credential text,
  p_expires_at timestamptz default null
) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not public.growth_is_owner() or auth.uid() is null then
    raise exception 'not authorized';
  end if;
  if p_provider not in ('google_ads', 'meta_ads') then
    raise exception 'invalid provider';
  end if;
  if p_account_id is null or not (
    (p_provider = 'google_ads' and p_account_id ~ '^[0-9]{10}$')
    or (p_provider = 'meta_ads' and p_account_id ~ '^[0-9]{5,20}$')
  ) then
    raise exception 'invalid account';
  end if;
  if p_account_name is null or char_length(trim(p_account_name)) not between 1 and 200 then
    raise exception 'invalid account name';
  end if;
  if p_currency_code is null or (p_currency_code <> '' and p_currency_code !~ '^[A-Z]{3}$') then
    raise exception 'invalid currency';
  end if;
  if p_encrypted_credential is null or char_length(p_encrypted_credential) not between 30 and 16000
    or p_encrypted_credential !~ '^v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]+$' then
    raise exception 'invalid encrypted credential';
  end if;
  if p_provider = 'google_ads' and p_expires_at is not null then
    raise exception 'Google Ads refresh credentials do not carry an access-token expiry';
  end if;
  if p_provider = 'meta_ads' and (p_expires_at is null or p_expires_at <= now()) then
    raise exception 'Meta Ads credential must have a future expiry';
  end if;

  insert into public.growth_ads_connections(
    provider, account_id, account_name, currency_code, encrypted_credential,
    credential_expires_at, connected_by, updated_at
  ) values (
    p_provider, p_account_id, trim(p_account_name), p_currency_code,
    p_encrypted_credential, p_expires_at, auth.uid(), now()
  ) on conflict (provider) do update set
    account_id = excluded.account_id,
    account_name = excluded.account_name,
    currency_code = excluded.currency_code,
    encrypted_credential = excluded.encrypted_credential,
    credential_expires_at = excluded.credential_expires_at,
    connected_by = excluded.connected_by,
    updated_at = now();

  insert into public.growth_ads_events(provider, account_id, action, actor_id)
    values (p_provider, p_account_id, 'connected', auth.uid());
  return true;
end;
$$;

create or replace function public.growth_ads_disconnect(p_provider text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_account_id text;
begin
  if not public.growth_is_owner() or auth.uid() is null then
    raise exception 'not authorized';
  end if;
  if p_provider not in ('google_ads', 'meta_ads') then
    raise exception 'invalid provider';
  end if;
  select account_id into v_account_id
    from public.growth_ads_connections where provider = p_provider;
  if v_account_id is null then return false; end if;
  delete from public.growth_ads_connections where provider = p_provider;
  insert into public.growth_ads_events(provider, account_id, action, actor_id)
    values (p_provider, v_account_id, 'disconnected', auth.uid());
  return true;
end;
$$;

-- Status is safe to render; the encrypted credential is returned only by the
-- separate owner-checked RPC used by server-side provider calls.
create or replace function public.growth_ads_connection_status()
returns table (
  provider text,
  account_id text,
  account_name text,
  currency_code text,
  credential_expires_at timestamptz,
  updated_at timestamptz
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.growth_is_owner() then raise exception 'not authorized'; end if;
  return query
    select c.provider, c.account_id, c.account_name, c.currency_code,
      c.credential_expires_at, c.updated_at
    from public.growth_ads_connections as c
    order by c.provider;
end;
$$;

create or replace function public.growth_ads_credential(p_provider text)
returns table (
  provider text,
  account_id text,
  account_name text,
  currency_code text,
  encrypted_credential text,
  credential_expires_at timestamptz
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.growth_is_owner() then raise exception 'not authorized'; end if;
  if p_provider not in ('google_ads', 'meta_ads') then raise exception 'invalid provider'; end if;
  return query
    select c.provider, c.account_id, c.account_name, c.currency_code,
      c.encrypted_credential, c.credential_expires_at
    from public.growth_ads_connections as c
    where c.provider = p_provider;
end;
$$;

create or replace function public.growth_ads_record_event(
  p_provider text,
  p_action text,
  p_campaign_id text default null
) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_account_id text;
begin
  if not public.growth_is_owner() or auth.uid() is null then
    raise exception 'not authorized';
  end if;
  if p_provider not in ('google_ads', 'meta_ads') then raise exception 'invalid provider'; end if;
  if p_action not in (
    'campaign_create_requested', 'campaign_created_paused',
    'campaign_pause_requested', 'campaign_paused',
    'campaign_action_failed', 'campaign_action_unknown'
  ) then raise exception 'invalid action'; end if;
  if p_campaign_id is not null and p_campaign_id !~ '^[0-9]{1,40}$' then
    raise exception 'invalid campaign';
  end if;
  select account_id into v_account_id
    from public.growth_ads_connections where provider = p_provider;
  if v_account_id is null then raise exception 'not connected'; end if;
  insert into public.growth_ads_events(provider, account_id, action, campaign_id, actor_id)
    values (p_provider, v_account_id, p_action, p_campaign_id, auth.uid());
  return true;
end;
$$;

create or replace function public.growth_ads_recent_events()
returns table (
  provider text,
  account_id text,
  action text,
  campaign_id text,
  created_at timestamptz
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.growth_is_owner() then raise exception 'not authorized'; end if;
  return query
    select e.provider, e.account_id, e.action, e.campaign_id, e.created_at
    from public.growth_ads_events as e
    order by e.created_at desc, e.id desc
    limit 50;
end;
$$;

revoke all on function public.growth_ads_connect(text, text, text, text, text, timestamptz) from public, anon, authenticated, service_role;
revoke all on function public.growth_ads_disconnect(text) from public, anon, authenticated, service_role;
revoke all on function public.growth_ads_connection_status() from public, anon, authenticated, service_role;
revoke all on function public.growth_ads_credential(text) from public, anon, authenticated, service_role;
revoke all on function public.growth_ads_record_event(text, text, text) from public, anon, authenticated, service_role;
revoke all on function public.growth_ads_recent_events() from public, anon, authenticated, service_role;
grant execute on function public.growth_ads_connect(text, text, text, text, text, timestamptz) to authenticated;
grant execute on function public.growth_ads_disconnect(text) to authenticated;
grant execute on function public.growth_ads_connection_status() to authenticated;
grant execute on function public.growth_ads_credential(text) to authenticated;
grant execute on function public.growth_ads_record_event(text, text, text) to authenticated;
grant execute on function public.growth_ads_recent_events() to authenticated;

commit;
