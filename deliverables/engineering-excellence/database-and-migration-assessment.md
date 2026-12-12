# Database and migration assessment

## Verified facts

All figures from a full replay of the migration set against a disposable in-process
database, starting from zero.

| Fact                              | Value        | Command                            |
| --------------------------------- | ------------ | ---------------------------------- |
| Migrations                        | **21**       | `npm run test:migrations`          |
| Public tables created             | **35**       | same                               |
| Indexes                           | **79**       | same                               |
| Failures applying from zero       | **0**        | same                               |
| Tables with RLS enabled           | 28           | same                               |
| Policies                          | 23           | `git grep -c "create policy"`      |
| `SECURITY DEFINER` functions      | 20           | same                               |
| …with pinned `search_path`        | **20 of 20** | same                               |
| `anon` table grants in `public`   | **0**        | same                               |
| `anon` DML on any public relation | **0 of 34**  | same                               |
| Re-runnable migrations            | **12 of 22** | `npm run test:rerun-audit`         |
| Non-atomic migrations             | **0 of 22**  | `npm run test:migration-atomicity` |

### Verified security invariants

Replayed and asserted, from the run log:

```
PASS all 22 migrations apply on a fresh database
PASS anon cannot execute purge_site_analytics
PASS authenticated cannot execute purge_site_analytics
PASS service_role can still execute purge_site_analytics
PASS purge_site_analytics pins search_path — search_path=""
PASS anon holds no table privileges in public — 0 grants
PASS anon holds no DML on any public relation — 0/34 relations
PASS anon holds no TRUNCATE on any public relation — 0/34
```

Every one of these assertions is backed by a mutation guard that proves it can fail. An
assertion that cannot fail is a comment.

## Migration re-runnability — the honest picture

**Updated 2026-12-12 after remediation.** The dangerous class is now empty.

12 of 22 migrations can be applied twice. 10 cannot, and all 10 fail cleanly:

| Count | SQLSTATE | Meaning                        | Consequence                                    |
| ----- | -------- | ------------------------------ | ---------------------------------------------- |
| 6     | `42P07`  | `relation already exists`      | `create table` / `create view` without a guard |
| 2     | `42710`  | `policy already exists`        | `create policy` without a guard                |
| 1     | `42723`  | `function already exists`      | `create function` without `or replace`         |
| 1     | —        | cascaded from an earlier error | —                                              |

Split by transaction safety:

- **0 non-atomic** — down from 8. A migration that fails part-way now rolls back instead
  of leaving objects behind.
- **10 atomic but not repeatable** — up from 2. This is the correct direction: these were
  the 8 dangerous ones, and wrapping them moved them into the benign class. The audit's
  "re-runnable" count rising from 11 to 12 reflects the one added migration
  (`20261201000010_default_privilege_hardening`), not a change to the other ten.

The distinction that matters, and that the earlier version of this document blurred: a
migration that fails because it already ran is **normal**. A migration that fails _and
leaves a half-built schema behind_ is the defect. Those were being reported as one
category.

### The partial-application defect, and its fix

Measured, not assumed. An unwrapped migration fed through `exec` statement-by-statement
and failed at statement 3 raised the public relation count from 1 to 2 — the debris is
real and it is what makes a retry fail for a _different_ reason than the first attempt,
which is the condition that turns a retry into a manual repair.

All 10 previously-unwrapped migrations now carry `begin; ... commit;`. Verified
behaviour-preserving: the schema fingerprint (relations, columns, indexes, policies,
functions) is byte-identical before and after the change —
`0bd2fe534accb48b5c9a40485f03ba0f8adc6c981c9fcecc060c4f7695f14994` — at 122 relations,
304 columns, 79 indexes, 34 policies, 20 functions.

`npm run test:migration-atomicity` now asserts five properties: no migration can leave a
partially applied schema (the mutant that removes one wrapper fails it), a transaction
rolls back completely, every migration is wrapped, no migration uses a statement that
cannot run in a transaction, and the schema from zero still matches. The first of those
replaces the earlier test that _demonstrated_ the hazard; once fixed, a demonstration that
no longer reproduces is a liability, so it became a regression guard.

### Why this is not simply "fixed"

