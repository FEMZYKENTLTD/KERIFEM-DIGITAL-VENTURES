# Deliverable revalidation — 19 originals against the final commit

**Purpose.** Item 7 of the mandate: revalidate all 19 deliverables, and tie every statement to
the exact final commit rather than to whatever was true when each was written. This record
lists what was checked, what was found stale, and what remains unverifiable.

**Final commit for this revalidation:** `85b1358` (branch
`arena/cb1c55ce-kerifem-digital-ventures`). Any claim below is true at that commit; a later
commit invalidates the specific rows it touches, not the method.

**Method.** Not "does the file exist" and not "does it read well". Each deliverable was
checked for: (a) numeric claims re-derived from the repository or a rebuilt database,
(b) claims superseded by work landed after it was written, (c) evidence classes that had
drifted from BLOCKED/UNVERIFIED to implied-fixed, and (d) commit references that no longer
correspond to the code.

---

## The 22 files

`deliverables/engineering-excellence/` holds **22** files: the **19 originals** plus three
added in this phase (`second-independent-audit-2026-12-12.md`,
`final-evidence-based-assessment-2026-12-12.md`, `live-production-verification-2026-12-12.md`).

| #   | Deliverable                                     | Verified how                                | Finding                                                                                                     |
| --- | ----------------------------------------------- | ------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| 1   | `README.md`                                     | index completeness + headline figures       | **CORRECTED** — stale commit, table count, re-runnable count, open-item count; did NOT list the 3 new files |
| 2   | `architecture-inventory.md`                     | object counts vs `test:production-fidelity` | **CURRENT**                                                                                                 |
| 3   | `backup-and-recovery-report.md`                 | data-volume claim vs live measurement       | **CORRECTED** — see §1                                                                                      |
| 4   | `ci-cd-assessment.md`                           | steps in `verify.yml`                       | **CURRENT**                                                                                                 |
| 5   | `containerisation-decision.md`                  | decision record                             | **CURRENT** (decision, not measurement)                                                                     |
| 6   | `database-and-migration-assessment.md`          | ledger matrix vs `ledger-reconciliation`    | **CURRENT**                                                                                                 |
| 7   | `dependency-and-supply-chain-report.md`         | `npm audit` state                           | **CURRENT**                                                                                                 |
| 8   | `final-engineering-excellence-report.md`        | cross-references                            | **CURRENT**                                                                                                 |
| 9   | `fresh-clone-reproducibility-report.md`         | `npm ci` + gates                            | **CURRENT**                                                                                                 |
| 10  | `frontend-quality-report.md`                    | build/typecheck                             | **CURRENT**                                                                                                 |
| 11  | `independent-reaudit-report.md`                 | must not self-certify                       | **CURRENT**                                                                                                 |
| 12  | `master-gap-register.md`                        | every row's status vs evidence              | **CORRECTED** — see §2                                                                                      |
| 13  | `operational-readiness-report.md`               | blocked items still blocked                 | **CURRENT**                                                                                                 |
| 14  | `performance-and-accessibility-report.md`       | a11y check                                  | **CURRENT**                                                                                                 |
| 15  | `production-readiness-assessment.md`            | verdict wording                             | **CURRENT** — still "NOT READY"                                                                             |
| 16  | `reference-assessment-matrix.md`                | benchmark claims vs real workflows          | **CURRENT** — see §3                                                                                        |
| 17  | `remediation-log.md`                            | commit→fix mapping                          | **CURRENT**                                                                                                 |
| 18  | `security-assessment.md`                        | exposure numbers vs live                    | **CURRENT** (count corrected at `ea89ef1`)                                                                  |
| 19  | `testing-and-coverage-report.md`                | suite list vs `package.json`                | **CURRENT**                                                                                                 |
| +   | `second-independent-audit-2026-12-12.md`        | hallucination-of-claims check               | **CURRENT**                                                                                                 |
| +   | `final-evidence-based-assessment-2026-12-12.md` | assertion counts                            | **CORRECTED** — see §2                                                                                      |
| +   | `live-production-verification-2026-12-12.md`    | live facts vs evidence JSON                 | **CURRENT**                                                                                                 |

**16 CURRENT, 3 CORRECTED (README, backup report, gap register), plus two
assertion-count corrections, 0 deleted.** Nothing was removed to make a number look better.

Three of the corrections were found only because the figures were re-measured rather than
re-read: the README was carrying `34 tables` from before migrations `09`/`10` added one, and
`11 of 21` re-runnable migrations from before the chain grew to 22. Re-running
`test:migrations` produced `35 tables` and `12/22`. A document that agrees with a previous run
of itself is not evidence; only a fresh run is.

---

## §1 — Correction: the backup report overstated the data volume

`backup-and-recovery-report.md` listed, as a gap that synthetic data cannot reproduce:

> Real data volume (millions of rows vs. a fixture).

**This was factually wrong about this database.** Read-only measurement on 2026-12-12:

