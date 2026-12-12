# Backup and recovery report

## The headline, stated first

**A backup and restore mechanism exists, is encrypted, and is verified against synthetic
databases. No production backup has ever been created or restored.**

That gap (G-01 / D-05) is the only P0 in this assessment and it is **not** closed by this
work. It cannot be: no production credential exists in this environment, and restoring a
production database is outside the boundary of the mandate. Everything below is about what
_was_ verified, and it is labelled so that nobody mistakes mechanism verification for
recovery assurance.

## Verified facts

| Property                                                             | Result                                 | Verified by                       |
| -------------------------------------------------------------------- | -------------------------------------- | --------------------------------- |
| Logical export produces a restorable bundle                          | pass                                   | `test:backup:logical`             |
| Bundle is encrypted                                                  | pass                                   | `test:backup`                     |
| Plaintext fallback                                                   | **refused**                            | `test:backup`                     |
| Credentials written to logs                                          | **none**                               | `test:backup`                     |
| Restore refuses a bundle from the wrong environment                  | pass                                   | `test:backup`, `RESTORE_EXPECT_*` |
| Restore refuses a newer format version (rather than half-reading it) | pass                                   | `test:backup:scenarios`           |
| Restore refuses a bundle with tables but no row counts               | pass                                   | same                              |
| Failure scenarios covered                                            | **12**                                 | `test:backup:scenarios`           |
| Ownership restored correctly                                         | 43 of 43 relations owned by `postgres` | `test:backup:logical`             |
| Sequence ownership restored                                          | pass                                   | mutation guard 10                 |
| Grant capture complete across object types                           | pass                                   | mutation guard 8                  |
| Values with quotes, semicolons and unicode survive                   | pass                                   | `test:backup:scenarios`           |
| Retention policy                                                     | asserted                               | `test:backup`                     |
| Manifest and provenance                                              | asserted                               | `test:backup`                     |

### Real-cluster restore, actually executed (corrected 2026-12-12)

An earlier revision of this document implied the real-PostgreSQL integration test could not
run in this environment because `initdb` was absent. That was true of the surface state and
false as a conclusion: `pgserver` ships the real binaries, and with `PGBIN` pointed at them
both `test:backup:pg` and `test:backup:full` run to completion. They were executed, not
assumed, on 2026-12-12:

```
encrypted backup created + read-back verified
restored into a SECOND empty database
independent: tables 34=34, policies 34=34, indexes 82=82, functions 21=21
table name sets identical
row counts match: 4
tricky values intact (unicode ₦2,500,000, embedded quotes, multiline notes)
RLS: non-owner (authenticated) sees 0 rows; owner sees 4; anon sees 0
```

**The independent check is the substantive change.** The test previously trusted
`restore.mjs`'s own summary line — `tables: source=34 target=34` — which is a tool
reporting its own success. It now counts objects with `psql` directly against both
databases and, critically, compares the **sorted table-name set**, not only the count.

That distinction is not academic. Mutation test: renaming a single restored table
(`growth_prospects` → `growth_prospects_MUTANT`) passes every count-based check, including
`restore.mjs`'s own report, because the count is unchanged. Only the name-set comparison
catches it — and it does, with `TABLE NAME SET MISMATCH` and exit 1. A restore that
silently swapped one table for another would previously have been reported as a success.

Without `PGBIN` these suites still exit 42. That is a **skip**, recorded as a skip, and is
not counted as a pass anywhere in this report.

### The 12 failure scenarios

The suite asserts behaviour on the _bad_ paths, which is where a restore silently does the
wrong thing:

1. Missing bundle → refused, not treated as empty.
2. Duplicate entries → refused.
3. Unsafe paths in the archive → refused.
4. Inconsistent statement counts → refused.
5. Newer format version → refused, not half-read.
6. No row counts → cannot be verified, refused.
7. Wrong environment → refused.
8. Wrong project ref → refused.
9. Corrupt ciphertext → refused.
10. Wrong key → refused.
11. Truncated bundle → refused.
12. Quoted/semicolon/unicode values survive a round trip.

## The P0, in detail

**What is proven:** the pipeline can back up a database and restore it, with ownership,
grants and data intact, and it refuses twelve classes of bad input.

