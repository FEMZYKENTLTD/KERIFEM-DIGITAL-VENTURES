# Database and migration assessment

## Verified facts

All figures from a full replay of the migration set against a disposable in-process
database, starting from zero.

| Fact                              | Value        | Command                       |
| --------------------------------- | ------------ | ----------------------------- |
| Migrations                        | **21**       | `npm run test:migrations`     |
| Public tables created             | **35**       | same                          |
| Indexes                           | **79**       | same                          |
| Failures applying from zero       | **0**        | same                          |
| Tables with RLS enabled           | 28           | same                          |
| Policies                          | 23           | `git grep -c "create policy"` |
| `SECURITY DEFINER` functions      | 20           | same                          |
| …with pinned `search_path`        | **20 of 20** | same                          |
| `anon` table grants in `public`   | **0**        | same                          |
| `anon` DML on any public relation | **0 of 34**  | same                          |
| Re-runnable migrations            | **11 of 21** | `npm run test:rerun-audit`    |

### Verified security invariants

Replayed and asserted, from the run log:

```
PASS all 21 migrations apply on a fresh database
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

11 of 21 migrations can be applied twice. 10 cannot:

| Count | SQLSTATE | Meaning                        | Consequence                                    |
| ----- | -------- | ------------------------------ | ---------------------------------------------- |
| 6     | `42P07`  | `relation already exists`      | `create table` / `create view` without a guard |
| 2     | `42710`  | `policy already exists`        | `create policy` without a guard                |
| 1     | `42723`  | `function already exists`      | `create function` without `or replace`         |
| 1     | —        | cascaded from an earlier error | —                                              |

Split by transaction safety:

- **8 non-atomic** — the statements are not wrapped in an explicit transaction, so a
  partial application is possible if one fails midway.
- **2 atomic but not repeatable** — wrapped in `begin/commit`, so they fail cleanly rather
  than half-applying.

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

| ID   | Finding                                                     | Class  | Status                                                                                            |
| ---- | ----------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------- |
| D-01 | 10 of 21 migrations are not re-runnable                     | P2     | **ACCEPTED**, documented per migration                                                            |
| D-02 | 8 migrations are not wrapped in an explicit transaction     | P3     | **OPEN — recommendation**                                                                         |
| D-03 | Ownership post-condition was not asserted per relation      | P1     | **FIXED**                                                                                         |
| D-04 | Grant capture missed non-table object types                 | P1     | **FIXED**                                                                                         |
| D-05 | No production database has ever been restored from a backup | **P0** | **OPEN — externally blocked**, see `backup-and-recovery-report.md`                                |
| D-06 | RLS policy _correctness_ is not proven, only conformance    | P3     | **OPEN** — the matrix proves the database matches the migrations, not that the policies are right |

## What is not claimed

- No claim that the RLS policies express the correct business rules. They are asserted to
  match their definitions; whether those definitions are right needs a human review of the
  access model, which was not performed.
- No performance testing of queries or indexes. Index count (79) is not index quality.
- No production database was contacted, read or written at any point.
