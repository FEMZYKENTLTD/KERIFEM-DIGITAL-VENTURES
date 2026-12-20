# Canonical authorization register

**Status:** authoritative for every decision identifier in this repository.
**Effective:** `1d2cd1e` onward. **Supersedes:** all earlier `D`-numbering (see §3).

This document is not itself an approval. The latest owner instruction explicitly says D1–D8 remain
unauthorized; it supersedes any earlier repository text that described them as authorized or D7 as
ratified. Design review, owner authorization, and execution are separate states. The register tracks
them separately: a local test is not production execution, and no action is authorized merely by
being listed here.

---

## 1. The problem this document fixes

Six mutually incompatible `D`-numbering schemes existed across the corpus. The identifiers were not
merely inconsistent — they were **operationally unsafe**, because "approve D7" resolved to two
different actions depending on which document the reader had open:

| Scheme | Where                                     | What `D7` meant there              |
| ------ | ----------------------------------------- | ---------------------------------- |
| A      | `12-final-approval-package.md`            | Re-baseline onto a new project     |
| B      | `15-final-approval-recommendation.md`     | Renumber repository migrations     |
| C      | `20-final-approval-package.md` (Bucket 7) | _(does not define D7)_             |
| D      | `21-verification-phase-3-approval.md`     | Ratify the restore paths           |
| E      | `23-final-merge-readiness-review.md`      | Ratify the restore paths (interim) |
| F      | `24-final-approval-report.md`             | Ratify the restore paths           |

Two further collisions made this worse: `D1` meant _"fix C1"_ in A and B but _"apply the C1
migration"_ in C and D — a design decision versus production DDL; and `D9` existed **only as a
reference** (`17-b1-b4-remediation.md`, `18-final-closure.md`) with its defining table having been
superseded, so two documents enforced a condition that no document currently stated.

Separately, `docs/backup-acceptance-2026-12-01.md` (D1–D5) and
`deliverables/23-forensic-quality-audit-2026-12-11.md` (D1–D10) use `D`-numbers for **acceptance
criteria and quality findings**, which are not decisions and require no authorization. Those are
outside this register by design and are marked as such rather than renumbered.

---

## 2. The canonical register

**D1–D8 are decisions that require explicit owner authorization.** Per the latest owner instruction,
**none is authorized**; any prior document that said otherwise is superseded. The individual
proposed decisions and execution states are recorded separately below. D6 (merge) and D8 (migration
application) relate to repository/production state, while the others are production or governance
acts. The authorization column records the current owner instruction; the execution column reports
verified work. A local test is not production execution, and Design B review is not authorization.

| Identifier | Canonical meaning                                                                  | Required authorization                                   | Owner            | Evidence that would close it                                                                              | Current design / authorization status                  | Execution status                                                                                            |
| ---------- | ---------------------------------------------------------------------------------- | -------------------------------------------------------- | ---------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| **D1**     | Apply the C1 migration (Design B: `actor_kind`)                                    | Owner design approval, then production DDL               | Repository owner | Migration applied in a disposable project; C1 evidence green; `service_role` grantless on the four tables | **NOT AUTHORIZED**; Design B remains a technical draft | Disposable local Supabase-shaped PG 17.12 test: **40/40** assertions pass; production migration not applied |
| **D2**     | Provision `growth_maintenance` credentials                                         | Owner approval; credential creation                      | Repository owner | Role has scoped grants, no `BYPASSRLS`; connection test in disposable project                             | **NOT AUTHORIZED**                                     | No production login or secret provisioned                                                                   |
| **D3**     | Disposable Supabase project: real backup → restore drill                           | Owner approval; creates and destroys a project           | Repository owner | A drill log from a real Supabase project, not a local cluster; `auth` placeholder procedure followed      | **NOT AUTHORIZED**                                     | No hosted disposable project or real Supabase backup/restore drill                                          |
| **D4**     | Rotate the legacy `service_role` key                                               | Owner approval; production credential change             | Repository owner | Rotation executed and recorded outside this repository                                                    | **NOT AUTHORIZED**                                     | Key not rotated                                                                                             |
| **D5**     | First off-site production backup                                                   | Owner approval; production read + write to a destination | Repository owner | A `.kern` artifact with verified SHA-256 and a read-back, from production                                 | **NOT AUTHORIZED**                                     | Backup not taken; destination setup not verified                                                            |
| **D6**     | Merge PR #37 and end DRAFT                                                         | Owner approval                                           | Repository owner | PR merged; branch protection satisfied                                                                    | **NOT AUTHORIZED**                                     | Last observed OPEN + DRAFT; not merged                                                                      |
| **D7**     | Ratify Path A (`pg_dump`) as canonical recovery, Path B as verification instrument | Owner decision; governance only, no code change          | Repository owner | A one-line ratification recorded; no implementation deleted or disabled either way                        | **NOT AUTHORIZED**                                     | No D7 ratification; both implementations remain present; no implementation changed                          |
| **D8**     | Apply the ten unapplied migrations                                                 | Owner approval; production DDL                           | Repository owner | Ordered application verified in a disposable project first                                                | **NOT AUTHORIZED**                                     | Ten unapplied migrations not applied                                                                        |

D1's local test scope and 40/40 result are recorded in
`evidence/c1-verification-2026-12-06/c1-applied-migration-results.md`. This does not constitute
production execution or the separate hosted Supabase D3 drill.

