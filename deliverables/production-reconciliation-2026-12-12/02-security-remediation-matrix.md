# Production security remediation matrix — 2026-12-12

**Status: NOT EXECUTED.** No production DDL, DML, grant or migration has been performed.
Every statement below is written for the owner to run, after the preconditions are met.

Evidence class for every claim is marked from: **VERIFIED LIVE** (read-only catalog query
against production, 2026-12-12), **VERIFIED IN ISOLATED TEST** (executed against a database
built to reproduce production), **REPOSITORY-VERIFIED** (derived from committed files),
**UNVERIFIED**, **BLOCKED**.

---

## 0. Risk classification before remediation

The exposures are not one risk. Separating them is what stops the report being either
alarmist or complacent.

### Confidentiality — **no confirmed exposure**

**VERIFIED LIVE.** `enquiries` (the customer enquiry table) holds `anon_select=false`,
`anon_insert=false`, `anon_delete=false`, `anon_truncate=false`, and the same is true for
all 12 other non-exposed tables. `authenticated` cannot read `enquiries` either.

**13 of 28 tables have no `anon` privilege of any kind.** The affected set is the 15
GrowthOS and site-analytics tables.

There is therefore **no evidence that customer enquiry data is reachable by an
unauthenticated caller**, and this package does not claim there is. An earlier draft of the
project documentation implied otherwise by describing "16 relations open to anon" without
qualifying which relations; that framing is corrected here.

One caveat, and it is the only confidentiality-shaped concern: `growth_campaign_attribution`
is a view over `enquiries.payload` and `anon` holds `SELECT` on it. It is
`security_invoker=true` (**VERIFIED LIVE**), so an `anon` read fails closed with
`42501` rather than returning rows. That protection depends on the view option remaining
set, which is now asserted by `test:security-remediation`.

### Integrity — **confirmed, and the more serious of the two**

**VERIFIED LIVE**, three separate exposures:

| #   | Exposure                                                      | Grant           | Blast radius                                                                                                                                                                                                                                                                                                                                                                                |
| --- | ------------------------------------------------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I-1 | `anon` holds `TRUNCATE` on 15 tables                          | `anon=arwdDxtm` | All 15 GrowthOS/analytics tables: `growth_contacts`, `growth_opportunities`, `growth_communications`, `growth_notes`, `growth_tags`, `growth_prospect_tags`, `growth_proposals`, `growth_proposal_revisions`, `growth_projects`, `growth_milestones`, `growth_project_tasks`, `growth_onboarding_checklist`, `growth_retention_reviews`, `site_analytics_events`, `site_analytics_sessions` |
| I-2 | `anon` holds `DELETE`/`INSERT`/`UPDATE` on the same 15 tables | same grant      | Row-level tampering as well as bulk destruction                                                                                                                                                                                                                                                                                                                                             |
| I-3 | `anon` can execute `purge_site_analytics(interval)`           | `anon=X`        | Deletes analytics history. `SECURITY DEFINER`, owned by `postgres`, so it runs with the owner's rights and bypasses the caller's own limits                                                                                                                                                                                                                                                 |

`TRUNCATE` is the sharpest edge: it is **not** subject to row-level security. RLS policies
on these tables do not restrict it, because RLS governs `SELECT`/`INSERT`/`UPDATE`/`DELETE`,
not `TRUNCATE`. So the RLS that is correctly enabled on all 15 does **not** mitigate I-1 at
all. This is the single most under-appreciated fact in the whole assessment, and it is why
"RLS is enabled on 28 of 28 tables" is not the reassurance it sounds like.

**Reachability.** These grants are held by the `anon` role. Whether an unauthenticated
HTTP caller can _reach_ `anon` depends on the PostgREST configuration exposing the
`public` schema to the `anon` role — the default for a Supabase project. That the grants
are held is **VERIFIED LIVE**; that a specific request path reaches them is **UNVERIFIED**
(the connector executes SQL directly as `postgres`, not as `anon`).

### Availability — **confirmed**

`TRUNCATE` (I-1) and `purge_site_analytics` (I-3) are both destructive and both reachable
by `anon`. Data loss is possible without any authenticated session.

### RLS not forced — **by design, not a defect**

**VERIFIED LIVE**: 28 tables, RLS enabled on 28, forced on 0. In Supabase, `postgres` owns
the tables and bypasses RLS by ownership; `FORCE ROW LEVEL SECURITY` would make the owner
subject to its own policies and break every `SECURITY DEFINER` function that relies on
owner rights. The correct answer is **not applicable**, and it should not be "fixed".

It does mean RLS is not a defence against a compromise of the `postgres` credential. That is
a different control (credential custody), not this one.

---

## 1. Ordered remediation plan

The order matters: default privileges must be fixed **before** new objects are created, and
the object-level revokes must not be undone by a later migration. Steps 1–2 are the only
ones that stop recurrence.

