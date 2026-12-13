# Gate B — definition

**Date:** 2026-12-06 · **Status:** defined here for the first time.

## 1. What was wrong

`Gate A` is fully specified and executable: `scripts/backup/test/pg-dump-restore-gate.sh`, run as its
own CI job with a 57-check pass criterion and a hard `exit 42` when it cannot run.

`Gate B` was referenced **three times and defined zero times**:

| Location                           | Text                                                |
| ---------------------------------- | --------------------------------------------------- |
| `20-final-approval-package.md:1`   | title — "Gate A, Gate B, and the owner decision"    |
| `20-final-approval-package.md:222` | commit message — "Gate A: … and Gate B C1 decision" |
| `20-final-approval-package.md:229` | "Gate A + Gate B range: `b7a20d1..4d1b2f3`"         |

A reader meeting "Gate B" could not tell whether it was a test suite, a CI job, or a decision — and
"Gate A + Gate B range … verified green in CI" actively implies it was a CI job. It was not: there is
no `gate-b` job, script, or environment variable anywhere in the repository.

## 2. Determination

From the commit message that introduced the term — _"real pg_dump/pg_restore verification, and Gate B
C1 decision"_ — **Gate B is the C1 architectural decision**: the approval milestone for how the
C1 audit-trigger/actor-identity defect is to be resolved. It was never an executable check.

That reading is also the only one consistent with the corpus: the same document's Bucket 5 is the C1
decision, and C1 is the only item described as needing a discrete approval of that character.

**So: Gate B is a decision-package milestone, not a verification gate.** It is not a CI job, and it
must not be presented as one.

## 3. Gate B, defined

| Field                      | Definition                                                                                                                                                                                                                                                                                                                                                                        |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Name**                   | Gate B — C1 architectural approval                                                                                                                                                                                                                                                                                                                                                |
| **Type**                   | Decision milestone. **Not** executable; produces no pass/fail signal.                                                                                                                                                                                                                                                                                                             |
| **Owner**                  | Repository owner.                                                                                                                                                                                                                                                                                                                                                                 |
| **Maps to**                | Decision **D1** in `25-canonical-authorization-register.md`. Gate B _is_ D1; the two names refer to the same approval.                                                                                                                                                                                                                                                            |
| **Required evidence**      | (a) a written choice among the C1 options with the criteria scorecard — exists in `19-c1-architectural-decision.md`; (b) the chosen design specified as a migration, not prose — exists for Design B as `evidence/c1-verification-2026-12-06/c1-designs.mjs`; (c) isolated evidence that each of the three attribution layers fails when removed — exists, 9/9 on PostgreSQL 16.2 |
| **Acceptance criteria**    | The owner records which design is chosen and authorises its application. Applying it is then D1.                                                                                                                                                                                                                                                                                  |
| **Authorization boundary** | Gate B **authorises nothing by being "passed"**. It is a recorded decision. The production DDL that follows requires D1 authorization separately.                                                                                                                                                                                                                                 |
| **Current status**         | **OPEN.** Design B is recommended and specified but **not implemented**: `actor_kind` appears in no migration, script, `lib/`, `app/` or `components/` file.                                                                                                                                                                                                                      |

### Why not make it a CI job

Symmetry is not a reason. A "Gate B" CI job would have nothing to assert: the decision has no
mechanical outcome until a migration exists. Creating one would produce a green tick that means
nothing — exactly the vacuous-pass failure this review has already found twice (the `SKIPPED` mutation
guard, and the forged manifest). If a check is wanted once Design B is implemented, it belongs in the
existing suites as assertions on `actor_kind` and the check constraint, not as a new gate.

## 4. Reference corrections applied

| File                                  | Change                                                                                                                                                       |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `20-final-approval-package.md`        | Title and the "Gate A + Gate B … verified green in CI" line now state that Gate B is a decision milestone, not a CI result. Bucket 5 is labelled **Gate B**. |
| `26-gate-b-definition.md` (this file) | Additive definition; the authority for the term.                                                                                                             |

No CI job is added or removed.
