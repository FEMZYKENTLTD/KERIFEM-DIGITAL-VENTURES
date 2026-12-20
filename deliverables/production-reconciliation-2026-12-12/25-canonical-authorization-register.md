# Canonical authorization register

**Status:** authoritative for every decision identifier in this repository.
**Effective:** `1d2cd1e` onward. **Supersedes:** all earlier `D`-numbering (see §3).

This document is not itself an approval. The owner instruction recorded on 2026-12-06 authorized
D1 (the C1 actor-kind migration) and D8 (migrations `20261201000001`–`20261201000010`, in order)
only; the same record left D2–D7 **NOT AUTHORIZED**. The instruction supplies a calendar date, not
a time-of-day. No later authorization for D2–D7 is identified in the reviewed repository record.
Do not infer authorization from a merge, deployment, ledger row, or local test. Decision dates,
report cutoffs, API event timestamps, and migration execution chronology are separate facts.
The report/session date remains 2026-12-06; the later-dated GitHub and database API evidence is
preserved without changing that date. See `docs/production-migration-execution-2026-12-06.md`.

**Migration provenance qualification:** the stored statement bodies for migrations 000001–000009
contain `PROPOSED — NOT APPLIED` (or equivalent) comments. They are SQL comments, not execution
metadata. Repository migration headers now state neutrally that source files do not establish
execution status. Successful `create_migration` records and post-run catalog checks in earlier
evidence support the application record; current ledger rows confirm presence but expose no
`applied_at` timestamp. These distinct records do not independently establish exact execution
time. Do not infer application or non-application from comments or version strings. See the
row-level evidence and Supabase audit questions in the production execution report and support
escalation.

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

**D1–D8 require explicit owner authorization.** The owner instruction recorded on 2026-12-06
authorized D1 and D8 only and left D2–D7 unauthorized. The date is recorded; no time-of-day is
available. The table separates that decision record from execution observations. PR merge status,
ledger presence, migration creation calls, catalog state, and execution time are not substitutes for
an authorization record.

| Identifier | Canonical meaning                                                                  | Required authorization                                   | Authorization decision recorded                                                                                                                                   | Observed execution / outcome (separate from authorization)                                                                                                                                                                                                                                 |
| ---------- | ---------------------------------------------------------------------------------- | -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **D1**     | Apply the C1 migration (Design B: `actor_kind`)                                    | Owner design approval, then production DDL               | **AUTHORIZED — 2026-12-06** (owner instruction; date only)                                                                                                        | Earlier successful `create_migration` record and post-run catalog checks support application; live ledger version `20261220130436` is present. Exact execution timestamp/order is unverified; see the production execution report.                                                         |
| **D2**     | Provision `growth_maintenance` credentials                                         | Owner approval; credential creation                      | **NOT AUTHORIZED — 2026-12-06** (owner instruction); no later authorization record identified in reviewed repository                                              | No production LOGIN/password/secret provisioned in the evidence reviewed.                                                                                                                                                                                                                  |
| **D3**     | Disposable Supabase project: real backup → restore drill                           | Owner approval; creates and destroys a project           | **NOT AUTHORIZED — 2026-12-06**; no later authorization record identified in reviewed repository                                                                  | No hosted disposable project or real Supabase backup/restore drill recorded.                                                                                                                                                                                                               |
| **D4**     | Rotate the legacy `service_role` key                                               | Owner approval; production credential change             | **NOT AUTHORIZED — 2026-12-06**; no later authorization record identified in reviewed repository                                                                  | No key rotation recorded.                                                                                                                                                                                                                                                                  |
| **D5**     | First off-site production backup                                                   | Owner approval; production read + write to a destination | **NOT AUTHORIZED — 2026-12-06**; no later authorization record identified in reviewed repository                                                                  | No off-site production backup or verified destination recorded.                                                                                                                                                                                                                            |
| **D6**     | Merge PR #37 and end DRAFT                                                         | Owner approval                                           | **NOT AUTHORIZED — 2026-12-06** (canonical record). No later approval record identified in reviewed repository; authorization before the merge is **UNVERIFIED**. | GitHub REST API reports PR #37 `merged=true`, `merged_at=2026-12-20T01:50:55Z` (UTC), merge commit `deb1d16fb2d9e7af367cd5662383e27dd4b8544c`. This outcome does not prove authorization. Raw response: `docs/production-migration-execution-2026-12-06/evidence/github-api/pull-37.http`. |
| **D7**     | Ratify Path A (`pg_dump`) as canonical recovery, Path B as verification instrument | Owner decision; governance only, no code change          | **NOT AUTHORIZED — 2026-12-06**; no later authorization record identified in reviewed repository                                                                  | No D7 ratification recorded; both implementations remain present and neither was changed by D7.                                                                                                                                                                                            |
| **D8**     | Apply migrations `20261201000001`–`20261201000010` in order                        | Owner approval; production DDL                           | **AUTHORIZED — 2026-12-06** (owner instruction; date only)                                                                                                        | Earlier successful `create_migration` records, ordered ledger presence, and post-run catalog checks support application of all ten in order. Exact execution timestamps are not exposed by the ledger and remain unverified; see the production execution report.                          |