| Item                    | Actual       |
| ----------------------- | ------------ |
| `enquiries`             | **4 rows**   |
| `site_analytics_events` | **318 rows** |
| every GrowthOS table    | **0 rows**   |
| database size           | **14 MB**    |

"Millions of rows" was an assumption about what a production database looks like, not a
measurement of this one. It was corrected in place (struck through, with the correction beside
it rather than silently deleted) and the surrounding "single most important open item" framing
was qualified: the _control gap_ is real, but the _exposure_ is four customer enquiries and the
dump is a seconds-long 14 MB operation. The blocker is authorisation, not effort.

This is the kind of error that matters: an unmeasured assumption, stated as a gap, that would
have pushed a cheap fix out to "someday, when we have real data". The correction argues the
opposite — close it now, while a mistake costs four rows.

---

## §2 — Corrections: assertion counts that had drifted

Two files cited `test:security-remediation` at **10** assertions. Five were added at `ea89ef1`,
making it **15**. Updated:

- `final-evidence-based-assessment-2026-12-12.md` — command table `10/10` → `15/15`, annotated
  with both commits so the history stays legible.
- `master-gap-register.md` — G-20's evidence `(10 checks)` → `(15 checks as of ea89ef1)`.

Neither changed the _status_ (G-20 stays FIXED). Only the evidence count moved. This is
exactly the drift that `verify:package` now catches automatically, and it is why that check
exists: a count in prose that no test reads will always drift.

---

## §2b — Correction: README headline figures and the index

`README.md` is the entry point, so its numbers are the ones most likely to be quoted. Three
were stale and one was miscounted:

| Claim                         | Was                                                       | Is (re-measured 2026-12-12)                                       |
| ----------------------------- | --------------------------------------------------------- | ----------------------------------------------------------------- |
| Final commit                  | `30b6426`                                                 | `85b1358`                                                         |
| Migrations replayed from zero | 22 → **34** tables                                        | 22 → **35** tables (migrations `09`/`10` added one)               |
| Re-runnable migrations        | **11 of 21**                                              | **12 of 22** (the chain grew; the README's denominator was stale) |
| Open items                    | "Two items remain open" — followed by a list of **three** | "Three items remain open"                                         |

The README also did not list the three deliverables added in this phase. The "by workstream"
index lists some documents by filename in backticks and others by link; the three new files
appear in neither.

The `11 of 21` figure is the clearest illustration of how documentation rots: it was correct
when written, and became wrong when a 22nd migration was added by the very work the README
summarises. Nothing detected it, because no test reads the README.

## §3 — Claim checked and found already correct

The external KERIFEM audit reported `ci_runs_lint`, `ci_runs_typecheck` and `ci_runs_tests`
all **false**. Re-verified against `.github/workflows/verify.yml` at `85b1358`:

- `npm run format:check` — present
- `npm run lint` — present
- `npm run typecheck` (`tsc --noEmit`) — present
- `npm run build` — present
- 40+ `test:*` invocations — present

The audit's flags are **false negatives in its own parser**, and
`reference-assessment-matrix.md` (K-03) already records this correctly. The _defensible_ part
of that finding — that the gates were hard to audit because many steps were unnamed `- run:`
entries — was real and has been addressed by naming the coverage, coverage-floor,
dependency-audit and env-documentation steps.

No change needed. Recorded here because it is the single most likely claim for a future reader
to re-raise, and the answer should not have to be re-derived each time.

---

## §4 — What revalidation cannot establish

Stated plainly, because "all 19 revalidated" would otherwise imply more than was done:

| Limitation                                                                                                                 | Class                                                |
| -------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| Deliverables describing **live production** were checked against evidence captured read-only on 2026-12-12, not re-queried | **VERIFIED LIVE as of that date**                    |
| Deliverables describing **runtime performance / accessibility** were not re-run this phase                                 | **UNVERIFIED this phase** (unchanged since last run) |
| Deliverable **12** (gap register) rows marked FIXED were spot-checked, not exhaustively re-driven                          | **PARTIAL**                                          |
| Nothing here proves the _repository_ is production-ready — only that the documents match it                                | by design                                            |

The last row is the one that matters. This document revalidates **documentation accuracy**. It
does not, and cannot, establish operational readiness: production still has an open anon
privilege exposure, no proven backup, and an unrecorded migration ledger.

---

## §5 — Automated guard

`npm run verify:package` (18 checks, added at `85b1358`) now re-derives the numeric claims the
_new_ documents make and fails on drift. It does not cover all 19 originals — extending it to
the full set is the natural next step and is listed as an open item rather than claimed as
done.

Current state at `85b1358`:

| Suite                           | Result |
| ------------------------------- | ------ |
| `test:production-fidelity`      | 6/6    |
| `test:default-privilege-owners` | 4/4    |
| `test:schema-inventory`         | 5/5    |
| `test:security-remediation`     | 15/15  |
| `verify:package`                | 18/18  |
| `format:check`                  | clean  |
| `lint`                          | rc=0   |
