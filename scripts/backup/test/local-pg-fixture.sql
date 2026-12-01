-- Local integration-test fixture ONLY. Creates the minimal Supabase-compatible
-- surface (roles, auth schema mock, supabase_migrations) so the real repo
-- migrations can apply to a disposable local cluster. Never used in production.
-- Synthetic data only — no real business records.

do $$
declare r text;
begin
  foreach r in array array['anon','authenticated','service_role','supabase_auth_admin','supabase_storage_admin','supabase_admin'] loop
    if not exists (select 1 from pg_roles where rolname = r) then
      execute format('create role %I nologin', r);
    end if;
  end loop;
end $$;

create schema if not exists auth;
create table if not exists auth.users (
  id uuid primary key default gen_random_uuid(),
  instance_id uuid,
  email text unique,
  encrypted_password text,
  email_confirmed_at timestamptz,
  raw_user_meta_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- auth.uid() compatible mock: reads app.uid (set by the test), else null.
create or replace function auth.uid() returns uuid
language plpgsql stable set search_path = '' as $$
declare claimed text := current_setting('app.uid', true);
begin
  if claimed is null or claimed = '' then return null; end if;
  return claimed::uuid;
end $$;

create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (
  version text primary key,
  name text,
  statements text[],
  inserted_at timestamptz not null default now()
);

-- storage schema (empty, so pg_dump --exclude-schema=auth still carries it)
create schema if not exists storage;
create table if not exists storage.buckets (
  id text primary key,
  name text not null,
  public boolean not null default false,
  file_size_limit bigint,
  allowed_mime_types text[],
  created_at timestamptz not null default now()
);
create table if not exists storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets(id),
  name text not null,
  owner uuid,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (bucket_id, name)
);
alter table storage.objects enable row level security;
alter table storage.buckets enable row level security;

-- Synthetic owner user (matches OWNER_EMAIL, not a real account)
insert into auth.users (id, email, email_confirmed_at) values
  ('c4bc43b2-d5bd-448e-bac8-02f87df9dcc8', 'femzykenterprisesltd@gmail.com', now())
on conflict (id) do nothing;
