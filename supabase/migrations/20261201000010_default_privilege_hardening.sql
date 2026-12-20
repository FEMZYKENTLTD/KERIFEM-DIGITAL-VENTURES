-- Hardening 10: remove postgres-owned default privileges that re-create the vulnerability.
-- Provenance note: this repository file is SQL source, not execution-status metadata.
-- Authorization, ledger presence, catalog evidence, and chronology are documented separately in
-- docs/production-migration-execution-2026-12-06.md.
--
-- Pre-migration finding and actual result.
--
-- Migration 09 revokes dangerous privileges from the relations that existed when it ran,
-- but it does not change the defaults that create future grants. Before migration 10,
-- production had defaults under both `postgres` and `supabase_admin` that granted the
-- following to `anon`, `authenticated` and `service_role`:
--
--     tables    -> arwdDxtm   (includes TRUNCATE and DELETE)
--     sequences -> rwU
--     functions -> X          (EXECUTE)
--
-- At that point, a new table created under either owner could inherit those grants. This
-- migration removes `postgres`-owned anonymous defaults, while the separate
-- `supabase_admin` defaults remain platform-managed. Its code also revokes the
-- `postgres`-owned authenticated table/function defaults; see the compatibility note below.
-- The release package's earlier claim that migration 09 itself alters default privileges
-- did not match the shipped SQL.
--
-- Behavior and boundaries (including the authenticated table-default change).
--
--   * It does not revoke EXECUTE from `service_role`, and it does not remove the
--     `postgres` owner grants. The retention job runs as `service_role`, and
--     SECURITY DEFINER functions owned by `postgres` reach tables through the explicit
--     owner grant -- removing either breaks production silently.
--   * This DOES revoke `authenticated` table defaults owned by `postgres`. Existing
--     per-table grants are untouched; a new table created by `postgres` will not inherit
--     authenticated table access unless its migration grants that access explicitly.
--     PostgreSQL-owned sequence defaults still grant authenticated USAGE/SELECT/UPDATE;
--     function EXECUTE defaults for authenticated are also revoked below. This is a
--     compatibility change for future objects and must not be misread as revoking existing
--     application grants. See the impact assessment in the execution report.
--   * It does not alter privileges for `supabase_admin`. That role's defaults are set by
--     the platform, and `alter default privileges for role supabase_admin` requires
--     membership this migration cannot assume. See the follow-up note at the end.
--
-- Rollback is in the paired comment block at the bottom, deliberately not commented out
-- so it cannot be applied by accident.

begin;

-- Guard: these statements reference role names that exist in the hosted Supabase project
-- and in the shaped fixture, but NOT in a bare PostgreSQL cluster where the superuser is
-- named differently. Rather than assume, each ALTER is skipped when its role is absent.
-- A migration that fails on an environment it was not written for is worse than one that
-- does nothing useful there -- and the test that matters, that a new table is not
-- world-destructive, still runs and still has to pass.
do $$
declare
  has_postgres       boolean := exists (select 1 from pg_roles where rolname = 'postgres');
  has_anon           boolean := exists (select 1 from pg_roles where rolname = 'anon');
  has_authenticated  boolean := exists (select 1 from pg_roles where rolname = 'authenticated');
  has_service_role   boolean := exists (select 1 from pg_roles where rolname = 'service_role');