The D1 and D8 decision dates are not timestamps for migration creation or SQL execution. The API
creation records, production catalog checks, and 28-row ledger provide different kinds of evidence;
none supplies an independently verified `applied_at` time. The D6 row preserves both the recorded
unauthorized decision and the later GitHub merge result without treating the result as retrospective
approval. The full PR event chronology and its date/timezone caveat are in the production execution
report.

D1's local PostgreSQL 17.12 test scope and 40/40 result are recorded in
`evidence/c1-verification-2026-12-06/c1-applied-migration-results.md`; production execution and
live verification are recorded in `docs/production-migration-execution-2026-12-06.md`. This does
not authorize D2 credential provisioning or the separate hosted Supabase D3 drill.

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

`test:fixture-parity` passed 21/21 in the recorded run against its captured historical baseline;
this is a fixture check, not a fresh live-production comparison. Design B passed 40 assertions on
local PostgreSQL 17.12. The owner instruction recorded 2026-12-06 separately authorized D1. The two
conditions in M-1's original wording are recorded as satisfied, but M-1 is a gate, not an
authorization. GitHub later reported PR #37 as merged at `2026-12-20T01:50:55Z` (UTC); the
canonical D6 decision recorded `NOT AUTHORIZED` on 2026-12-06. Whether a separate approval preceded
the merge is unverified. See the raw API evidence and chronology discussion in the production
execution report.

---

## 5. Traceability summary

| Identifier | Canonical meaning                          | Authorization            | Affected documents         | Status                                                                                                                                        |
| ---------- | ------------------------------------------ | ------------------------ | -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| D1         | Apply the C1 migration (Design B)          | production DDL           | 12, 15, 19, 20, 21, 23, 24 | AUTHORIZED — decision recorded 2026-12-06; application supported by execution/catalog evidence; exact chronology unverified                   |
| D2         | Provision `growth_maintenance` credentials | credential change        | 12, 15, 20, 21, 23, 24     | NOT AUTHORIZED; not provisioned                                                                                                               |
| D3         | Disposable project backup→restore drill    | creates/destroys project | 15, 20, 21, 23, 24         | NOT AUTHORIZED; not created                                                                                                                   |
| D4         | Rotate legacy `service_role` key           | credential change        | 12, 15, 20, 21, 23, 24     | NOT AUTHORIZED; not rotated                                                                                                                   |
| D5         | First off-site production backup           | production read + write  | 12, 15, 20, 21, 23, 24     | NOT AUTHORIZED; not taken                                                                                                                     |
| D6         | Merge PR #37, end DRAFT                    | merge                    | 12, 15, 21, 23, 24         | NOT AUTHORIZED in the 2026-12-06 decision record; GitHub later reports merged at 2026-12-20T01:50:55Z UTC; pre-merge authorization unverified |
| D7         | Ratify restore paths (governance)          | owner decision           | 21, 22, 23, 24             | NOT AUTHORIZED; not ratified                                                                                                                  |
| D8         | Apply migrations 000001–000010 in order    | production DDL           | 12, 23, 24                 | AUTHORIZED — decision recorded 2026-12-06; ordered application supported by execution/catalog evidence; exact chronology unverified           |
| M-1        | Merge gate: fixture-parity + C1            | none (a condition)       | 17, 18                     | Gate conditions recorded satisfied; M-1 is not authorization. PR #37 later reported merged; D6 authorization before merge is unverified       |

**No identifier in this table can be interpreted as two different actions.** Where an older document
uses one of these identifiers with a different meaning, that document carries a supersession banner
naming this one.