### Explicitly out of scope, and never to be re-granted

| Item                                                                                                     | Reason                                                                                                                              |
| -------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Any `service_role` privilege on `growth_prospects`, `growth_evidence`, `growth_tasks`, `growth_activity` | Deliberately revoked in `20261123040000_growthos_restrict_service_role.sql`. Restoring it is not a remediation; it is a regression. |
| `migration repair`                                                                                       | Marks unverified statements as applied. Irreversible. Not authorised under any identifier.                                          |
| Re-baselining onto a new project                                                                         | Superseded scope; not a decision this register authorises.                                                                          |

---

## 3. Supersession map

Every document that previously defined a `D`-register, and what it now says.

| Document                                               | Was                                       | Now                                                                                                            |
| ------------------------------------------------------ | ----------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `12-final-approval-package.md`                         | Scheme A (D1–D8)                          | **Superseded.** Historic record only; banner added. Its D-numbering is not current authority.                  |
| `15-final-approval-recommendation.md`                  | Scheme B (D1–D9)                          | **Superseded.** Historic record only; banner added.                                                            |
| `20-final-approval-package.md`                         | Scheme C (D1–D5)                          | **Superseded as a register**; its D1–D5 meanings matched the canonical ones, and its Bucket 7 now points here. |
| `21-verification-phase-3-approval.md`                  | Scheme D (D1–D6)                          | **Superseded.** Banner added; D1–D5 match canonical, D6 re-read as D6 = merge (unchanged meaning).             |
| `22-restore-path-architecture.md`                      | Referenced D7 = restore-path ratification | **Updated** — Path A is a technical recommendation only; D7 remains unauthorized                               |
| `23-final-merge-readiness-review.md`                   | Interim scheme E, corrected to D1–D8      | **Consistent with canonical**                                                                                  |
| `24-final-approval-report.md`                          | Scheme F, published a D1–D8 register      | **Superseded by this document**; banner added                                                                  |
| `17-b1-b4-remediation.md`                              | Referenced undefined `D9`                 | Reference replaced with the actual condition (see §4)                                                          |
| `18-final-closure.md`                                  | Referenced undefined `D9`                 | Reference replaced with the actual condition (see §4)                                                          |
| `docs/backup-acceptance-2026-12-01.md`                 | `D1–D5` = acceptance criteria             | **Not a decision register**; marked as acceptance criteria, no authorization implied                           |
| `deliverables/23-forensic-quality-audit-2026-12-11.md` | `D1–D10` = quality criteria               | **Not a decision register**; marked as audit criteria                                                          |

---

## 4. The orphaned `D9`

`17-b1-b4-remediation.md` and `18-final-closure.md` both enforced a "do not merge yet" condition by
citing **D9**, whose defining table lived in `15-final-approval-recommendation.md`. That table was
itself superseded, leaving the condition defined nowhere — an unanchored blocker.

The condition those documents actually meant is stated here as a **merge gate**, not an
authorization:

> **Merge gate M-1.** Do not merge while `test:fixture-parity` fails, or while C1 remains undecided.

`test:fixture-parity` passed in the verified suite, so M-1 limb 1 is satisfied. Design B has been
technically reviewed and passed 40 assertions in a disposable local Supabase-shaped PostgreSQL 17
cluster, but the latest owner instruction says D1–D8 are unauthorized, and no separate owner design
approval is established here. Therefore C1's owner-decision limb remains **not satisfied**; local
verification is not approval, authorization, or production execution. M-1 still blocks merge. This
is the distinction the orphaned `D9` obscured.

---

## 5. Traceability summary

| Identifier | Canonical meaning                          | Authorization            | Affected documents         | Status                                                                        |
| ---------- | ------------------------------------------ | ------------------------ | -------------------------- | ----------------------------------------------------------------------------- |
| D1         | Apply the C1 migration (Design B)          | production DDL           | 12, 15, 19, 20, 21, 23, 24 | NOT AUTHORIZED; local verification complete; production migration not applied |
| D2         | Provision `growth_maintenance` credentials | credential change        | 12, 15, 20, 21, 23, 24     | NOT AUTHORIZED; not provisioned                                               |
| D3         | Disposable project backup→restore drill    | creates/destroys project | 15, 20, 21, 23, 24         | NOT AUTHORIZED; not created                                                   |
| D4         | Rotate legacy `service_role` key           | credential change        | 12, 15, 20, 21, 23, 24     | NOT AUTHORIZED; not rotated                                                   |
| D5         | First off-site production backup           | production read + write  | 12, 15, 20, 21, 23, 24     | NOT AUTHORIZED; not taken                                                     |
| D6         | Merge PR #37, end DRAFT                    | merge                    | 12, 15, 21, 23, 24         | NOT AUTHORIZED; not merged                                                    |
| D7         | Ratify restore paths (governance)          | owner decision           | 21, 22, 23, 24             | NOT AUTHORIZED; not ratified                                                  |
| D8         | Apply ten unapplied migrations             | production DDL           | 12, 23, 24                 | NOT AUTHORIZED; not applied                                                   |
| M-1        | Merge gate: fixture-parity + C1            | none (a condition)       | 17, 18                     | limb 1 satisfied; C1 owner-decision limb not satisfied; merge remains blocked |

**No identifier in this table can be interpreted as two different actions.** Where an older document
uses one of these identifiers with a different meaning, that document carries a supersession banner
naming this one.
