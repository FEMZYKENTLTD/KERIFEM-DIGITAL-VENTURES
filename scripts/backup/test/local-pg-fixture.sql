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

-- Match production privilege shape for service_role.
--
-- Real Supabase `service_role` is a BYPASSRLS role, which is why the service key
-- can read and write every table regardless of row-level security. A local
-- fixture that omits BYPASSRLS makes service-role operations appear blocked by
-- RLS, which is a FALSE finding: it hides the real question, namely whether the
-- audit triggers (which run as definers and call auth.uid()/growth_is_owner())
-- reject a caller with no JWT. Reproduce the flag so those two mechanisms stay
-- distinguishable.
alter role service_role bypassrls;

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

-- ============================================================================
-- Supabase-compatible DEFAULT PRIVILEGES.
--
-- Production Supabase grants wide privileges to anon/authenticated/
-- service_role by default on new objects in `public`. Without reproducing that,
-- a local test can "prove" that a role lacks privileges simply because the
-- fixture never granted them — a false pass. Reproducing the defaults makes the
-- hardening migrations exercise the real revoke path, and makes a missing
-- revoke fail locally the same way it would in production.
--
-- Applied by the `postgres` role, which is what owns the migrations locally
-- (in production these defaults come from Supabase's own bootstrap).
-- ============================================================================
alter default privileges in schema public
  grant select, insert, update, delete, truncate, references, trigger on tables
  to anon, authenticated, service_role;
alter default privileges in schema public
  grant usage, select, update on sequences to anon, authenticated, service_role;
alter default privileges in schema public
  grant execute on functions to anon, authenticated, service_role;
