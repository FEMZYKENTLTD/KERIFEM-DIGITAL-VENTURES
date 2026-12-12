# Live production verification — 2026-12-12

**Read-only.** Six catalog queries against project `enhvqlqsuulfjyvmqxxv` ("Kerifem
Enquiries", eu-west-1, PostgreSQL 17.12). No DDL, no DML, no grant changes, no migration
applied, no backup taken, no credential or setting touched. Every statement is a `SELECT`
against `pg_catalog`, `information_schema` or `supabase_migrations`.

This document exists because the previous assessment carried six production claims labelled
**UNVERIFIED NOW** — captured on 2026-12-10 and not re-read since. They have now been
re-read. All six reproduce exactly, one is worse than documented, and one inference in the
earlier reporting is **disproved**.

---

## 1. Results

| #   | Claim under test                                         | Query                                                              | Result                                                                   | Verdict               |
| --- | -------------------------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------ | --------------------- |
| V-1 | `purge_site_analytics` executable by client roles        | `has_function_privilege` for anon / authenticated / service_role   | `anon=true`, `authenticated=true`, `service_role=true`                   | **CONFIRMED**         |
| V-2 | anon holds TRUNCATE on 15 tables                         | count of tables where `has_table_privilege('anon',oid,'TRUNCATE')` | **15**                                                                   | **CONFIRMED exactly** |
| V-3 | 16 relations open to anon                                | relation list                                                      | **16** (15 tables + 1 view)                                              | **CONFIRMED exactly** |
| V-4 | RLS enabled but never forced                             | `relrowsecurity`, `relforcerowsecurity`                            | 28 tables, **28 enabled, 0 forced**                                      | **CONFIRMED**         |
| V-5 | Migration ledger mismatch; no December migration applied | `supabase_migrations.schema_migrations`                            | **17 entries, 0 from December**                                          | **CONFIRMED**         |
| V-6 | `growth_campaign_attribution` is `security_invoker`      | `reloptions`                                                       | `security_invoker=true`                                                  | **CONFIRMED**         |
| V-7 | `enquiries` (customer data) not reachable by clients     | `has_table_privilege`                                              | anon SELECT `false`, anon TRUNCATE `false`, authenticated SELECT `false` | **CONFIRMED**         |

## 2. What is worse than documented

**Default privileges are held by two owner roles, and the migration can only reach one.**

```sql
select r.rolname, n.nspname, d.defaclobjtype, d.defaclacl::text
  from pg_default_acl d
  join pg_roles r on r.oid = d.defaclrole
  left join pg_namespace n on n.oid = d.defaclnamespace
 where n.nspname = 'public';
```

Returns **six** rows — not three. `postgres` and `supabase_admin` each own defaults for
tables (`r`), sequences (`S`) and functions (`f`), and **both** carry `anon`:

```
postgres        r  {postgres=arwdDxtm/postgres,   anon=arwdDxtm/postgres,   ...}
postgres        S  {postgres=rwU/postgres,        anon=rwU/postgres,        ...}
postgres        f  {postgres=X/postgres,          anon=X/postgres,          ...}
supabase_admin  r  {postgres=arwdDxtm/supabase_admin, anon=arwdDxtm/supabase_admin, ...}
supabase_admin  S  {postgres=rwU/supabase_admin,  anon=rwU/supabase_admin,  ...}
supabase_admin  f  {postgres=X/supabase_admin,    anon=X/supabase_admin,    ...}
```

And the executing role cannot fix the second set:

```sql
select current_user, pg_has_role(current_user,'supabase_admin','member') as member, rolsuper ...
-- postgres | false | false
```

`postgres` is **neither a member of `supabase_admin` nor a superuser**. So
`alter default privileges for role supabase_admin ...` will fail with a permission error.

**Consequence.** Migration `20261201000010_default_privilege_hardening` removes the `anon`
defaults held by `postgres`. It **cannot** remove those held by `supabase_admin`. Because
`supabase_admin` also owns defaults in `public`, a table created by a future tool or
migration running as that role would still arrive with `anon=arwdDxtm`. The hole is
narrower, not closed.

**This is a correction to my own commit message `528b35e`**, which described the residual
as "needs platform access" without establishing that the executing role could not do it.
It is now established. The migration's header comment already anticipated this and recorded
the detection query; that was right, and it is now backed by evidence rather than
expectation.

**Required remediation** (owner action, not performed):

```sql
-- Must be executed as supabase_admin, or with a role that has been GRANTed
-- supabase_admin WITH ADMIN OPTION. Neither is available to the application role.
alter default privileges for role supabase_admin in schema public revoke all on tables    from anon;
alter default privileges for role supabase_admin in schema public revoke all on sequences from anon;
alter default privileges for role supabase_admin in schema public revoke execute on functions from anon;
```

Verification after running it: re-run the `pg_default_acl` query above and require **zero
rows** containing `anon=`. Anything else means the hole is still open.

## 3. An inference that is disproved

Earlier reporting described the effective anon exposure as "15, because
`growth_campaign_attribution` is a `security_invoker` view that fails closed with 42501".

V-3 and V-6 confirm the view and its option. But V-1 shows `anon` holds **EXECUTE on
`purge_site_analytics`**, a `SECURITY DEFINER` function. `security_invoker` protects the
view's own reads; it says nothing about a definer-rights function reachable by the same
unauthenticated role. The two are independent attack surfaces and the earlier text
conflated them by implying the view reduced the total.

`enquiries` is genuinely not client-readable (V-7), and `growth_prospects` is correctly
narrowed. The customer-data risk is therefore **not** direct row exposure. It is:

1. `anon` can **TRUNCATE** 15 application tables — availability and integrity, not
   confidentiality;
2. `anon` can **execute** the analytics purge — deletion of analytics history;
3. the anon surface is **16 relations wide**, against a default posture that keeps adding
   more.

Stating that precisely matters: "customer data is leaking" would be false, and overstating
it is as damaging as understating it.

## 3b. The repository cannot rebuild production, and the tests could not detect it

This was found by following the ledger mismatch rather than by reading it.

`test:migrations` prints `PASS all 22 migrations apply on a fresh database` and reports
"34 tables". Production has **28**. That gap was previously treated as a counting
discrepancy. It is not.

**Cause 1 — the base table has no migration.** No migration in the repository creates
`public.enquiries`:

```
grep -c "create table public.enquiries" supabase/migrations/*.sql   ->  zero matches
```

Production's ledger records `create_private_enquiries` (20261121150119) for it, and the
repository has no file for that version. The definition lives in `supabase/enquiries.sql`,
which is **not a migration, is applied by no script, and is not in the ledger**.

Both test fixtures therefore hand-write their own copy of the table — three definitions of
one table with nothing comparing them. Compared on 2026-12-12, they had already drifted:

| Copy                                      | `id`            | `notification` | `notification_detail` | `status`    |
| ----------------------------------------- | --------------- | -------------- | --------------------- | ----------- |
| production (live)                         | `uuid`          | present        | `jsonb`               | **absent**  |
| `supabase/enquiries.sql`                  | `uuid`          | present        | `jsonb`               | absent      |
| `scripts/backup/lib/shaped-db.mjs`        | `uuid`          | present        | `jsonb`               | absent      |
| `scripts/db/migration-sequence-check.mjs` | **`bigserial`** | **absent**     | **`text`**            | **present** |

The fourth copy was wrong. It did not break anything, because the only columns the
migrations it guards actually touch are `payload`, `created_at` and `deleted_at` (through
the attribution view). But a fixture that does not match production cannot demonstrate
anything about production, and the next migration to use `notification` would have failed
against the fixture for a reason that does not exist.

**Fixed, in the narrow sense.** `test:base-schema-parity` now compares all three definitions
against each other and against production's actual column list. Mutation-tested: adding a
column to one copy, or changing one column's type, both fail it.

**Cause 2 — tables in migrations that production does not have.** `growth_documents` and
`growth_document_events` are created by `20261201000003` and `20261201000006`, and
`20261201000009` grants on them. A live query shows `growth_documents` **absent from
production**. That is consistent with the December migrations being unapplied, which the
ledger confirms — but it also means the suites' "all 22 migrations apply" is a statement
about a fixture, not about a target.

**What remains, and why this is not a repo fix.** The structural problem is that the
migration history is not a faithful record of the schema. Resolving it means either
backfilling a migration for a table that already exists in production (which requires
marking it applied, or writing it idempotent — both are choices with real risk) or
establishing that the December tables were never intended. Neither is a repository edit, and
neither was performed.

Recording it here matters because "the database is deterministic" was true of the fixture
and misleading about production. That distinction is now explicit in
`database-and-migration-assessment.md` and the gap register (G-24, G-25).

## 4. What this does and does not change

**Changes.** The six production claims move from **UNVERIFIED** to **VERIFIED (2026-12-12)**.
The default-privilege residual moves from "expected, probably needs platform access" to
"proven unreachable by the executing role, with the exact SQL that would close it".

**Does not change.** Nothing in production was modified. The hardening migrations
`20261201000008`, `09` and `10` remain **unapplied**. G-01 remains a **P0 external
blocker** — no production backup has been taken or restored, and this session did not take
one, because doing so requires explicit authorisation that has not been given.

**Does not resolve.** Applying the migrations. That is a production mutation requiring
explicit owner approval, and the migration-ledger mismatch (V-5) still makes normal tooling
unsafe until the owner decides how to reconcile 9 mismatched versions.

## 5. Exact next authorised action

Unchanged from `deliverables/21` §5, now with verified starting state:

1. Owner authorises and takes a production backup; restores it into a disposable project;
   the restore is verified against the schema digests.
2. Owner resolves the ledger mismatch — decide whether the 9 production versions are
   recorded under different names, or whether the repo files must be renamed to match.
3. With (1) and (2) complete, apply `08`, then `09`, then `10`.
4. Run the verification queries in `deliverables/21` §7 **and** the `pg_default_acl` query
   in §2 above. Report actual output; do not treat "SQL succeeded" as verification.
5. Separately, obtain `supabase_admin` access to close §2.

Steps 1–5 all require owner authority. None was exercised here.
