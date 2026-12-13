# 15 — Final approval recommendation (revised after verification)

> **SUPERSEDED DECISION REGISTER — historic record only.** This file's `D`-numbering (D1–D9) is scheme B and is not current.
> The canonical authorization register is **`25-canonical-authorization-register.md`**.
> It also defined the now-orphaned `D9`; see the canonical register §4, where that condition is restated as merge gate **M-1**.
> Nothing in this document is current authorization. None of D1–D8 is approved.

**Date:** 2026-12-06 · **Branch:** `arena/cb1c55ce-kerifem-digital-ventures` at `7be58ea`
**PR #37: OPEN, DRAFT — not merged, not marked ready.**

This supersedes `12-final-approval-package.md`. That document claimed production operation was
"not ready" because of one HIGH defect. **Verification found four more defects, one of them
serious enough to change the merge recommendation**, and corrected two overstated claims from
the previous report. Read this one.

---

## 1. What changed since the last package

| Previous claim                                                                               | Current finding                                                                                                                                                                        |
| -------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "Audit triggers make prospects/evidence/tasks impossible to create by any service-role path" | **Too broad.** The authenticated owner UI path works. The failure is on **non-JWT** paths only, and `service_role` is blocked earlier by **missing table grants**, not by the trigger. |
| "The logical backup is complete and verified"                                                | **Incomplete.** A restored database **cannot accept new rows** — identity sequences are never restored.                                                                                |
| "A failed restore leaves nothing behind" (restore code comment)                              | **False.** No transaction is opened; a failed replay leaves a half-restored database.                                                                                                  |
| "Triggers return to their original states"                                                   | **Conditionally false.** A failed re-enable is logged as a warning and the restore still reports success.                                                                              |
| "`public` contains a genuine FK cycle, handled via deferrable constraints"                   | **The cycle does not exist.** All related constraints are non-deferrable; the ordering code is correct but rests on invented facts.                                                    |

---

## 2. Merge blockers versus production blockers

**These are different questions and the answer differs.**

### Merge blockers — reasons **not** to merge right now

| #   | Blocker                                                                                                                  | Severity                                                                                |
| --- | ------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| M1  | `replay.mjs` documents a transaction it does not open; the restore is non-atomic and the code comments assert otherwise  | HIGH — a script that misstates its guarantees is worse than one that doesn't claim them |
| M2  | `logical-dump.sql` header claims `sequences (with last_value)`, which is not captured; restored DBs are unwritable       | HIGH                                                                                    |
| M3  | Invented cycle narrative with non-existent columns, and a name-order fallback that would silently mis-order a real cycle | MEDIUM                                                                                  |
| M4  | `enableUserTriggers` swallows failure; restore reports success with a trigger left disabled                              | MEDIUM                                                                                  |

**None of these is a production risk** — merging changes no production state. They are reasons the
_backup path is not yet trustworthy_, and merging it as-is would put an overstated guarantee into
`main` alongside tests that assert data equality rather than database usability.

**Recommendation: fix M1–M4 before merge, or merge with the claims corrected and the defects
recorded as known-limited.** This is an owner decision (historic identifier **D9**; see merge gate **M-1** in the canonical register). A small, honest commit is cheap;
maintaining a false guarantee is expensive.

### Production blockers — reasons production is not operable

| #   | Blocker                                                                                                                   | Severity                        | Status                                          |
| --- | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------- | ----------------------------------------------- |
| C1  | Audit triggers + `created_by` defaults make those tables unwritable from any non-JWT path (scripts, migrations, restores) | HIGH                            | **Unrepaired**, needs DDL authorisation         |
| P2  | `service_role` has **zero privileges** on all four GrowthOS tables                                                        | HIGH                            | Unrepaired; likely intentional but undocumented |
| P3  | No logical backup can currently produce a **usable** production database (M2)                                             | HIGH                            | Unrepaired                                      |
| P4  | Ledger mismatch (9 version labels, 5 file-less entries)                                                                   | LOW (characterised, equivalent) | Accept recommended                              |
| P5  | 10 pending migrations never applied                                                                                       | —                               | Blocked behind the above                        |

---

## 3. The C1 defect — confirmed scope, in one table

| Context                                        | Can create a prospect? | Why                                                                                             |
| ---------------------------------------------- | ---------------------- | ----------------------------------------------------------------------------------------------- |
| Authenticated owner via the admin UI           | **Yes**                | `requireOwner()` gives a user-context client; `auth.uid()` resolves; `growth_is_owner()` passes |
| `postgres`, no JWT (scripts, psql, SQL editor) | **No**                 | `actor_id` / `created_by` NOT NULL, `auth.uid()` NULL                                           |
| `service_role`                                 | **No**                 | No table grants at all — fails on ACL, before the trigger                                       |
| `authenticated`, no JWT                        | **No**                 | RLS denies; `created_by` default fails                                                          |
| Restore / `db push`                            | **No**                 | Same as the no-JWT case                                                                         |

Additionally: **even with a valid actor supplied**, a ledger row whose `auth.users` row does not
already exist fails immediately, because `growth_activity_actor_id_fkey` is **non-deferrable**.

**Correcting the product-impact assessment:** because the UI path works, C1 is **not** "the
GrowthOS feature is unusable." It is "the GrowthOS feature cannot be exercised or restored from
anything except a logged-in browser session." All four tables are empty in production, so no
user has hit it.