The obvious move is to make every migration idempotent: `create table if not exists`,
`drop policy if exists` before `create policy`, `create or replace function`. **That was
deliberately not done**, for a reason that matters:

`create table if not exists` on a table whose definition has changed **silently leaves the
old definition in place**. A migration that appears to succeed while doing nothing is
worse than one that fails loudly. The current behaviour — a second application fails with a
clear SQLSTATE — is a _safe_ failure.

The correct remediation is not idempotent guards on historical migrations. It is:

1. Forward-only remediation migrations for anything that needs changing now.
2. A test that a fresh database reaches the expected state (which exists: 21 → 35 → 79).
3. A documented rule that new migrations wrap DDL in an explicit transaction.

So G-09 is recorded as **ACCEPTED (documented)** rather than fixed. Each of the 10 is
individually identified by file, SQLSTATE and message, so a future maintainer can see
exactly which ones and why, rather than discovering it during an incident.

### The non-atomic migrations are the real residual risk

An unwrapped migration that fails halfway leaves a partially applied schema. The two
atomic-but-not-repeatable migrations fail safely by comparison. **Recommendation:** wrap
remaining DDL migrations in explicit transactions. This is a P3 correctness improvement,
not a P1, because the failure mode requires an error mid-migration, and migrations run
only against fresh databases in CI and forward in production.

## Ownership and grants

This area held the most serious defect in the repository, and it was subtle.

### The defect

`shaped-db.mjs` caught errors during ownership transfer and continued. A restore that left
relations owned by the wrong role still reported success. The test suite agreed with the
broken state.

Why it is subtle: the _privileges_ were correct, because the owner holds them implicitly
through a different mechanism, and the grant comparison saw matching ACLs. Only a direct
post-condition — "is this relation owned by `postgres`?" — can see it.

### The fix

- Errors are surfaced instead of swallowed.
- The verification asserts ownership **per relation**: 43 of 43 owned by `postgres`.
- `reassign owned by X to Y` was replaced with per-relation transfer, because `reassign`
  fails atomically and leaves everything unchanged on a single error.
- A mutation guard proves the fixture now fails if ownership transfer does not take effect.

### Grant capture

`information_schema.role_table_grants` only reports privileges granted by or to the
**current** role, and returns nothing for sequences, functions and schemas. A dump-vs-restore
comparison cannot detect that, because both sides are equally empty. The capture now uses
`aclexplode()` and explicitly covers tables, sequences, functions and schema privileges,
with a coverage predicate that a mutation guard mutates to prove it is load-bearing.

## Findings

| ID   | Finding                                                                                     | Class  | Status                                                                                                 |
| ---- | ------------------------------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------ |
| D-01 | 10 of 22 migrations are not re-runnable (atomic, fail cleanly)                              | P2     | **ACCEPTED** — forward-only by design; all 10 now roll back cleanly                                    |
| D-19 | 8 migrations could leave partial schema on failure                                          | P1     | **FIXED** — all wrapped in a transaction, `test:migration-atomicity` 5/5, schema fingerprint unchanged |
| D-20 | No migration altered default privileges, so the next table would be world-destructive again | P1     | **FIXED** — `20261201000010_default_privilege_hardening`, mutation-tested                              |
| D-02 | 8 migrations are not wrapped in an explicit transaction                                     | P3     | **OPEN — recommendation**                                                                              |
| D-03 | Ownership post-condition was not asserted per relation                                      | P1     | **FIXED**                                                                                              |
| D-04 | Grant capture missed non-table object types                                                 | P1     | **FIXED**                                                                                              |
| D-05 | No production database has ever been restored from a backup                                 | **P0** | **OPEN — externally blocked**, see `backup-and-recovery-report.md`                                     |
| D-06 | RLS policy _correctness_ is not proven, only conformance                                    | P3     | **OPEN** — the matrix proves the database matches the migrations, not that the policies are right      |

## What is not claimed

- No claim that the RLS policies express the correct business rules. They are asserted to
  match their definitions; whether those definitions are right needs a human review of the
  access model, which was not performed.
- No performance testing of queries or indexes. Index count (79) is not index quality.
- No production database was contacted, read or written at any point.
