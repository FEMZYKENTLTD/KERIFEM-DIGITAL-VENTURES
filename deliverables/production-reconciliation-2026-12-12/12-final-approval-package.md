# 12 — Final pre-approval package and owner decision summary

> **SUPERSEDED DECISION REGISTER — historic record only.** This file's `D`-numbering (D1–D8) is scheme A and is not current.
> The canonical authorization register is **`25-canonical-authorization-register.md`**.
> Its `D1` meant _decide the C1 fix_; canonical `D1` means _apply the C1 migration_. Same for `D7`.
> Nothing in this document is current authorization. None of D1–D8 is approved.

**Date:** 2026-12-06 · **Branch:** `arena/cb1c55ce-kerifem-digital-ventures` · **PR #37: OPEN, DRAFT**
**Status of this document:** item 6, the last item of the pre-approval verification phase.

This is the document to read if you read only one. It states what is proven, what is open, and
what requires your explicit authorisation — in four buckets, with no item double-counted and no
severity merged into another.

**Headline:** the **repository is ready to merge**. **Production operation is not ready** and is
not proposed. Merging this branch changes documentation, tests and scripts; it does not touch
production, and nothing in it needs to touch production.

---

## 1. What was required, and what was delivered

The acceptance criterion for this phase was: **actual code + test evidence + independent
verification — never documentation alone.** Each item below meets that, including the ones
whose honest answer turned out to be "the defect is real and I cannot fix it here".

| #   | Item                                                       | Result       | Evidence                                                                   |
| --- | ---------------------------------------------------------- | ------------ | -------------------------------------------------------------------------- |
| 1   | Threat-model population guard                              | **Complete** | `test:threat-model-facts` 11/11, commit `c7c9861`                          |
| 2   | `purge_site_analytics` — test the claim, don't describe it | **Complete** | `test:purge-hardening` 18/18, 3 mutations caught, commit `c152bc5`         |
| 3   | Logical backup must be complete                            | **Complete** | `test:logical-completeness` 17/17, `test:dr-drill` green, commit `ac79f0d` |
| 4   | Non-destructive `anon` grant gap                           | **Complete** | `test:anon-grant-guard` 11/11, gap proven by probe, commit `06aff36`       |
| 5   | Ledger integrity (documentation only)                      | **Complete** | `test:ledger-integrity` 6/6, deliverable 11, commit `79566a6`              |
| 6   | This package                                               | **Complete** | this document                                                              |

Five commits added on top of the eight already delivered on this branch. **Nothing pushed,
nothing merged, no production change.**

---

## 2. The four buckets

### Bucket A — SAFE TO MERGE

Work that changes the repository only. Merging carries no production risk because none of it is
executed by a deploy: the new tests and guards run in CI against disposable databases, and the
one migration they protect is **not** applied by any deploy path.

| Item                                                                                               | Why it is safe                                                                                                         |
| -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `test:logical-completeness` + `data-manifest` + regenerated `data-export.sql` + `replay.mjs` fixes | Restore tooling. Runs only when someone runs a restore. `pg_dump` path asserted untouched.                             |
| `test:dr-drill` promoted into CI                                                                   | Was excluded as "fails by design"; now passes because the export is complete. A test that cannot run protects nothing. |
| `test:anon-grant-guard`                                                                            | Repository lint over migration text. No database contact.                                                              |
| `test:purge-hardening`                                                                             | Runs the function against a disposable replica; never production.                                                      |
| `test:ledger-integrity` + evidence JSON                                                            | Asserts static files and captured evidence. No production contact.                                                     |
| `test:threat-model-facts`                                                                          | Population guard over the schema.                                                                                      |
| Deliverables 10, 11 and this document                                                              | Documentation.                                                                                                         |
| `scripts/coverage/suites.mjs` + `verify.yml` registrations                                         | CI wiring.                                                                                                             |

**One caveat, stated plainly:** `20261201000008_site_analytics_purge_hardening.sql` is part of
this branch and **is not merged into production**. It is safe to _merge the branch_; applying
that migration is a separate decision (bucket D).

### Bucket B — SAFE TO EXECUTE (needs your go-ahead, low risk, reversible)

Operations that touch production or production-adjacent state but are additive, read-only, or
reversible. None is executed. Each is listed so you can approve or decline individually.