**What is not proven:** that a backup of the _actual production database_ works. The
differences that matter are exactly the ones synthetic data cannot reproduce:

- ~~Real data volume (millions of rows vs. a fixture).~~ **Corrected 2026-12-12:** this
  overstates the gap. Production was measured read-only and holds **4 enquiries, 318
  analytics-event rows, 0 rows in every GrowthOS table, 14 MB total**. Volume is not a
  blocker here; the 14 MB dump is seconds of work. The remaining differences that synthetic
  data genuinely cannot reproduce are schema drift and the real role set, below.
- Real schema drift, if production has diverged from the migrations.
- Real role set, if roles exist in production that the migrations do not create.
- Real storage/destination configuration and credentials.

A restore drill against production is the only way to close this. It requires:

1. Authorisation to connect to production (or a production copy).
2. Authorisation to restore into a non-production target.

Neither was granted, and requesting them is a human decision about the production boundary,
not an engineering step.

**Scope check, added 2026-12-12.** Calling this "the single most important open item" is
right about the _control gap_ and wrong about the _exposure_. With 4 customer enquiries in the
database, the data genuinely at risk is small and recoverable by hand, and a complete dump is
a 14 MB operation that takes seconds. The cost of closing this is authorisation, not effort or
capacity — which is an argument for closing it now, while a mistake costs four rows rather
than four thousand, rather than for treating it as a large piece of work to schedule later.
See `deliverables/production-reconciliation-2026-12-12/04-backup-dr-plan.md`.

### Why the mechanism is nonetheless worth trusting

Not out of optimism. Three reasons, each testable:

- The suite asserts on failure, not just success. A pipeline that only ever reports success
  is untrustworthy; this one has 12 tests that require it to refuse.
- Ownership and grants are verified by **post-condition** (is the relation owned by
  `postgres`?), not by whether a command returned without error. That distinction is what
  caught the swallowed-error defect (D-03).
- The grant capture was rewritten to use `aclexplode()`, because
  `information_schema.role_*_grants` is role-scoped and silently returns nothing for
  sequences and functions. A dump-vs-restore comparison cannot see that, since both sides
  are equally empty.

## Scheduling

`.github/workflows/backup.yml` exists but its schedule was **suspended by the owner on
2026-12-01**; it runs only on `workflow_dispatch`.

Consequence, stated plainly: **at the time of this assessment, no backup runs
automatically.** If the database were lost today, the most recent backup would be however
old the last manual dispatch is.

This is an owner decision, not a code defect, and it is recorded rather than reversed. The
recommendation is to re-enable the schedule once the destination and retention policy are
confirmed against the production project.

## Findings

| ID   | Finding                                                          | Class  | Status                                                                                    |
| ---- | ---------------------------------------------------------------- | ------ | ----------------------------------------------------------------------------------------- |
| B-01 | No production backup has ever been created and restored          | **P0** | **OPEN — externally blocked**                                                             |
| B-02 | Backup workflow is unscheduled                                   | P2     | **OWNER DECISION**, documented                                                            |
| B-03 | No evidence of the last successful production backup run         | P2     | **OPEN** — cannot be determined from the repository; needs the Supabase/Vercel dashboards |
| B-04 | Restore target assertions depend on correct configuration        | P2     | Mitigated: the restore _refuses_ on mismatch rather than trusting the operator            |
| B-05 | Retention is asserted but never exercised against real artifacts | P3     | **OPEN** — `BACKUP_RETENTION_APPLY` defaults to a dry run                                 |

## Recommended sequence to close B-01

1. Enable the schedule with `BACKUP_RETENTION_APPLY=false` and confirm a bundle is produced
   and stored.
2. Restore that bundle into a disposable database and compare table and row counts.
3. Only then set `BACKUP_RETENTION_APPLY=true`.
4. Record the run ID and the restore result in this document, replacing this section.

Steps 1–3 touch production data destinations and require approval.

## What is not claimed

- Not "recovery-ready". The pipeline is verified; recovery is not.
- Not "backups are running". They are not scheduled.
- No recovery-time or recovery-point objective has been established or measured.