begin
  -- Tables: revoke anon and authenticated table defaults for postgres-owned objects.
  if has_anon then
    execute 'alter default privileges in schema public revoke all on tables from anon';
  end if;
  if has_authenticated then
    execute 'alter default privileges in schema public revoke all on tables from authenticated';
  end if;
  -- This also revokes the postgres-owned authenticated table default. Existing per-table
  -- grants are untouched; future tables need an explicit grant wherever authenticated
  -- access is required.

  -- Keep the owner grant: a SECURITY DEFINER function owned by postgres reaches these
  -- tables through it, and removing it produces "permission denied" inside functions
  -- that currently work.
  if has_postgres then
    execute 'alter default privileges in schema public grant all on tables to postgres';
  end if;

  -- Sequences: anon must not advance a sequence. authenticated keeps usage/select
  -- because inserts allocate ids through the sequence on its behalf.
  if has_anon then
    execute 'alter default privileges in schema public revoke all on sequences from anon';
  end if;
  if has_authenticated and has_service_role and has_postgres then
    execute 'alter default privileges in schema public
               grant usage, select, update on sequences to postgres, authenticated, service_role';
  end if;

  -- Functions: a new function is executable by every role the moment it is created. That
  -- is how purge_site_analytics became callable by anon. New functions now default to
  -- owner-only, and any wider grant must be written explicitly.
  if has_anon then
    execute 'alter default privileges in schema public revoke execute on functions from anon';
  end if;
  if has_authenticated then
    execute 'alter default privileges in schema public revoke execute on functions from authenticated';
  end if;
  if has_postgres and has_service_role then
    execute 'alter default privileges in schema public
               grant execute on functions to postgres, service_role';
  end if;
end
$$;

commit;

-- ---------------------------------------------------------------------------------
-- ROLLBACK (not applied; copy into a new migration if a revert is ever required)
-- ---------------------------------------------------------------------------------
--
-- begin;
--   alter default privileges in schema public grant all on tables to anon;
--   alter default privileges in schema public grant all on tables to authenticated;
--   alter default privileges in schema public
--     grant usage, select, update on sequences to anon, authenticated, service_role;
--   alter default privileges in schema public
--     grant execute on functions to anon, authenticated, service_role;
-- commit;
--
-- Reverting re-opens the finding. It exists so a bad release can be undone, not as a
-- neutral option: after a rollback, every newly created table is world-destructive again.
--
-- ---------------------------------------------------------------------------------
-- PLATFORM-MANAGED DEFAULTS (not changeable by this project's migration role)
-- ---------------------------------------------------------------------------------
--
-- Reverified by read-only catalog queries during this production reconciliation. The
-- public-schema defaults have six rows: postgres and supabase_admin each own defaults for
-- tables (r), sequences (S) and functions (f). The supabase_admin rows still grant anon
-- arwdDxtm on tables, rwU on sequences and X on functions. The exact live values are in
-- docs/production-migration-execution-2026-12-06.md.
--
-- The current query role is postgres, NOSUPERUSER and not a member of supabase_admin;
-- supabase_admin is a platform-managed superuser. This migration cannot change its defaults.
-- A fresh ownership check also found zero public relations/functions owned by supabase_admin,
-- and current public relations have zero anon table-grant rows / zero anon destructive access.
-- The remaining issue is therefore a latent default for any future objects created as
-- supabase_admin, not a grant on an existing public relation.
--
-- Supabase's published guidance cited in the historical platform review says project owners
-- cannot change these internal defaults; the supported prevention is to keep objects such as
-- extensions out of public (for example, CREATE EXTENSION ... WITH SCHEMA extensions). The
-- repository guard `npm run verify:extension-schema` checks migration SQL, but it cannot
-- prevent an out-of-band platform action. No supported platform method to alter the defaults
-- was available through the connected tools in this session.
--
-- The SQL below is PostgreSQL syntax illustrating the desired ACL change only. It is NOT an
-- executable project migration or an instruction to try it as postgres; do not attempt role
-- escalation or migration repair. The unresolved platform residual must not be described as
-- fully resolved. If Supabase later exposes an officially supported control for these
-- defaults, use that approved platform mechanism; otherwise maintain the object-scope policy
-- and recheck the owner inventory.
--
--   alter default privileges for role supabase_admin in schema public
--     revoke all on tables from anon;
--   alter default privileges for role supabase_admin in schema public
--     revoke all on sequences from anon;
--   alter default privileges for role supabase_admin in schema public
--     revoke execute on functions from anon;