| Step | Action                                                     | Migration        | Depends on                        |
| ---- | ---------------------------------------------------------- | ---------------- | --------------------------------- |
| 0    | Production backup taken and restore verified               | —                | **BLOCKED — owner authorisation** |
| 1    | Revoke dangerous object-level privileges                   | `20261201000009` | step 0, ledger decision           |
| 2    | Revoke `anon` default privileges (postgres-owned)          | `20261201000010` | step 1                            |
| 3    | Pin `purge_site_analytics` `search_path`, restrict execute | `20261201000008` | step 1                            |
| 4    | `supabase_admin` default privileges                        | not a migration  | **BLOCKED — platform access**     |
| 5    | Verify with §3                                             | —                | steps 1–4                         |

Step 0 is not optional and is not a formality. Steps 1–3 change privileges on live tables;
a mistake is recoverable only from a backup that has been proven restorable.

---

## 2. Exact SQL, preconditions, postconditions, rollback

### 2.1 — Object-level revokes (migration `09`)

**Precondition.** `pg_default_acl` shows the postgres-owned rows still granting `anon`
(this is the recurrence mechanism; if it is already fixed, `09` still works but `10` is what
matters). Verified live:

```sql
select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace
 where n.nspname='public' and c.relkind='r' and has_table_privilege('anon',c.oid,'TRUNCATE');
-- expect BEFORE: 15
```

**The change.** Migration `09` iterates the exposed tables and revokes all privileges from
`anon`. Repository-verified; it is `begin; … commit;` wrapped and its statements are
re-runnable.

**Expected postcondition.**

```sql
-- must return 0
select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace
 where n.nspname='public' and c.relkind in ('r','v')
   and (has_table_privilege('anon',c.oid,'TRUNCATE') or has_table_privilege('anon',c.oid,'DELETE')
     or has_table_privilege('anon',c.oid,'INSERT') or has_table_privilege('anon',c.oid,'UPDATE'));
-- must return 0
select count(*) from information_schema.role_table_grants
 where table_schema='public' and grantee='anon';
-- must NOT be 0 — a fix that also locked out staff is wrong
select count(*) from information_schema.role_table_grants
 where table_schema='public' and grantee='authenticated';
```

**Rollback.** Re-granting is a one-liner per table and is documented in the migration
header. **Do not roll back to "restore access"** — the pre-state is the defect. Roll forward.

**Application impact.** `anon` is not used by the application: the public site reads nothing
from these tables directly, and there is no client code path with an `anon` session that
depends on them. **VERIFIED IN ISOLATED TEST** via `test:security-remediation`, which asserts
`authenticated` retains working access after the change.

### 2.2 — Default privileges (migration `10`)

**Precondition.** Six `pg_default_acl` rows for `public`; three owned by `postgres`, three by
`supabase_admin`. **VERIFIED LIVE.**

**The change.** `alter default privileges in schema public revoke … from anon` for tables,
sequences and functions, guarded per role because a bare cluster may lack those role names.

**Expected postcondition.**

```sql
select d.defaclrole::regrole, d.defaclobjtype, d.defaclacl
  from pg_default_acl d
  join pg_namespace n on n.oid = d.defaclnamespace
 where n.nspname='public' and d.defaclacl::text like '%anon=%';
-- expect AFTER: 3 rows, ALL owned by supabase_admin
-- (see §2.4 — those three are the residual)
```

**Rollback.** In the migration's trailing comment block, deliberately not commented out so
it cannot be applied by accident. Reverting re-opens the recurrence.

**Application impact.** None on existing objects. Affects only objects created afterwards.

### 2.3 — `purge_site_analytics` (migration `08`)

**Precondition — VERIFIED LIVE:**

```sql
select p.proname, p.prosecdef, array_to_string(p.proconfig,',') as cfg, p.proacl
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and p.proname='purge_site_analytics';
-- BEFORE: prosecdef=true, cfg=search_path=public,
--         acl = postgres=X/postgres | anon=X/postgres | authenticated=X/postgres | service_role=X/postgres
```

`search_path=public` on a `SECURITY DEFINER` function means the function resolves unqualified
names through a schema the caller can influence. That is the redirectable-path problem.

**The change.** Migration `08` **replaces the function body** — it is not a settings-only
edit. Three behaviour changes arrive together, and the third is the one to check against
operations:

1. `search_path` → `""`, so every name must be schema-qualified.
2. A guard rejecting any call where `auth.uid()` is not null (defence in depth against a
   restored client grant), raising `42501`.
3. A **new precondition: `older_than` must be at least 30 days**, else `22023`.

It then revokes `EXECUTE` from `public`, `anon` and `authenticated`, keeping `service_role`.

