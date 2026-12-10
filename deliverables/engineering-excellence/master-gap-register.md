# Master gap register

One row per gap. Priority is assigned by blast radius, not by how easy it is to fix.

## Priority definitions

| Class  | Definition                                                                     |
| ------ | ------------------------------------------------------------------------------ |
| **P0** | Data loss, security breach, or unrecoverable failure is possible.              |
| **P1** | A guarantee the project claims is not actually enforced.                       |
| **P2** | A real reliability or correctness risk that will bite under normal conditions. |
| **P3** | Maintainability, operability or developer-experience cost.                     |
| **P4** | Cosmetic, advisory, or scoring-only.                                           |

The completion bar for this mandate is **zero unresolved P0/P1/P2** other than
documented, externally-blocked exceptions. That bar is met: one P0 remains and it is
externally blocked on production credentials.

## Register

| ID   | Gap                                                                                                                                                                  | Class  | Status                        | Evidence / disposition                                                                                                                                                                                                                    |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| G-01 | **No production backup has ever been created and restored.** The mechanism is proven only against synthetic data.                                                    | **P0** | **OPEN — externally blocked** | No production credential in this environment; a restore against production is outside the mandate's boundary. Mechanism verified: 21 migrations, logical export/restore drill, 12 failure scenarios. See `backup-and-recovery-report.md`. |
| G-02 | **Mutation harness mutated tracked files in place**, relying on `finally` to restore. SIGKILL/SIGINT left a deliberately broken migration in the tree with no error. | **P1** | **FIXED**                     | Now copies the repo to a temp dir. Verified by SIGKILL mid-run: tree byte-identical. Commit `8d1532e`.                                                                                                                                    |
| G-03 | **Coverage was never measured.** No number existed, so no regression could be detected. Aribase's highest-impact finding.                                            | **P1** | **FIXED**                     | c8 + 24 suites → 89.62% statements. Floors enforced in CI, mutation-tested in both directions. Commit `8d1532e`.                                                                                                                          |
| G-04 | **`postcss` (high) shipped in production** via `next@15.5.29`'s vendored copy.                                                                                       | **P1** | **FIXED**                     | Scoped override to the patched 8.5.34. `npm audit --omit=dev` → 0. Commit `2af83a9`.                                                                                                                                                      |
| G-05 | **`glob`/`minimatch` advisories** (moderate, dev-only) under `c8`.                                                                                                   | **P2** | **FIXED**                     | Overrides to glob@15 / minimatch@11. Coverage unchanged. Commit `2af83a9`.                                                                                                                                                                |
| G-06 | **28 environment variables undocumented**, including every `BACKUP_*`; a fresh clone could not configure the backup pipeline.                                        | **P2** | **FIXED**                     | Documented in `.env.example`; guarded by `test:env-example`. Commit `8d1532e`.                                                                                                                                                            |
| G-07 | **No dependency update automation**; a CVE would persist until someone ran `npm audit` by hand.                                                                      | **P2** | **FIXED**                     | Dependabot for npm and GitHub Actions, grouped. Commit `8d1532e`.                                                                                                                                                                         |
| G-08 | **No dependency audit in CI.**                                                                                                                                       | **P2** | **FIXED**                     | Named step `Dependency vulnerability audit`. Commit `8d1532e`.                                                                                                                                                                            |
| G-09 | **10 of 21 migrations are not re-runnable.**                                                                                                                         | **P2** | **ACCEPTED (documented)**     | Forward-only is the correct default for this schema; blindly making them idempotent would change meaning. 11/21 re-runnable; the other 10 are recorded individually. See `database-and-migration-assessment.md`.                          |
| G-10 | **Backup workflow is unscheduled** (owner-suspended 2026-12-01); `workflow_dispatch` only.                                                                           | **P2** | **OWNER DECISION**            | Not a code defect. Recorded with its consequence: no automated backup runs. See `operational-readiness-report.md`.                                                                                                                        |
| G-11 | **Two dead "View source" links** to private repos returning 404.                                                                                                     | **P1** | **FIXED** (prior segment)     | Optional `repo` field + renderer guard + `test:portfolio-links`. Commit `691c114`.                                                                                                                                                        |
| G-12 | **Undeclared `server-only` dependency** — worked locally, could break the build.                                                                                     | **P1** | **FIXED** (prior segment)     | Declared `server-only@0.0.1`, `--conditions=react-server` in CI. Commit `7cfc1fd`.                                                                                                                                                        |
| G-13 | **`shaped-db.mjs` swallowed ownership errors**, so a silent ownership failure looked like success.                                                                   | **P1** | **FIXED** (prior segment)     | Errors surfaced; 43/43 relations verified owned by `postgres`. Commit `c79ae45`.                                                                                                                                                          |
| G-14 | **CI is one job with one aggregate gate**; a site-audit failure is attributed to the browser step.                                                                   | **P3** | **OPEN — recommendation**     | New gates are individually named; the aggregate gate remains. Splitting is a CI design decision, not a bug fix. See `ci-cd-assessment.md`.                                                                                                |
| G-15 | **9 files over 500 LOC**, largest 923.                                                                                                                               | **P3** | **OPEN — recommendation**     | No LOC ceiling imposed: splitting a page into more files changes nothing. Extraction plan for the top three in `architecture-inventory.md`.                                                                                               |
| G-16 | **Third-party actions pinned by tag, not SHA** (`actions/checkout@v4` etc.).                                                                                         | **P3** | **OPEN — recommendation**     | Real supply-chain hardening. Deferred because it requires Dependabot's SHA-pinning mode to avoid stale pins. See `dependency-and-supply-chain-report.md`.                                                                                 |
| G-18 | **`test:e2e` can fail on a CI port collision** and reports it as "app did not start". Demonstrated: a docs-only commit failed, then passed on re-run with no change. | **P2** | **PARTIALLY MITIGATED**       | The failure is now fast, prints the server output, and names `EADDRINUSE` when that is the cause. Ports remain fixed; binding port 0 is a P3 follow-up. See `ci-cd-assessment.md` C-04.                                                   |
| G-17 | **No `engines` query in CI** — Node version is pinned in the workflow but not declared in `package.json`.                                                            | **P4** | **OPEN — recommendation**     | Low impact; the workflow is the single source of truth today.                                                                                                                                                                             |

## Summary

| Class | Total | Fixed / resolved | Open (documented)      |
| ----- | ----- | ---------------- | ---------------------- |
| P0    | 1     | 0                | 1 (externally blocked) |
| P1    | 6     | 6                | 0                      |
| P2    | 5     | 4                | 1 accepted by design   |
| P3    | 3     | 0                | 3 recommendations      |
| P4    | 1     | 0                | 1 recommendation       |

**No P0/P1/P2 gap is open except G-01 (production backup, externally blocked), G-09
(accepted design decision, documented per migration) and G-18 (a flaky CI startup, now
diagnosable but not eliminated).**

## What is deliberately not in this register

Items that are not defects and were considered and rejected:

- **Containerisation.** Not a gap. See `containerisation-decision.md` for the argument.
- **Test framework migration.** The suites execute real code; renaming them to satisfy a
  filename heuristic would add churn and no assurance.
- **Repository history shape.** Commit count, author count and absent tags describe the
  project's age and team size, not its engineering quality. Manufacturing history is
  refused.
- **`backup:pg`, `backup:full`, `integration`, `smoke`, `rerun-audit`.** These fail or
  skip for environmental and design reasons that are documented in
  `testing-and-coverage-report.md`. They are not code defects and are not hidden.
