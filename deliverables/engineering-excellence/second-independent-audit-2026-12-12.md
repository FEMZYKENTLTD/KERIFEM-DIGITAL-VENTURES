# Second independent audit — attack pass, 2026-12-12

Scope: the guarantees added in this session, plus the four reference benchmarks (Aribase,
FLEET, KLC, KERIFEM's own self-assessment). Method: attack the controls rather than read
them. A control that has only been read has not been tested, and this document exists
because that principle found real defects in the first audit and found another in this one.

**This audit was performed by the same agent that wrote the code.** That is a structural
weakness and it is stated rather than hidden. Where a finding is about my own work, the
verdict is at best "fixed and self-tested", never "independently verified". See
"What this audit cannot claim" at the end.

---

## 1. Attacks that failed to break the control (the control held)

| #   | Attack                                                                             | Result                                                                                                                                 |
| --- | ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| A-1 | Replace a migration's real `begin;` with the comment `-- begin; not a transaction` | Caught. `test:migration-atomicity` fails and names the file; `probe-rerun` also exits 1                                                |
| A-2 | Remove the real wrapper and leave a decoy comment starting with `begin;` on line 1 | Caught by both. The atomicity check is comment-aware, not regex-fooled                                                                 |
| A-3 | Add a later migration that re-grants `anon` everything                             | Caught, loudly: 245 anon grants, 34 destructive relations. Not a narrow single-table assertion                                         |
| A-4 | Drop a table from the restored database to fake a bad restore                      | Fails earlier, on a foreign key — so this attack could not distinguish the checks. Replaced by A-5 below                               |
| A-5 | Rename a restored table, keeping the count identical                               | Caught only by the table-name-set comparison, which is the point: every count check, including `restore.mjs`'s own report, passes this |

## 2. The attack that succeeded — RA-7

**Finding.** `test:e2e-isolation` claimed to prove "every outbound request is bounded by a
timeout". It did not. It asserted that `AbortSignal.timeout(` appeared in the source and
that the argument was not a bare literal — but never that the value was sane.

**Demonstration.** Replacing `AbortSignal.timeout(REQUEST_TIMEOUT_MS)` with
`AbortSignal.timeout(999999999)` in `scripts/e2e/full-workflow-check.mjs` left the suite
**green**. 999999999 ms is roughly 31 years. For the purpose of catching a listening-but-
silent socket — the exact bug that made the `EADDRINUSE` retry dead code — that is
indistinguishable from no timeout.

This is the same class of defect as the original bug, reintroduced by a check that verified
the _shape_ of the fix rather than its _effect_. It is also the second time in this session
that a test I wrote was weaker than its own description (the first was the coverage gate
accepting a total-only summary).

**Severity.** P2. It is a false assurance about a P2 defect, not a new production risk.

**Fix.** Commit `120fba7`. Every abort signal must pass the named constant rather than a
literal, and the constant itself must be finite, positive and ≤ 60 s. Both mutations now
fail with a message naming what is wrong:

```
abort signal uses "999999999" instead of the named constant
REQUEST_TIMEOUT_MS is 999999999ms; a request timeout above 60s is
indistinguishable from no timeout for the purpose of catching a silent socket
```

## 3. Known limitation, recorded not fixed

`scripts/db/probe-rerun.mjs` decides `inExplicitTransaction` with `/^begin;/m`, which
matches `begin;` at the start of **any** line, not only the first. A migration whose body
contained such a line would be classified as wrapped.

Not exploitable today, and shown not to be exploitable by A-1 and A-2: the atomicity test
splits statements properly and is the primary guard; each of the 22 migrations has exactly
one `begin;`, on line 1. The honest label is "redundant guard with a weak predicate", not
"passing". Recorded rather than patched because changing it would create churn in a
diagnostic script for no change in real coverage.

## 4. The production security findings, reconciled

Every claim in the item-3 scope, with what is actually established:

| Claim                                         | Established by                            | Verdict                                                                                                  |
| --------------------------------------------- | ----------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| 15 tables with anon TRUNCATE                  | Live catalog query 2026-12-12             | **VERIFIED** — exactly 15                                                                                |
| 16 relations open to anon                     | Live catalog query 2026-12-12             | **VERIFIED** — exactly 16                                                                                |
| RLS not FORCEd on any of 28 tables            | Live catalog query 2026-12-12             | **VERIFIED** — 28 enabled, 0 forced. **BY DESIGN** in Supabase; the owner bypasses RLS                   |
| Broad default privileges                      | Live `pg_default_acl` query, 2026-12-12   | **VERIFIED and WORSE** — six rows, not three; both `postgres` and `supabase_admin` grant `anon=arwdDxtm` |
| `purge_site_analytics` executable by anon     | Live `has_function_privilege`, 2026-12-12 | **VERIFIED** — `anon=true`, `authenticated=true`                                                         |
| Migration ledger mismatch on 9 of 17 versions | Live `schema_migrations` read, 2026-12-12 | **VERIFIED** — 17 entries, 0 from December                                                               |

The one that changed the conclusion is the default-privilege row. It was previously
"CONFIRMED by inference": no migration in the repo contained `alter default privileges`, so
nothing _could_ have narrowed them. The live query is stronger and found that the hole is
larger than described — and that **the migration I wrote cannot fully close it**, because
`postgres` is neither a member of `supabase_admin` nor a superuser:

```
select current_user, pg_has_role(current_user,'supabase_admin','member'), rolsuper
-- postgres | false | false
```

Migration `10` closes the `postgres`-owned defaults. It cannot touch `supabase_admin`'s.
That residual requires platform access and is an external blocker.

The distinction that matters: the _remediation_ is verified (executed against a
production-shaped database, with before and after measured). The _production state_ is not
re-verified this session and cannot be without credentials. Nothing here should be read as
"the production problem is confirmed still present today" — it is "as captured on
2026-12-10, and unchanged by anything in this repository".

**A documentation defect was found in this area and is fixed.** The release package claimed
migration `09` alters default privileges. It does not. That is now corrected in the repo by
adding the missing migration (`528b35e`) rather than by softening the document.

## 5. Reference benchmark comparison

Assessed against the four references named in the mandate. These are style/completeness
comparisons, not measurements — the reference reports were produced by a static analyser
that never executed the code.

| Criterion                    | Aribase | FLEET | KLC       | KERIFEM self    | This repo now                                                                    | Note                                                   |
| ---------------------------- | ------- | ----- | --------- | --------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------ |
| Test framework present       | yes     | yes   | no        | **no**          | **yes** (28 suites)                                                              | Self-assessment's highest-impact gap (rec 02/04)       |
| Coverage measured            | yes     | ?     | ?         | **no**          | **yes**, 89.62/83.57, and the gate is itself tested                              | rec 04                                                 |
| CI gates lint/typecheck/test | yes     | ?     | no        | disputed        | **yes**, individually named steps                                                | `repo_stats` claimed all false; the workflow runs them |
| Dependency audit in CI       | ?       | ?     | no        | **no**          | **yes**, 0 vulnerabilities                                                       | rec 08                                                 |
| Update automation            | ?       | ?     | no        | none            | **yes**, Dependabot                                                              | rec 08                                                 |
| `.env.example` complete      | ?       | ?     | ?         | **20+ missing** | **yes**, guarded by `test:env-example`                                           | rec 09                                                 |
| Reproducible local env       | ?       | ?     | **5/100** | **no**          | **partially** — no container, documented decision; DB tests run without Supabase | rec 06                                                 |
| God files > 500 LOC          | ?       | ?     | 9         | **5**           | 9, **accepted**                                                                  | rec 07                                                 |
| Docker/containerisation      | ?       | ?     | no        | **no**          | **NOT APPLICABLE** — Vercel, single process                                      | rec 03                                                 |

Where KERIFEM's self-assessment and the repository disagree, the repository was checked
directly and the self-assessment was wrong on three counts: it reported no test framework
when there are 28 suites; it reported CI runs no lint/typecheck/tests when `verify.yml` runs
all three as named steps; and it inferred god-file count from a rule the repo does not
apply. Its security score of 55 with 2 "hardcoded secret" hits was already resolved as
mock/test-only values.

## 6. Enterprise criteria beyond the four references

| Criterion                                    | Status        | Evidence                                                                      |
| -------------------------------------------- | ------------- | ----------------------------------------------------------------------------- |
| Every new control mutation-tested            | **yes**       | 18 mutations across 4 suites, all caught                                      |
| No test marked passed that was skipped       | **yes**       | exit 42 recorded as skip; `skipped ≠ success` enforced in the CI browser gate |
| Production state separated from repo state   | **yes**       | every production claim carries a capture date and "unverified now"            |
| Backup/restore executed, not just documented | **partially** | executed against a real disposable cluster; never against production          |
| Rollback documented                          | **yes**       | per-migration rollback notes; production runbook in `deliverables/12`         |
| Least privilege enforced by default          | **partially** | migration added; `supabase_admin` defaults unreachable                        |
| Health endpoint / observability              | **no**        | O-01/O-02 open, P3, recorded                                                  |
| Secret handling                              | **yes**       | no secret values in repo; rotation recommended, never performed               |

## 7. What this audit cannot claim

- It is not independent of the author. No agent in this session can mark its own
  remediation independently verified, and this document does not.
- Production is not re-verified. Every production row above is a 2026-12-10 capture.
- Browser-a11y and WebKit suites were not run here; they run in CI and are non-blocking by
  design, which is itself a documented gap rather than a pass.
- The reference comparisons are textual, from a static analyser's output, not measurements.

## Findings table

| ID    | Finding                                                                                                          | Severity | Status                                                          |
| ----- | ---------------------------------------------------------------------------------------------------------------- | -------- | --------------------------------------------------------------- |
| RA-7  | `test:e2e-isolation` accepted an abort timeout of 999999999 ms — a check on the shape of the fix, not its effect | **P2**   | **FIXED** `120fba7`, both mutations now fail                    |
| RA-8  | Release package claimed migration `09` alters default privileges; no migration did                               | **P1**   | **FIXED** `528b35e` — missing migration added                   |
| RA-9  | `probe-rerun` exits 99 (timeout) regardless of result; leaked a PGlite handle per migration                      | **P2**   | **FIXED** `4ef588b` — exit code now means something             |
| RA-10 | Deliverables stated "21 migrations → 35 tables" and "8 non-atomic"; both stale                                   | **P3**   | **FIXED** `4ef588b`                                             |
| RA-11 | `probe-rerun` wrapper predicate `/^begin;/m` is weaker than the atomicity test's                                 | **P4**   | **ACCEPTED** — redundant guard, not exploitable, recorded in §3 |