**Operational consequence of (3) — checked, and it is currently harmless.** A caller passing
a shorter window will now get an error where before it silently pruned. The documented and
only invocation is `purge_site_analytics('13 months')` (`docs/analytics.md`), which passes the
guard comfortably. **REPOSITORY-VERIFIED:** there is no automated caller — not in the
workflows, not in `scripts/`, not in the API routes. `docs/analytics.md` states it is run
manually or via an optional `pg_cron` job, and that it has never been executed. So (3)
breaks nothing running today, but it _would_ silently break a future `pg_cron` schedule that
used a window under 30 days. Document that constraint wherever the `pg_cron` job is defined.

**Expected postcondition.**

```sql
select prosecdef, coalesce(array_to_string(proconfig,','),'(none)') as cfg
  from pg_proc where proname='purge_site_analytics';
-- expect: true | search_path=""

select has_function_privilege('anon','public.purge_site_analytics(interval)','execute')          as anon,
       has_function_privilege('authenticated','public.purge_site_analytics(interval)','execute')  as auth,
       has_function_privilege('service_role','public.purge_site_analytics(interval)','execute')   as svc;
-- expect: false | false | true
```

**`service_role` must keep EXECUTE.** It is the only role that may call the function, and
pruning has no other route. Revoking it breaks retention silently — no error, just unbounded
growth of `site_analytics_events`. `test:security-remediation` (15 assertions) asserts this against a
production-faithful database, and mutation-testing confirms the assertion bites: revoking
`service_role` (while suppressing the re-grant) fails the suite with a message naming
retention.

One detail found by mutation testing and worth recording, because it misleads: the trailing
`grant execute ... to service_role` is **defensive, not load-bearing**. `revoke ... from
public` does not remove an explicit `service_role=X` ACL entry, so `service_role` keeps
EXECUTE even if that line is deleted. The line matters only on a database where
`service_role` never held an explicit entry. Do not read its presence as the thing doing the
work.

**Rollback.** `alter function … set search_path = public;` plus re-grant. Reverting restores
the redirectable path — roll forward instead.

### 2.4 — `supabase_admin` default privileges — **BLOCKED**

This is **not** a migration and cannot be one. **VERIFIED LIVE:**

```
pg_has_role('postgres','supabase_admin','SET')  -> false
pg_roles.rolsuper for postgres                  -> false
members of supabase_admin (pg_auth_members)     -> none
supabase_admin.rolsuper                         -> true
```

`ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin` requires ownership of that role's
defaults, membership `WITH ADMIN OPTION`, or superuser. `supabase_admin` is a superuser with
**no members**, so no in-project role can perform it. **VERIFIED IN ISOLATED TEST**: after
migration `10`, a database carrying both owners still shows
`anon=arwdDxtm/supabase_admin` on the supabase_admin table default
(`test:default-privilege-owners`).

**The residual, stated exactly.** This is **not** "anon can truncate an existing table" —
after `09`, it cannot. It is: **a table created by `supabase_admin` after these migrations
will arrive with `anon` `TRUNCATE` already granted.** Narrower than the current finding, and
still a recurrence path, because whoever creates that table gets no warning.

**How to verify whether it is fixed:**

```sql
select d.defaclrole::regrole as owner, d.defaclobjtype as objtype, d.defaclacl::text as acl
  from pg_default_acl d
  join pg_namespace n on n.oid = d.defaclnamespace
 where n.nspname='public'
 order by 1,2;
```

Require **zero rows** containing `anon=`. Anything else means the hole is still open.

**Supported mechanisms — investigated, and this is where the honest answer is "unknown".**

| Route                                            | Status                                                                                                                                               |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| SQL as `postgres`                                | **RULED OUT — VERIFIED LIVE** (cannot SET ROLE, not superuser)                                                                                       |
| SQL from a Supabase migration                    | **RULED OUT** — migrations run as `postgres`                                                                                                         |
| SQL Editor in the dashboard                      | **UNVERIFIED** — no evidence it runs as `supabase_admin`. Most Supabase SQL editors connect as `postgres`, in which case it would fail identically   |
| Management API                                   | **UNVERIFIED** — the available connector exposes no default-privilege operation                                                                      |
| Project-level setting / config                   | **UNVERIFIED** — could not be established                                                                                                            |
| Support request to Supabase                      | **UNVERIFIED** — plausible, not attempted (outward communication needs approval)                                                                     |
| `supabase_admin` database password (direct psql) | **UNVERIFIED** — if the project's stored admin credential is `supabase_admin`, this would work. Not tested; doing so would be a credential operation |

**The honest position:** no _database role_ can do it, which is proven. Whether a supported
platform path exists is **not established**, and the one that most people would try first
(the SQL editor) may well connect as `postgres` and fail the same way. **This must be
resolved with Supabase support or by testing the SQL editor while explicitly checking
`current_user` — not by assuming.**