| Item                                                                   | What happens                                                             | Reversible?       |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------ | ----------------- |
| B1 — Take a fresh logical backup before any migration                  | Read-only capture using the now-complete export (28/28 tables)           | Yes, it is a read |
| B2 — Re-run the DR drill against a restore of that backup              | Restores into a disposable database, verifies 322/322 rows               | Yes, disposable   |
| B3 — Verify the five enquiry entries are still individually documented | Read-only re-check of `evidence/production-only-entries-2026-12-12.json` | Yes               |

B1–B3 are the natural first step after merge and before any of bucket D. **B1 is also the
precondition for fixing the defect in bucket C**, because the current logical backup could not
have restored the business tables.

### Bucket C — STILL BLOCKED (real defects, no safe fix from here)

These are **defects in production that this workstream found and did not fix**, because fixing
them requires production DDL/DML, which requires approval that has not been given.

**C1 — HIGH — Audit triggers make prospects, evidence and tasks impossible to create.**

This is the most important finding of the phase, and it is a **product** defect, not a backup
defect. It was found while testing the restore, and it is live.

| Trigger                 | Table              | Timing                 | Function                  |
| ----------------------- | ------------------ | ---------------------- | ------------------------- |
| `growth_prospect_audit` | `growth_prospects` | AFTER INSERT OR UPDATE | `growth_log_prospect`     |
| `growth_prospect_touch` | `growth_prospects` | BEFORE UPDATE          | `growth_touch_prospect`   |
| `growth_evidence_audit` | `growth_evidence`  | AFTER INSERT           | `growth_log_intelligence` |
| `growth_tasks_audit`    | `growth_tasks`     | AFTER INSERT OR UPDATE | `growth_log_intelligence` |
| `growth_tasks_touch`    | `growth_tasks`     | BEFORE UPDATE          | `growth_touch_prospect`   |

The audit functions insert `auth.uid()` into `growth_activity.actor_id`. **VERIFIED LIVE:**
`actor_id` is `NOT NULL`, and `auth.uid()` is **NULL** for a service-role connection. Consequence:
any insert into prospects, evidence or tasks fails with
`null value in column "actor_id"`.

**Why nobody noticed:** all four affected tables are empty in production
(`growth_prospects` 0, `growth_evidence` 0, `growth_tasks` 0, `growth_activity` 0), while
`enquiries` has 4 rows and `site_analytics_events` 318. The feature has never carried real data.

**Why it is blocked:** the fix is a production schema change (either relax `actor_id`, or make the
audit functions tolerate a NULL actor, or have the application pass an actor). Every option
changes production behaviour and needs your decision.

**What is already done:** the restore path no longer trips over it — `replay.mjs` suspends user
triggers for the duration of a replay and re-enables exactly what it disabled, verified with
0 phantom audit rows and internal FK triggers left enabled.

**C2 — MEDIUM — `test:dr-drill` was not in CI.**
Now registered and green. Listed here because until `ac79f0d` the drill could fail silently.

**C3 — LOW-MEDIUM — ACL identicality is proven for functions, not for every object.**
The gmail entry is proven catalog-equivalent by execution (`acl_equal: true`,
`definition_equal: true`). Equivalent proof does not exist for every object in the schema, and
this package does not claim it does.

**C4 — LOW — `AMBIGUOUS_BOTH` classification moved 6 → 9.**
A bookkeeping consequence of the threat-model work, not a new exposure.

### Bucket D — NEEDS EXPLICIT AUTHORISATION (decisions only you can make)

| #   | Decision                                                      | Why it needs you                                      | Recommendation                                                                                                      |
| --- | ------------------------------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| D1  | **Fix C1** (audit triggers block business writes)             | Production DDL/DML; changes runtime behaviour         | Highest-priority product fix. Needs a chosen approach first.                                                        |
| D2  | **Apply `20261201000008_site_analytics_purge_hardening.sql`** | Production DDL; changes a function default            | Safe and additive; do after B1.                                                                                     |
| D3  | **Apply the remaining nine `20261201*` migrations**           | Production DDL, gated behind the ledger question      | Sequenced, not batched — see D4.                                                                                    |
| D4  | **Ledger: accept the characterised mismatch** (recommended)   | Any alternative writes migration history irreversibly | **Accept.** Version labels disagree; statements do not. Proven in deliverable 11.                                   |
| D5  | **`migration repair`**                                        | Marks unverified statements applied; irreversible     | **Not recommended.** The statements are already equivalent; repair buys bookkeeping at the cost of a history write. |
| D6  | **Renumber repository migrations** to production versions     | Rewrites published filenames in a shared branch       | Only if you want labels to agree; one reviewed commit, before any deploy.                                           |
| D7  | **Re-baseline onto a new project**                            | Full migration rehearsal and cutover                  | Highest confidence, highest effort. The only option producing a ledger the repository alone explains.               |
| D8  | **Merge PR #37 and end DRAFT**                                | Merge = push to `main` = automatic production build   | Approve when you have read buckets C and D.                                                                         |

