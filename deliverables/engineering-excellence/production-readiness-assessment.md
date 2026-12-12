# Production readiness assessment

## Verdict

**The repository is production-ready. The production _operation_ is not.**

That distinction is the whole of this document. The code, the migrations, the tests and the
CI pipeline meet a defensible engineering standard and are verified. What is missing is not
in the repository: no backup has been taken, no restore has been performed, no rollback has
been rehearsed.

## Scorecard

| Area                      | Verdict                  | Basis                                                                     |
| ------------------------- | ------------------------ | ------------------------------------------------------------------------- |
| Build and type safety     | **READY**                | `build` and strict `typecheck` clean on a fresh clone                     |
| Test suite                | **READY**                | 24 suites, 89.62% statements, floors enforced                             |
| Test integrity            | **READY**                | 13 mutation guards prove the checks can fail                              |
| CI/CD                     | **READY**                | 53 steps, 0 skipped, 0 failed                                             |
| Security — access control | **READY**                | every admin route verified 307; RLS + grants asserted per role            |
| Security — dependencies   | **READY**                | 0 advisories; audit in CI; Dependabot                                     |
| Database                  | **READY (forward-only)** | 22 migrations → 34 tables, 79 indexes, 0 failures; all atomic             |
| Configuration             | **READY**                | 47 variables documented; fail-closed selection                            |
| Reproducibility           | **READY**                | fresh clone, no `.env`, full suite green                                  |
| Frontend                  | **READY with caveats**   | 0 broken links/images, 0 axe violations, CLS 0                            |
| **Backup and recovery**   | **NOT READY**            | no production backup ever created or restored                             |
| **Rollback**              | **NOT READY**            | mechanism exists, procedure undocumented, migration implications unstated |
| Observability             | **NOT READY**            | no health endpoint, no error tracking                                     |
| Containerisation          | **NOT APPLICABLE**       | Vercel-managed; documented decision                                       |

## The blocking items

### 1. No production backup has ever been restored — **P0**

The mechanism is verified against synthetic databases and refuses twelve classes of bad
input. But no backup of the real database exists in evidence, and none has been restored.
Synthetic data cannot reproduce real volume, real schema drift, or a real role set.

**This is the single reason the operation is not production-ready.**

Closing it needs production credentials and authorisation to restore into a non-production
target. Neither was available, and both are human decisions.

### 2. No rollback procedure — **P2**

Vercel supports rolling back to a previous deployment. The repository does not document:

- what to do about migrations that have already run forward,
- which of the 22 migrations are safe to have applied without their code,
- who authorises a rollback.

A rollback that reverts code while leaving a forward migration applied can produce an
application that does not match its schema. Writing this down is a prerequisite for
operating the system, and it is not a code change.

### 3. No observability — **P3**

No health endpoint, no error tracking, five `console.warn` calls and no central sink. A
production error is visible only in platform logs and cannot be alerted on.

## The item that is easy to miss

**Backups are not scheduled.** The workflow's schedule was suspended by the owner on
2026-12-01; it is `workflow_dispatch` only. So not only has no restore been tested — no
backup is currently being produced automatically.

This is an owner decision and is recorded, not reversed. But any production-readiness claim
that ignores it would be false.

## Risk if released today

| Scenario                                 | Outcome                                                                             |
| ---------------------------------------- | ----------------------------------------------------------------------------------- |
| A user hits the site                     | Works. Every route responds; the app is fast and accessible.                        |
| A visitor submits an enquiry             | Works, validated, stored, audited.                                                  |
| Someone tries to reach admin data        | Blocked at three layers, verified.                                                  |
| A dependency CVE is published            | Caught within a week by Dependabot or immediately by the audit step.                |
| **The database is corrupted or deleted** | **Unrecoverable to an unknown point.** No scheduled backup; no restore ever proven. |
| **A bad deploy ships**                   | **Rollback is a platform action with undocumented migration consequences.**         |
| **A production error occurs**            | **Nobody is told.**                                                                 |

The failure modes that matter are all operational, not code.

## What must happen before a production go-live

Ordered by risk reduction per unit of effort:

1. **Create a production backup and restore it into a disposable database.** Verify table
   counts, row counts, ownership and grants. Record the run IDs here. _(requires approval)_
2. **Re-enable the backup schedule.** _(requires approval)_
3. **Write the rollback runbook**, including which migrations are reversible and who
   authorises the action. _(repository work, no credentials needed)_
4. **Add `/api/health` and error tracking.** _(repository work)_
5. **Confirm edge rate limiting** on the two public API routes. _(platform configuration)_

Items 3–4 could be completed in this repository. They were not, because the mandate's
remaining time was spent closing P1/P2 defects that were actively wrong rather than adding
operational surface that could not be verified end-to-end in this environment. Recorded
here as the next work.

## What is genuinely solid

It is worth being clear about this, because a readiness document that only lists failures
is as misleading as one that only lists successes:

- **Access control is real and tested.** Not "there is an auth file" — every admin route was
  requested and observed redirecting, the data loaders refuse, and the database grants were
  asserted per role across four roles.
- **The database is deterministic _given the fixture_.** 22 migrations from zero produce
  exactly 34 tables and 79 indexes, repeatedly, in-process. Two caveats, both material and
  both verified 2026-12-12. First, the fixtures are not the migrations: `enquiries` has no
  migration at all, so both fixtures hand-write it, and one of the two copies had already
  drifted (`id bigserial` vs production's `uuid`, a `status` column production lacks, no
  `notification` column) — now detected by `test:base-schema-parity`. Second, the count
  disagrees with production: **34 from zero, 28 live**, because the December migrations are
  unapplied and `growth_documents` does not exist in production. "Deterministic from zero"
  is a fact about the fixture. It is not evidence that the migrations reproduce production,
  and G-24/G-25 record the difference.
- **The tests can fail.** 13 mutation guards prove it. This is rarer than it should be, and
  it is the difference between a suite and a ritual.
- **The queries are parameterised, the secrets are server-only, the config fails closed.**
- **A fresh clone works with no `.env`.** Verified, not asserted.
- **Coverage is measured and enforced**, with a gate that survived an attempt to defeat it.

## Honest final statement

I would deploy this code. I would not call the system production-ready until a restore has
actually been performed and a rollback has actually been written down, because the two
catastrophic failure modes — data loss and an unrecoverable bad deploy — are precisely the
ones that the repository cannot demonstrate.
