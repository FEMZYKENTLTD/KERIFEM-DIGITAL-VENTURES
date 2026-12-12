# CI/CD assessment

## Verified facts

| Fact            | Value                                                                 |
| --------------- | --------------------------------------------------------------------- |
| Workflow        | `.github/workflows/verify.yml` — single `quality` job                 |
| Steps           | **53**                                                                |
| Last run        | `48669784659` on `8ae82d0` — success on re-run (see C-04)             |
| Step outcomes   | 53 success, 0 skipped, 0 failed                                       |
| Timeout         | 25 minutes                                                            |
| Permissions     | `contents: read` (least privilege)                                    |
| Triggers        | `pull_request`, `push` to `main`, `workflow_dispatch`                 |
| Second workflow | `backup.yml` — `workflow_dispatch` only (schedule suspended by owner) |

## What runs

Grouped by purpose, in execution order:

1. **Formatting and types** — `format:check`, `lint`, `typecheck`, `build`.
2. **Unit and integration suites** — 20+ `test:*` scripts: guide, assistant, dedupe,
   analytics, intelligence, qualify, free-analysis, OSM import, website research, hunter,
   hunter contacts, backup primitives, e2e, admin authorization, admin permissions.
3. **Database** — migration sequence from zero, security preflight, permission matrix,
   restore drill, failure scenarios, fixture parity, inventory digest.
4. **Configuration** — fail-closed Supabase selection, portfolio links, environment
   documentation.
5. **Coverage** — the 24-suite run, then the floor gate.
6. **Dependency audit** — `npm audit --audit-level=high`.
7. **Mutation guards** — 13 guards proving the database checks can fail.
8. **Disposable PostgreSQL** — installs PG16, runs a real database security drill against
   synthetic data.
9. **Browser / a11y / performance** — Chromium, Firefox, WebKit (non-blocking), axe-core.
10. **Aggregate gate** — fails the job if any browser or axe suite failed.
11. **Evidence** — QA summary written, artifacts uploaded.

## Findings

### C-01 — A single job with an aggregate gate obscures which concern failed. **P3, open.**

This is not hypothetical. It happened in this workstream. Run `48644703298` failed, the
browser and axe steps reported **success**, and the job still failed. The cause was two
404s found by the site audit, which runs _inside_ the aggregate step whose exit code gets
reported against the browser step's name. Reading the step list alone gives the wrong
answer; the check-run **annotations** were what identified it.

Partial mitigation applied: the new gates (coverage, coverage floors, dependency audit,
environment documentation) are **named steps**, each failing individually and each visible
by name. They cannot be masked.

The structural fix — splitting into `quality`, `database`, `browser`, `security` jobs —
is **not done**. Reasons:

- Each job pays its own checkout, `npm ci` (≈500 packages) and, for two of them, a
  Playwright browser install. That is a large CI-cost increase.
- Secrets would need re-scoping per job, which is a security decision that should be made
  deliberately, not as a side effect of tidying.

Recorded as a P3 recommendation with the reasoning, rather than quietly claimed as fixed.

### C-02 — No CI job reports coverage to a trend surface. **P4, open.**

The floor gate fails a regression, but there is no comment on the PR showing direction.
Recommendation only.

### C-04 — `test:e2e` is flaky in CI. **P2, partially mitigated.**

Run `48669784659` failed at `End-to-end workflow` on commit `8ae82d0`, which changed
**only Markdown files** — no code, no workflow, no lockfile. Re-running the identical job
with no change **passed**.

What is flaky, precisely:

- The _assertions_ are not. All 145 checks are deterministic and local.
- The _startup_ is. The suite spawns `next start` on a **fixed** port (4181) beside a mock
  Supabase on a fixed 4191. On a shared runner, a collision makes `next` exit immediately;
  the suite then waits out its full 60-second timeout and reports "app did not start" —
  indistinguishable from a real failure.

Mitigation applied:

- the child's exit status is tracked, so a crash is reported in seconds not 60;
- the last 25 lines of server output are printed on failure;
- `EADDRINUSE` is detected and reported as an environment collision rather than a test
  failure.

**Not fixed:** the ports are still fixed. Binding port 0 and reading the assigned port back
is the correct fix and a **P3 recommendation** — it touches process management across a
detached child and its group.

The methodological point matters more than the bug: a flaky suite that emits a generic
message costs a debugging cycle every time it fires. It now says what happened.

### C-03 — Third-party actions are pinned to major tags. **P3, open.**

`actions/checkout@v4`, `actions/setup-node@v4` can be re-pointed by their maintainers. A
commit SHA cannot. See `dependency-and-supply-chain-report.md`.

## What was verified about the pipeline, not assumed

| Claim                                                 | Verification                                                                                                                     |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Every `test:*` script in the workflow actually exists | Run locally and in CI; all resolve                                                                                               |
| No `continue-on-error` masks a real failure           | `grep continue-on-error` → the only occurrence is WebKit, which is explicitly documented as non-blocking and reported separately |
| The aggregate gate is not vacuous                     | Demonstrated by run `48644703298`: it failed the job for a real reason                                                           |
| The new gates can fail                                | Mutation-tested locally: doctored coverage summary → exit 1; unwaived low-coverage file → exit 1                                 |
| Success is real, not skipped                          | `48663091831`: 53 steps, **0 skipped**, 0 failed                                                                                 |

## Run history in this workstream

| Run           | Commit    | Result                              | What it proved                                                    |
| ------------- | --------- | ----------------------------------- | ----------------------------------------------------------------- |
| `48605909305` | `c79ae45` | success, 47/0                       | Baseline green                                                    |
| `48644703298` | `cb73a49` | **failure**                         | Site audit found 2 dead links — a real defect                     |
| `48647688905` | `691c114` | **failure**                         | `format:check` on a newly added script                            |
| `48648099690` | `a0ac714` | success, 49/0/0                     | Dead links fixed and formatted                                    |
| `48650123337` | `7a1483d` | success, 49/0/0                     | Documentation updated                                             |
| `48661151073` | `8d1532e` | **failure**                         | `test:migration-preflight` broke on an uncontrolled `pglite` bump |
| `48663091831` | `38acb87` | **success, 53/0/0**                 | All new gates green                                               |
| `48667688801` | `5572388` | **success, 53/0/0**                 | Coverage-gate bypass closed                                       |
| `48669784659` | `8ae82d0` | **failure, then success on re-run** | **Genuine flake** — see C-04                                      |

Two of the seven runs failed, and both failures were **real findings**, not flake. That is
the pipeline working: the 404s were genuine defects that reached a live site.

## Recommendations (not performed)

1. Split the job by concern once the CI budget is agreed; put the aggregate gate inside
   the same job as the suites it aggregates, so attribution is by construction.
2. Pin actions to SHAs and enable Dependabot's pinning mode to keep them current.
3. Publish coverage to the PR as a comment.
4. Add a `timeout-minutes` per step for the long DB suites, so a hang fails fast rather
   than consuming the job budget.