Test used to resolve it, in one statement:

```sql
select current_user, pg_has_role(current_user,'supabase_admin','SET') as can_set;
```

If it returns `postgres | false` from the SQL editor, that route is closed too.

---

## 3. Verification suite

Run after each step; do not proceed on a partial pass.

```sql
-- V1. No anon privilege on any public table (confidentiality + integrity)
select c.relname, p.priv
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  cross join (values ('SELECT'),('INSERT'),('UPDATE'),('DELETE'),('TRUNCATE')) p(priv)
 where n.nspname='public' and c.relkind='r'
   and has_table_privilege('anon', c.oid, p.priv);
-- expect: zero rows

-- V2. anon holds no table grants at all
select count(*) from information_schema.role_table_grants
 where table_schema='public' and grantee='anon';
-- expect: 0

-- V3. Staff keep working access (must NOT be 0)
select count(*) from information_schema.role_table_grants
 where table_schema='public' and grantee='authenticated';
-- expect: > 0

-- V4. Retention job can still prune
select has_function_privilege('service_role','public.purge_site_analytics(interval)','execute');
-- expect: true

-- V5. Client roles cannot call it
select has_function_privilege('anon','public.purge_site_analytics(interval)','execute'),
       has_function_privilege('authenticated','public.purge_site_analytics(interval)','execute');
-- expect: false | false

-- V6. search_path pinned, definer preserved
select prosecdef, coalesce(array_to_string(proconfig,','),'(none)')
  from pg_proc where proname='purge_site_analytics';
-- expect: true | search_path=""

-- V7. Default privileges: nothing grants anon
select d.defaclrole::regrole, d.defaclobjtype, d.defaclacl::text
  from pg_default_acl d join pg_namespace n on n.oid=d.defaclnamespace
 where n.nspname='public' and d.defaclacl::text like '%anon=%';
-- expect: zero rows (three rows means §2.4 is unresolved)

-- V8. The attribution view still fails closed
select c.relname, c.reloptions from pg_class c join pg_namespace n on n.oid=c.relnamespace
 where n.nspname='public' and c.relkind='v';
-- expect: growth_campaign_attribution | security_invoker=true

-- V9. Customer data still unreachable by clients
select has_table_privilege('anon','public.enquiries','SELECT') as anon,
       has_table_privilege('authenticated','public.enquiries','SELECT') as auth;
-- expect: false | false
```

**A passing V1 is not sufficient on its own.** It must be paired with V3, V4 and V9 —
otherwise a migration that simply removed too much would score perfectly.

---

## 4. Application-impact analysis

| Change                                         | Impact                                                                         | Evidence                                                                                                   |
| ---------------------------------------------- | ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| revoke `anon` on 15 tables                     | **none expected** — no client path uses `anon` on them                         | **VERIFIED IN ISOLATED TEST**; `anon` reads only the public marketing pages, which query no table directly |
| revoke `anon`/`authenticated` EXECUTE on purge | **none** — retention runs as `service_role`                                    | **VERIFIED LIVE** that `service_role` holds EXECUTE                                                        |
| `search_path` → `""`                           | **none** — the body already references `public.` explicitly on its only table  | **REPOSITORY-VERIFIED** (body read in `08`)                                                                |
| new 30-day minimum window                      | **none today**; would break a future `pg_cron` job using a shorter interval    | **REPOSITORY-VERIFIED** — only documented call is `'13 months'`; no automated caller exists                |
| `auth.uid()` guard                             | **none** — `service_role`/`postgres` connections carry no end-user `sub` claim | **REPOSITORY-VERIFIED** (comment in `08`)                                                                  |
| default privileges                             | **none on existing objects**                                                   | by definition of default privileges                                                                        |
| `authenticated` keeps `SELECT/INSERT/UPDATE`   | staff UI unaffected                                                            | **VERIFIED IN ISOLATED TEST**                                                                              |

The one genuinely uncertain impact is `TRUNCATE` revocation if any operational script runs
as `anon` — none was found, and none should exist.

---

## 5. What is blocked, and on what

| Item                                 | Class          | Blocker                                                            |
| ------------------------------------ | -------------- | ------------------------------------------------------------------ |
| Step 0 backup                        | **BLOCKED**    | Owner authorisation (no production backup may be taken without it) |
| Steps 1–3 execution                  | **BLOCKED**    | Step 0, plus the ledger decision (see the reconciliation report)   |
| Step 4 `supabase_admin`              | **BLOCKED**    | Platform access; mechanism **UNVERIFIED**                          |
| Reachability of `anon` over HTTP     | **UNVERIFIED** | Needs a request as `anon`; the connector runs as `postgres`        |
| Live re-verification after execution | **UNVERIFIED** | Follows execution                                                  |

Nothing in this document has been executed. No production object has been changed.
