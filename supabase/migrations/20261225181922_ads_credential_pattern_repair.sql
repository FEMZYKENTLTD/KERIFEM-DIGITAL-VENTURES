begin;

-- Production's stored Ads validation expressions contained two regex backslashes
-- before each separator, so a valid v1.<nonce>.<tag>.<ciphertext> shape was
-- rejected. Construct a literal regex escape with chr(92) rather than embedding
-- backslashes in migration text; this is robust against SQL/JSON transport
-- escaping. This is a forward repair to the already-recorded migration, not a
-- replay or edit of 20261225181921.
alter table public.growth_ads_connections
  drop constraint if exists growth_ads_connections_encrypted_credential_check;

alter table public.growth_ads_connections
  add constraint growth_ads_connections_encrypted_credential_check check (
    char_length(encrypted_credential) between 30 and 16000
    and encrypted_credential ~ (
      '^v1' || pg_catalog.chr(92) || '.[A-Za-z0-9_-]{16}' ||
      pg_catalog.chr(92) || '.[A-Za-z0-9_-]{22}' ||
      pg_catalog.chr(92) || '.[A-Za-z0-9_-]+$'
    )
  );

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
    or p_encrypted_credential !~ (
      '^v1' || pg_catalog.chr(92) || '.[A-Za-z0-9_-]{16}' ||
      pg_catalog.chr(92) || '.[A-Za-z0-9_-]{22}' ||
      pg_catalog.chr(92) || '.[A-Za-z0-9_-]+$'
    ) then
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

revoke all on function public.growth_ads_connect(text, text, text, text, text, timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.growth_ads_connect(text, text, text, text, text, timestamptz)
  to authenticated;

do $$
declare
  pattern text :=
    '^v1' || pg_catalog.chr(92) || '.[A-Za-z0-9_-]{16}' ||
    pg_catalog.chr(92) || '.[A-Za-z0-9_-]{22}' ||
    pg_catalog.chr(92) || '.[A-Za-z0-9_-]+$';
  valid_shape text := 'v1.AAAAAAAAAAAAAAAA.AAAAAAAAAAAAAAAAAAAAAA.AA';
begin
  if valid_shape !~ pattern then
    raise exception 'Ads credential shape self-check rejected a valid v1 value';
  end if;
  if replace(valid_shape, '.', 'x') ~ pattern then
    raise exception 'Ads credential shape self-check accepted invalid separators';
  end if;
end;
$$;

commit;
