-- Hardening 10: remove the default privileges that re-create the vulnerability.
--
-- Why this exists.
--
-- Migration 09 revokes dangerous privileges from the objects that existed when it ran.
-- It does not change the rule that produced them. Production's `public` schema carries
-- default privileges under both `postgres` and `supabase_admin` that grant, to `anon`,
-- `authenticated` and `service_role`:
--
--     tables    -> arwdDxtm   (includes TRUNCATE and DELETE)
--     sequences -> rwU
--     functions -> X          (EXECUTE)
--
-- The consequence is that the very next `create table public.foo (...)` arrives already
-- TRUNCATE-able by an unauthenticated caller. Migration 09 fixes the sixteen relations
-- that were open on 2026-12-10; without this migration the seventeenth opens on the day
-- it is created, and the release package's claim that "09 also alters default privileges"
-- is not true of the shipped SQL.
--
-- What this does NOT do.
--
--   * It does not revoke EXECUTE from `service_role`, and it does not remove the
--     `postgres` owner grants. The retention job runs as `service_role`, and
--     SECURITY DEFINER functions owned by `postgres` reach tables through the explicit
--     owner grant -- removing either breaks production silently.
--   * It does not touch `authenticated` table defaults. Signed-in staff are a real
--     application surface; narrowing them is a separate access-model decision, not a
--     security fix, and guessing at it here would break the app to satisfy a checklist.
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
  -- Tables: an unauthenticated client must never receive DML or TRUNCATE on a new table.
  if has_anon then
    execute 'alter default privileges in schema public revoke all on tables from anon';
  end if;
  if has_authenticated then
    execute 'alter default privileges in schema public revoke all on tables from authenticated';
  end if;
  -- Signed-in access to a NEW table should be a deliberate grant in the migration that
  -- creates it, not an inheritance accident. Existing per-object grants are untouched.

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
-- FOLLOW-UP REQUIRING PLATFORM ACCESS (not solvable from a migration)
-- ---------------------------------------------------------------------------------
--
-- CONFIRMED IN PRODUCTION 2026-12-12 (read-only catalog query, no change made).
--
-- Production carries SIX default-privilege rows for schema `public`, not three: `postgres`
-- and `supabase_admin` each own defaults for tables (r), sequences (S) and functions (f),
-- and BOTH carry an `anon=` entry granting `arwdDxtm` on tables and EXECUTE on functions.
--
--   select defaclrole::regrole as owner, defaclnamespace::regnamespace as schema,
--          defaclobjtype as objtype, defaclacl
--     from pg_default_acl order by 1, 2, 3;
--
-- The executing role cannot fix the second set. Verified:
--
--   select current_user, pg_has_role(current_user,'supabase_admin','member'), rolsuper
--     from pg_roles where rolname = current_user;
--   -- postgres | false | false
--
-- `postgres` is neither a member of `supabase_admin` nor a superuser, so
-- `alter default privileges for role supabase_admin ...` fails with a permission error.
--
-- THEREFORE THIS MIGRATION CLOSES HALF THE HOLE, NOT ALL OF IT. It removes the defaults
-- owned by `postgres`. A table created by anything running as `supabase_admin` still
-- arrives `anon`-destructible. Closing that requires one of:
--
--   alter default privileges for role supabase_admin in schema public
--     revoke all on tables from anon;
--   alter default privileges for role supabase_admin in schema public
--     revoke all on sequences from anon;
--   alter default privileges for role supabase_admin in schema public
--     revoke execute on functions from anon;
--
-- executed as `supabase_admin`, or as a role holding it WITH ADMIN OPTION, or via a
-- platform-side setting. None of those is available to the application role.
--
-- This is recorded here rather than left to a report because the next person to touch
-- privileges will read this file. The residual is externally blocked and must not be
-- described as resolved when the migration has been applied.