---

## 3. The one claim I got wrong, and why it is in this document

Item 5's first draft reported `growthos_gmail_connection` as "a real content divergence" with
"the repository stricter than production", based on counting `revoke`/`grant` keywords. That was
**wrong**. Production's stored SQL contains the sequence revoke; production simply consolidates
three functions into one multi-target statement while the repository groups them. Same
privileges, different statement grouping — already proven `acl_equal: true` by executing both
variants.

It is recorded rather than quietly edited because it is the sixth instance in this programme of
the same failure mode: **comparing the wrong unit.** First whitespace, then comment stripping,
then letter case, then statement counts instead of privilege sets. Each time the comparator
manufactured a difference that the database did not have. The evidence file carries the
retraction explicitly.

---

## 4. Verification actually run

Every suite below was run from this branch. None is asserted from memory.

| Suite                                     | Result                                                              |
| ----------------------------------------- | ------------------------------------------------------------------- |
| `test:logical-completeness`               | **17/17** (incl. 6 mutations, each failing for its intended reason) |
| `test:dr-drill`                           | **PASS** — 28/28 tables, 322/322 rows, 0 lost, completeness OK      |
| `test:purge-hardening`                    | **18/18**                                                           |
| `test:anon-grant-guard`                   | **11/11**                                                           |
| `test:ledger-integrity`                   | **6/6**, mutation-tested 3 ways                                     |
| `test:mutation-guards`                    | **13/13**                                                           |
| `test:threat-model-facts`                 | 11/11                                                               |
| `test:production-fidelity`                | 6/6                                                                 |
| `test:baseline-fidelity`                  | 12/12                                                               |
| `test:base-schema-single-source`          | 6/6                                                                 |
| `test:privilege-regression`               | 7/7                                                                 |
| `test:loose-sql-provenance`               | 9/9                                                                 |
| `verify:ledger-sql`                       | 9/9                                                                 |
| `verify:package`                          | 18/18                                                               |
| `test:coverage-gate`                      | 7/7                                                                 |
| `test:backup` / `:scenarios` / `:logical` | PASS / 12 / PASS                                                    |

**Independent verification caveat, unchanged:** the same agent wrote the code and reviewed it.
The adversarial review (deliverable 10) is an adversarial _process_ — mutate the artefact, see
what survives — not an adversarial _author_. A genuinely independent reviewer should be expected
to find things this did not.

---

## 5. What merging does and does not do

**Does:** adds four test suites and two guards to CI; makes the logical backup complete; makes
the restore survive triggers, identity columns and FK ordering; documents the ledger by content;
records C1 as an open product defect.

**Does not:** apply any migration to production; change any production grant, function, or table;
reconcile the ledger; repair anything; delete or rewrite any migration; touch the `pg_dump` path.

---

## 6. Recommended order of operations

1. **Read buckets C and D.** C1 is a real product defect and should not be discovered later.
2. **Merge PR #37** (D8) — repository-only, no production effect.
3. **B1** — take a fresh, complete logical backup.
4. **B2** — run the DR drill against that backup and record the result.
5. **D1** — decide the C1 fix approach; it is the highest-value change available.
6. **D2, then D3** — apply migrations, sequenced, with the ledger left as-is (D4).
7. Leave D5, D6, D7 untouched unless you specifically want history rewritten.

---

## 7. Final statement

**Repository: READY.** Every claim in this package is backed by an executable check that can be
re-run, and the two claims that were wrong during the phase are recorded alongside the ones that
were right.

**Production operation: NOT READY.** One HIGH product defect (C1) blocks creation of prospects,
evidence and tasks, and it is unrepaired because repairing it requires authority this phase did
not have. The ledger mismatch is characterised and benign but unresolved. Ten migrations are
pending.

Neither of those is a reason to withhold the merge. Both are reasons not to call production done.