---

## 4. Backup recovery limitations — stated plainly

| Limitation                                                             | Consequence for a real recovery                                                                                                                                                 |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`auth` schema excluded** (by standing decision, correctly)           | A restore does **not** recover user accounts, sessions, or credentials. Identity rows must exist in the target first or 12 FKs fail. **Accounts must be recovered separately.** |
| **Sequences not restored** (B1)                                        | The restored database rejects new writes with duplicate-key errors on all six identity sequences.                                                                               |
| **Replay is not atomic** (B2)                                          | A failure leaves a partially restored database indistinguishable from a good one.                                                                                               |
| **Trigger re-enable failures do not fail the restore** (B3)            | A restore can exit successfully with a trigger left disabled.                                                                                                                   |
| **Business rows with `auth.users` FKs cannot restore standalone** (B5) | `growth_activity`, `growth_evidence`, `growth_tasks`, `growth_activity` depend on identity rows.                                                                                |

**Net:** the `pg_dump` path remains the real disaster-recovery mechanism and is untouched. The
logical path is a _data-inspection and table-recovery_ tool today, not a full DR mechanism.

---

## 5. Verified restore guarantees (what is actually established)

- 28/28 tables, 15 functions, 1 view, 179 constraints, 5 triggers, 15 policies, 183 grants rebuild.
- 322/322 rows survive at production-shaped volume; 0 lost.
- Explicit identity **values** are preserved, not renumbered.
- Audit triggers do **not** re-fire during replay → 0 phantom audit rows.
- Foreign-key/internal triggers stay enabled → orphan rows are still rejected.
- User triggers return to `O` after a **successful** replay, and also after a **failed** replay.
- `pg_dump` path unaffected (asserted by test).

**Not established:** writability after restore, atomicity, propagation of trigger-restore
failure, standalone restorability of business tables, recovery of `auth`.

---

## 6. Test evidence — fresh checkout of `7be58ea`

Cloned to a clean directory, `npm ci`, all 21 suites run. Exact results in
`16-verification-evidence.md`. Summary: **21/21 exit code 0, 0 failed assertions, 0 skipped
tests.** The DR drill is registered in `.github/workflows/verify.yml` and in the coverage gate's
measured list.

**One caveat on that green board:** it is green _because the tests check the right things about
data and the wrong things about the database_. B1–B3 are invisible to every suite. A green suite
is not evidence of a usable backup — that is precisely the lesson of this phase.

---

## 7. Execution sequence, when authorised

1. **Nothing.** Read §2 and decide the item formerly labelled **D9** — restated as merge gate **M-1** in `25-canonical-authorization-register.md` §4.
2. Fix M1–M4 (repository only, no production risk).
3. Merge PR #37 (D8) — repository-only, no production effect even after the fixes.
4. **B1** take a fresh **`pg_dump`** backup — the logical path is not yet a recovery mechanism.
5. **D1** fix C1. Design B (explicit `actor_kind`) is recommended; Design A is acceptable.
6. **D2** decide `service_role` grants (P2) — is the absence intentional?
7. **D3** apply `20261201000008` (purge hardening) — safe, additive.
8. **D4** apply the remaining `20261201*` migrations, sequenced.
9. Ledger: accept as-is. Do not run `migration repair`.

---

## 8. Decisions requiring your authorisation

| #      | Decision                                                                | Recommendation                                                                                        |
| ------ | ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| **D1** | Fix C1 — audit triggers + `created_by` on non-JWT paths                 | Design B (`actor_kind`). Security: no escalation; audit integrity: strongest.                         |
| **D2** | `service_role` has no grants on the four GrowthOS tables — intentional? | Confirm; if unintentional this is a second product defect.                                            |
| **D3** | Apply `20261201000008_site_analytics_purge_hardening.sql`               | Approve after a fresh `pg_dump`.                                                                      |
| **D4** | Apply remaining nine `20261201*` migrations                             | Sequenced, after D1/D2.                                                                               |
| **D5** | Ledger reconciliation                                                   | **Accept the mismatch.** Version labels disagree; statements are equivalent (proven).                 |
| **D6** | `migration repair`                                                      | **Do not.**                                                                                           |
| **D7** | Renumber repository migrations                                          | Only if label agreement is worth a history rewrite.                                                   |
| **D8** | Merge PR #37 and end DRAFT                                              | After M1–M4 are fixed or explicitly accepted.                                                         |
| **D9** | **Fix M1–M4 before merge, or merge with corrected claims?**             | **Fix them.** They are small and they are the difference between a backup tool and a false assurance. |

---

## 9. Recommendation

**Do not merge yet.** Not because the tests fail — they pass — but because four of the restore
path's documented guarantees are not implemented, and the suite that would catch that does not
exist.

The work is genuinely good: the export completeness fix, the manifest independence, the identity
and trigger fixes are real and well-tested. The problem is narrow and fixable: **comments and
manifests asserting properties the code does not implement**, plus tests that verify data
equality instead of database usability.

**Production is not ready and was never close.** C1 blocks non-JWT writes, `service_role` has no
grants, and no backup taken today could restore a writable database. Those are three separate
authorisations, none of which I have or have sought.

**Repository: not yet ready to merge — but close.** One focused commit on M1–M4, plus one
honest test that restores a database and then writes to it, would flip this to ready.
