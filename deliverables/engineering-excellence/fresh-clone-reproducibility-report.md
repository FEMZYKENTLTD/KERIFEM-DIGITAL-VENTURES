# Fresh-clone reproducibility report

## The test

Take a clean machine with nothing but Node, clone the branch, and see whether the project
builds and verifies itself **without any environment file or external account**.

Aribase scored reproducibility 5/100 for KLC and recommended (02, "highest impact") a
fresh-clone build-and-test for this repository, reporting that "no runnable suite was
detected". This report is that test, performed rather than recommended.

## Result

| Step                     | Command                                          | Result                |
| ------------------------ | ------------------------------------------------ | --------------------- |
| Clone                    | `git clone --depth 1 --branch …`                 | ok                    |
| Commit under test        | `5572388`                                        | —                     |
| `.env` present           | —                                                | **absent** (0 files)  |
| Install                  | `npm ci`                                         | rc 0                  |
| `format:check`           | `npm run format:check`                           | rc 0                  |
| `lint`                   | `npm run lint`                                   | rc 0                  |
| `typecheck`              | `npm run typecheck`                              | rc 0                  |
| `test:env-example`       | `npm run test:env-example`                       | rc 0                  |
| `test:portfolio-links`   | `npm run test:portfolio-links`                   | rc 0                  |
| `test:supabase-config`   | `npm run test:supabase-config`                   | rc 0                  |
| `test:migrations`        | 21 migrations → 35 tables, 79 indexes            | rc 0                  |
| `test:permission-matrix` | all roles                                        | rc 0                  |
| `test:backup`            | crypto, retention, manifest, storage, provenance | rc 0                  |
| `build`                  | `npm run build`                                  | rc 0                  |
| `test:e2e`               | **after** build                                  | rc 0                  |
| `test:coverage`          | 24 suites                                        | rc 0                  |
| `test:coverage:check`    | floors                                           | rc 0                  |
| `npm audit`              | —                                                | **0 vulnerabilities** |

**Everything that can run without a network service passed on a clone with no `.env`.**

## A real defect this test found

An earlier ordering run had `test:e2e` **fail** on a fresh clone:

```
Error: app did not start
```

Cause: the suite spawns `next start`, which _serves_ a compiled app and does not compile
one. With `.next` absent, `next` exits immediately and the suite times out 30 seconds
later with a message that blames the test. CI never saw this because CI builds first.

This is exactly the kind of defect a fresh-clone test exists to find, and it is why
reproducibility cannot be asserted from "it works in CI". Fixed in `329fffb`:

- the suite now checks for `.next` up front and prints the command to run;
- the CI step is named so the dependency is documented where it is enforced.

Verified after the fix: on a clone with no `.next`, the suite exits immediately with

```
No production build found (.next is missing).
This suite runs against a compiled app. Build it first:
  npm run build && npm run test:e2e
```

## Why no external service is needed

| Dependency                       | How it is avoided                                                                         |
| -------------------------------- | ----------------------------------------------------------------------------------------- |
| Postgres                         | PGlite (in-process WASM) for local suites; a disposable PG16 cluster in CI                |
| Supabase                         | An in-process mock (`scripts/e2e/mock-supabase.mjs`) implementing the subset the app uses |
| Stripe / Brevo / Hunter / Google | Transports are mocked at the boundary; the adapters and payload building run for real     |
| Browser                          | Not needed for the module suites; Playwright only for the site audit, which is CI-only    |

This is the technical justification for `containerisation-decision.md`: a fresh clone
already runs every self-contained suite with no provisioning, so the premise of Aribase's
recommendation 06 — "hard to run tests without provisioning external services" — does not
hold here.

## What a fresh clone still cannot do

Honest boundaries:

| Suite                                | Why                                        |
| ------------------------------------ | ------------------------------------------ |
| `test:backup:pg`, `test:backup:full` | need a real `initdb` on the host           |
| `test:integration`                   | needs a deployed preview and credentials   |
| `test:smoke`                         | needs a running production server          |
| `test:site`, `test:a11y`             | need a browser engine and a running server |
| `test:coverage` before `build`       | the e2e suite inside it needs `.next`      |

That last row is a genuine ordering constraint, now documented and detected rather than
left to surprise someone.

## Reproducibility of the database

| Property                                          | Result                               |
| ------------------------------------------------- | ------------------------------------ |
| Same 21 migrations from zero → same 35 tables     | yes                                  |
| Same index count (79)                             | yes                                  |
| Same security state (anon grants 0, purge denied) | yes                                  |
| Deterministic across repeated runs                | yes — run 3 times in this workstream |

## Findings

| ID   | Finding                                                          | Class | Status                               |
| ---- | ---------------------------------------------------------------- | ----- | ------------------------------------ |
| R-01 | `test:e2e` failed on a fresh clone with a misleading error       | P2    | **FIXED**                            |
| R-02 | `.env.example` omitted 28 variables a fresh setup needs          | P2    | **FIXED** (prior commit)             |
| R-03 | Some suites require `initdb` or a browser, absent on a bare host | P3    | Documented; CI provides them         |
| R-04 | No `.nvmrc` / `engines` declaration                              | P4    | **OPEN** — Node 22 pinned in CI only |

## Reproduce it yourself

```bash
git clone --depth 1 --branch arena/cb1c55ce-kerifem-digital-ventures \
  https://github.com/FEMZYKENTLTD/KERIFEM-DIGITAL-VENTURES.git
cd KERIFEM-DIGITAL-VENTURES
npm ci
npm run format:check && npm run lint && npm run typecheck
npm run test:migrations && npm run test:permission-matrix
npm run build
npm run test:e2e
npm run test:coverage && npm run test:coverage:check
npm audit
```
