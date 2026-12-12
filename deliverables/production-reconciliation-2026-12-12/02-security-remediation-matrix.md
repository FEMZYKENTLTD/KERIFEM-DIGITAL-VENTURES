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

---

## 6. Threat model, corrected and independently re-verified

Earlier drafts of this matrix folded several different findings into one "anon exposure"
severity. They are **four separate things** with **four different severities**, and merging
them overstated one of them. Re-verified read-only on 2026-12-13 against
`enhvqlqsuulfjyvmqxxv`.

### (a) Object-level `anon` privileges on 15 production tables

**Class: CONFIRMED, but NOT reachable as DML or TRUNCATE through any path established here.
Severity: MEDIUM-HIGH as hygiene, LOW as demonstrated exposure.**

The grant is real. `anon=arwdDxtm` — including `TRUNCATE` and `DELETE` — on 15 tables.
**VERIFIED LIVE.**

What independent verification adds, and it changes the picture:

| Check                               | Result                                                     | Class         |
| ----------------------------------- | ---------------------------------------------------------- | ------------- |
| RLS enabled on all 15 tables        | **yes, 15/15**                                             | VERIFIED LIVE |
| Policies granting `anon` anything   | **0** — all 15 policies are `TO authenticated`             | VERIFIED LIVE |
| `public` schema `CREATE` for `anon` | **absent** — `anon` has `USAGE` only                       | VERIFIED LIVE |
| `anon` role attributes              | `NOLOGIN`, no `SUPERUSER`, no `CREATEROLE`, no `BYPASSRLS` | VERIFIED LIVE |
| Route to PostgREST as `anon`        | connector runs as `postgres`                               | UNVERIFIED    |

Consequences, stated precisely:

- **TRUNCATE is not reachable via RLS-respecting paths.** TRUNCATE bypasses RLS, but it is a
  DDL-class operation that PostgREST does not expose — there is no `/rest/v1` endpoint for it.
  Reaching it requires a direct SQL connection, and `anon` is `NOLOGIN`.
- **SELECT/INSERT/UPDATE/DELETE are blocked by RLS**, because the tables have RLS enabled and
  **no policy admits `anon`**. A grant plus RLS with no matching policy denies the row
  operation. This is the part previous drafts did not check, and it is the decisive one.
- **`anon` cannot create objects** in `public`, so the privilege cannot be used to stage
  anything.

So the honest characterisation of (a): **a latent privilege-hygiene defect that would become a
live vulnerability if any one of four independent things changed** — a policy added for `anon`,
RLS disabled on a table, `CREATE` granted on `public`, or `anon` made able to connect. Each is
unlikely; none is impossible; the grant is still wrong and should still be revoked. It is
**not** an active vulnerability today on the evidence available, and it should not be
described as one in an owner-facing summary.

**Idempotent verification query** (read-only):

```sql
-- (a) tables where anon holds a destructive grant
select c.relname,
       c.relrowsecurity as rls_on,
       (select count(*) from pg_policy p
         where p.polrelid = c.oid and 'anon'::regrole::oid = any(p.polroles)) as anon_policies
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relkind = 'r'
   and c.relacl::text ~ 'anon=arwdDxtm'
 order by 1;
-- Expected after remediation 09: zero rows.
-- Expected before: 15 rows, every one rls_on = true and anon_policies = 0.
```

### (b) Unapplied `postgres` default-privilege hardening — migration `10`

**Class: CONFIRMED. Severity: MEDIUM. Fixable by migration.** **VERIFIED LIVE:** 6 of the 24
`pg_default_acl` rows are owned by `postgres` with `anon` grants, covering `public` and
`storage` for tables, functions and sequences. Migration `10` halves this. It is written,
tested, and **unapplied**.

Note that migration `10` is **not** the fix for (a) — (a) is object-level and needs `09`. They
address different layers, which is the reason they are separate files.

### (c) Residual `supabase_admin` default privileges

**Class: CONFIRMED as state. Severity: LOW — latent hygiene. NOT a demonstrated vulnerability.**

**VERIFIED LIVE:** `supabase_admin` owns **9** `pg_default_acl` rows, three of them in `public`
(`f`, `r`, `S`), each granting `anon` `arwdDxtm` (tables), `X` (functions), `rwU` (sequences).
`supabase_admin` is a superuser with **no members**.

What this means: a table created **by `supabase_admin`** in `public` would be born with
`anon` `TRUNCATE` already granted. That is a real recurrence path.

What it does **not** mean, contrary to earlier framing: it is **not** an active `anon` TRUNCATE
vulnerability. The reasoning is the same as (a) and compounds it:

1. No object-creation route for `anon` or `authenticated` exists — neither can connect
   directly, and `public` grants no `CREATE`.
2. Even if such a table appeared, RLS would still need a policy admitting `anon` before any
   row operation succeeded, and TRUNCATE is not reachable over PostgREST.
3. The defaults fire only on objects created **by `supabase_admin`**, which in this project so
   far means extension-owned objects in `extensions`, not the `public` schema.

**The fix is not available to this project.** Per Supabase's own knowledge base (updated
2026-11-04), `postgres` is neither a member nor able to become a member of `supabase_admin`;
`SET ROLE` and `GRANT` both fail. Changing these defaults requires a SQL session **as**
`supabase_admin`, and no supported mechanism for obtaining one was found. **BLOCKED —
platform access.** Do not add a migration that pretends to fix it.

### (d) Absence of a demonstrated `anon` exploitation route to future-object defaults

**Class: CONFIRMED ABSENT on the evidence gathered. Severity: N/A — this is the finding, not
a gap in the analysis.**

This is recorded as its own item because it is what keeps (c) from being a vulnerability.
Enumerated routes and their status:

| Route to a `supabase_admin`-created object in `public`           | Status                                                |
| ---------------------------------------------------------------- | ----------------------------------------------------- |
| `anon`/`authenticated` connect directly to Postgres              | **RULED OUT** — neither is `LOGIN`                    |
| `anon` creates the object itself                                 | **RULED OUT** — no `CREATE` on `public`               |
| PostgREST endpoint that creates tables                           | **RULED OUT** — PostgREST is a row/function interface |
| Trigger/RPC that creates a table in `public` as `supabase_admin` | **NOT FOUND** — no such function exists in `public`   |
| Dashboard/extension install, performed by an operator            | **Operational, not an anonymous route**               |

The one function `anon` _can_ execute is `purge_site_analytics(interval)` — see (e). It deletes
rows; it does not create objects.

### (e) The one genuinely reachable `anon` capability — restated as its own finding

**Class: CONFIRMED REACHABLE. Severity: MEDIUM. Fixable by migration `08`.**

This deserves to be separated from (a). Unlike the 15 tables, this one is **not** blocked by
RLS, because it does not go through RLS at all:

- `public.purge_site_analytics(older_than interval)` is `SECURITY DEFINER`. **VERIFIED LIVE.**
- `anon` holds `EXECUTE`. **VERIFIED LIVE.**
- It is the **only** `SECURITY DEFINER` function in `public` executable by `anon` — a live
  query returned exactly one row. **VERIFIED LIVE.**
- Its `search_path` is `public`, **not pinned**. **VERIFIED LIVE** (`proconfig = {search_path=public}`).
- It runs as its owner, `postgres`, so it is not subject to the caller's RLS.

An unauthenticated caller can therefore invoke a function that deletes analytics history, with
the definer's rights, through a redirectable `search_path`. That is the most concrete exposure
in this document and it is **more reachable than the TRUNCATE grants**, because a function
`EXECUTE` needs no table grant, no policy, and no `LOGIN`.

Migration `08` pins `search_path` and restricts `EXECUTE`. It is written and tested, and
**unapplied**.

### Summary table — the four severities, kept distinct

| #   | Finding                                               | Reachable by `anon` today?                                     | Severity                            | Fix            | Status       |
| --- | ----------------------------------------------------- | -------------------------------------------------------------- | ----------------------------------- | -------------- | ------------ |
| a   | Object-level `arwdDxtm` on 15 tables                  | **No** — RLS on, zero `anon` policies, no `LOGIN`, no `CREATE` | MED-HIGH hygiene / LOW demonstrated | `09`           | Unapplied    |
| b   | `postgres` default privileges in `public` + `storage` | Only via future object creation                                | MEDIUM                              | `10`           | Unapplied    |
| c   | `supabase_admin` defaults, 3 rows in `public`         | **No** — no creation route                                     | LOW — latent                        | none available | BLOCKED      |
| d   | anon route to (c)                                     | **No such route found**                                        | —                                   | —              | Not a defect |
| e   | `anon` EXECUTE on unpinned `purge_site_analytics`     | **Yes**                                                        | MEDIUM                              | `08`           | Unapplied    |

**What changed in this revision:** (c) is downgraded from an active vulnerability to a latent
hygiene concern and (a) is downgraded from an active exposure to a latent one, because RLS with
zero `anon` policies denies the row operations and `anon` cannot connect to issue TRUNCATE.
(e) is promoted, because it is the one thing that actually is reachable without needing any of
those preconditions. Priority order for remediation is therefore **`08` first**, then `09`,
then `10`.

Nothing in this section was executed. All of it is read-only verification.
