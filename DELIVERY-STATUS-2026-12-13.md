# Production reconciliation — priorities 3–8: decision package

**Date:** 2026-12-13
**Branch:** `arena/cb1c55ce-kerifem-digital-ventures` (PR #37, open, draft — not merged, not deployed)
**Base:** `b5e9ed0` → **`1fb3c33`**, 7 commits

---

## Read this first

> **Repository: READY.**
> **Production operation: NOT READY.**

The repository work requested in priorities 3–8 is **complete**. Every gap that could be
resolved without writing to production has been resolved, and each fix is defended by a test
that has been mutated to prove it can fail. Nothing was applied to production. Nothing is
being called complete, enterprise-grade, or production-ready.

**What is not done is not undone — it is blocked on you.** Section 4 lists the five decisions
that only an owner can make. They are not implementation gaps.

---

## 1. What was wrong, in one paragraph

`public.enquiries` existed in production with no migration in this repository, and it was
**defined in four different places** — a loose SQL file, two inline stubs in test fixtures, and
one backup fixture that happened to recreate it. They disagreed with each other. A fresh
reconstruction of the database from this repository therefore could not build the enquiry
layer at all. **The missing migration was a symptom; the four divergent definitions were the
disease.**

---

## 2. What is now true (and how it is proven)

| Claim                                                                                                                      | Class                                     |
| -------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| The migration chain reconstructs all **28** production tables with **0 missing**                                           | VERIFIED IN ISOLATED TEST                 |
| `enquiries` reproduces production **column by column**, not by count                                                       | VERIFIED IN ISOLATED TEST                 |
| There is **exactly one** definition of `enquiries` in 271 files, enforced by a test                                        | VERIFIED IN ISOLATED TEST                 |
| The new baseline is a **no-op against production** — every statement guarded, nothing destructive, cannot touch the ledger | VERIFIED IN ISOLATED TEST                 |
| The five production-only ledger entries are **cumulative**, and only the last `enquiry_metrics()` body is correct          | VERIFIED LIVE                             |
| Every loose SQL file is classified and none is authoritative; a new unclassified one fails the build                       | VERIFIED IN ISOLATED TEST                 |
| No future migration can reintroduce an anon `TRUNCATE`/`ALL` grant or an unpinned `SECURITY DEFINER`                       | VERIFIED IN ISOLATED TEST                 |
| The threat model's four severities are distinct and independently re-verified                                              | VERIFIED LIVE + VERIFIED IN ISOLATED TEST |
| An isolated restore completes end-to-end in **~1.8 s** (p50)                                                               | VERIFIED IN ISOLATED TEST                 |
| **15/15** database and verification suites pass                                                                            | VERIFIED IN ISOLATED TEST                 |

### The five ledger entries, resolved

They are **cumulative**, not independent. Each extends what the previous one created, and
three of them contain superseded versions of `enquiry_metrics()`:

| Version          | Effect                                                |
| ---------------- | ----------------------------------------------------- |
| `20261121150119` | creates the table, index, RLS, service_role grants    |
| `20261121174336` | `grant delete`; `enquiry_metrics()` v1 (UTC)          |
| `20261122135550` | widens CHECK; adds 2 columns                          |
| `20261123055948` | adds 2 columns + 2 indexes; metrics v2 (UTC)          |
| `20261123060651` | **final** metrics: Africa/Lagos + `orders` + `months` |

Replaying them would re-run `create table` on a live table and rebuild two obsolete function
bodies. A **baseline** states their net result instead: `if not exists` throughout,
constraints inside `DO` blocks, no `drop`/`truncate`/type change. Their verbatim SQL is
preserved in `docs/.../evidence/production-only-entries-2026-12-12.json`.

---

## 3. What the work found that was not asked for

Three genuine discoveries. Two are problems I did not create and did not fix.

### 3.1 The security threat model was overstated in two places and understated in one

Four findings had been merged into a general "anon exposure". They are separate:

| #     | Finding                                               | Reachable by `anon` today?                                                                | Severity       |
| ----- | ----------------------------------------------------- | ----------------------------------------------------------------------------------------- | -------------- |
| a     | `arwdDxtm` on 15 tables                               | **No** — RLS on, **zero** policies admit anon, anon is `NOLOGIN`, no `CREATE` on `public` | latent hygiene |
| b     | `postgres` default privileges                         | only via future object creation                                                           | MEDIUM         |
| c     | `supabase_admin` defaults (3 rows in `public`)        | **No** — no creation route exists                                                         | LOW, latent    |
| d     | anon route to (c)                                     | **no such route found** — enumerated and absent                                           | —              |
| **e** | **`anon` EXECUTE on unpinned `purge_site_analytics`** | **YES**                                                                                   | **MEDIUM**     |

**(e) is the one that actually matters and it had been buried under (a).** It is
`SECURITY DEFINER`, owned by `postgres`, `search_path` redirectable, and it is the _only_
anon-executable definer in `public`. It needs no table grant and no policy — RLS does not
stand in front of it. **Remediation order is therefore `08` → `09` → `10`, not `09` first.**
`test:threat-model-facts` now re-asserts all five premises so the document cannot silently
drift.

### 3.2 The logical backup restores structure but not data — 27 of 28 tables

`data-export.sql` names `public.enquiries` and nothing else. On a replica seeded to
production's volume: **28 tables in schema, 1 covered, 322 rows in source, 318 not restored.**
Production really does hold 318 analytics rows against 4 enquiries, so this is not contrived.

**Why nobody noticed:** `verify-restore.mjs` checks the restore's row counts against the
_bundle's own manifest_ — which is derived from the same one-table export. The manifest agrees
with itself. A test that validates a restore against the backup's description of itself cannot
find a missing table.

`backup.mjs` (the `pg_dump` production path) is **not** affected. The logical path is, and its
own header already called itself "unsuitable as the sole recovery point" — this is the first
measurement of what that means. **Not fixed:** changing recovery tooling needs review. See
decision D3.

### 3.3 A restore target must already be a Supabase project

`restore.mjs` runs `pg_restore --schema=public --no-owner` and assumes the target owns the
`auth`/`storage` schemas and the `postgres`/`anon`/`authenticated`/`service_role` roles. That
was undocumented and untested. Restoring into a bare cluster does not fail loudly — the
replayer records 100+ skips and continues. The precondition is now `CLUSTER_FLOOR` in
`scripts/backup/lib/shaped-db.mjs`, exercised by the drill and written as an operator checklist.

---

## 4. Decisions that require you

Nothing below may be done by me. Each has a recommendation and a risk.

### D1 — Apply the baseline migration to production?

**Recommendation: not yet, and understand what it does and does not do.**

It is a **no-op for the schema** and it **does not reconcile the ledger**. Applying it adds a
sixth ledger entry; the five orphan entries remain. If the goal is a clean ledger, this is not
the tool and `supabase migration repair` is the tool — which I have **not** run and do not
recommend running until D2 is resolved.

- Risk of applying: low (guarded, idempotent), but it is still a production write.
- Risk of not applying: none to production. The repository is correct either way.

### D2 — `MIGRATIONS_FAILED`

**Recommendation: leave it.** It is an unexplained control-plane status, not a confirmed
database failure. The timestamp has never been recomputed, production is `ACTIVE_HEALTHY` on PG
17.12, and every consistency probe came back clean. **Do not run `supabase migration repair`**
until branch logs or equivalent authoritative evidence exist. I could not obtain them.

### D3 — Fix the one-table data export?

**Recommendation: yes, before any reliance on the logical backup path.**

`data-export.sql` should enumerate `public` tables from `pg_catalog` rather than naming one.
Contained change: one SQL file plus the replayer's table list. I did not make it because it
changes backup behaviour and that is outside a repository-tidying brief. Until it is fixed,
the logical path is **schema** recovery evidence and not data recovery.

### D4 — Execute the security remediation (`08` → `09` → `10`)

**Recommendation: `08` first.** It closes the only capability an unauthenticated caller can
actually reach. Still **BLOCKED on the step-0 backup**, which is blocked on you — no production
backup may be taken without authorisation.

### D5 — RPO / RTO

**Recommendation: keep ≤ 24 h RPO and ≤ 4 h RTO as planning figures.**

The drill replaces "no restore has ever been timed" with a measured **lower bound** (~1.8 s) on
the mechanical part. It is **not** a production RTO: provisioning, credentials, transfer and
client repointing dominate a real restore and none of that is measured. The figures remain
subject to your approval.

---

## 5. Known defects left open, stated plainly

| #   | Defect                                                                                       | Severity   | Status                                                                  |
| --- | -------------------------------------------------------------------------------------------- | ---------- | ----------------------------------------------------------------------- |
| 1   | A plain `grant … to anon` (non-destructive) on a new table is caught by **no** guard         | MEDIUM     | open — `privilege-regression` deliberately scopes to destructive grants |
| 2   | The replay cannot prove ACL **identicality** (`web_user` vs `postgres` owner; no `MAINTAIN`) | LOW-MEDIUM | open — asserted as a known deviation, not hidden                        |
| 3   | `test:dr-drill` exits non-zero by design and is therefore **not in CI**                      | MEDIUM     | open — promote after D3                                                 |
| 4   | Logical backup covers 1 of 28 tables' rows                                                   | **HIGH**   | open — D3                                                               |
| 5   | `schema-inventory`'s ambiguity ratchet was **raised** 6 → 9                                  | LOW        | recorded with reason                                                    |
| 6   | Seven pre-existing scripts absent from `verify.yml` were not investigated                    | UNKNOWN    | out of scope                                                            |

---

## 6. Verification summary

```
test:migrations                    PASS  23 migrations, 35 tables, 0 failures
test:production-fidelity           PASS  6/6   — reproduces live production state
test:baseline-fidelity              PASS  12/12 — replay matches production truth, by NAME
test:base-schema-single-source     PASS  6/6   — exactly one definition in 271 files
test:privilege-regression          PASS  7/7   — mutation-tested
test:loose-sql-provenance          PASS  9/9   — mutation-tested
test:threat-model-facts            PASS  10/10 — 3 negative controls
test:security-remediation          PASS  15/15
test:default-privilege-owners      PASS  4/4
test:schema-inventory              PASS  5/5
verify:package                     PASS  18/18
verify:ledger-sql                  PASS  9/9
verify:extension-schema            PASS  4/4
test:coverage-gate                 PASS  7/7
test:backup                        PASS
test:dr-drill                      FAILS BY DESIGN — logical export covers 1 of 28 tables
```

Lint and format clean. The full adversarial review, including the mutations that **survived**,
is in `10-adversarial-review.md`. It is written against the work, not for it.

---

## 7. Documents

| File                                               | Contents                                                                                                       |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `08-migration-reconciliation.md`                   | Priority 3 in full: the four definitions, why a baseline beats replay, what applying it would and would not do |
| `09-backup-dr-evidence.md`                         | Priority 7: measured restore timings, and the two gaps the drill exposed                                       |
| `10-adversarial-review.md`                         | Priority 8: mutation results, **surviving mutations**, failed tests and what they meant                        |
| `02-security-remediation-matrix.md` §6             | The corrected four-severity threat model                                                                       |
| `evidence/production-only-entries-2026-12-12.json` | The five ledger entries' SQL, verbatim, read-only                                                              |
| `evidence/production-provenance-2026-12-12.json`   | Per-file classification of all loose SQL                                                                       |

---

## 8. Execution boundary — what was and was not touched

- **Production:** read-only `SELECT` queries only. No migration, grant, DDL, DML, backup,
  credential change or ledger modification.
- **Repository:** 7 commits on the current branch. PR #37 remains **open and draft**; nothing
  merged, nothing deployed.
- **Remote history:** preserved; no force-push, no rebase.

Standing verdict, unchanged: **repository READY, production operation NOT READY.**
