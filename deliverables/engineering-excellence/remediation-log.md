# Remediation log

Every change made during this workstream, in order, with the reason and the verification.
Nothing here is a plan; each entry is a commit that exists.

## Session commits

| Commit    | Change                                                                                                                                    | Verification                                              |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| `7cfc1fd` | Declared `server-only@0.0.1` (was imported in 7 modules but never a dependency)                                                           | clean install + build + CI                                |
| `c79ae45` | Fixed `shaped-db.mjs` swallowing ownership errors; per-relation transfer                                                                  | 43/43 relations owned by `postgres`; mutation guard added |
| `22888bf` | Wrote the forensic quality audit (deliverable 23)                                                                                         | —                                                         |
| `691c114` | Made `repo` optional; removed two dead "View source" links; added `test:portfolio-links`                                                  | 7/7 live links 200; mutation-tested both branches         |
| `a0ac714` | Formatted the new script (CI `format:check` had failed)                                                                                   | CI `48648099690` success 49/0/0                           |
| `7a1483d` | Recorded K-12 and the final CI state                                                                                                      | CI `48650123337` success 49/0/0                           |
| `8d1532e` | **Coverage tooling + enforced floors; mutation-harness isolation; dependency audit in CI; Dependabot; `.env.example` completion + guard** | CI `48663091831` success 53/0/0                           |
| `2af83a9` | **Cleared all dependency advisories with contained overrides**                                                                            | `npm audit` 0; coverage identical                         |
| `38acb87` | Formatted the reference matrix                                                                                                            | `format:check` clean                                      |
| `329fffb` | **Made `test:e2e`'s build prerequisite explicit**                                                                                         | verified on a clone with no `.next`                       |
| `5572388` | **Closed a bypass in the coverage gate**                                                                                                  | 4-direction mutation test                                 |
| `afb2f81` | Wrote the first batch of deliverables                                                                                                     | —                                                         |

## Detail on the substantial fixes

### 1. Coverage had never been measured (`8d1532e`)

**Defect.** No coverage number existed anywhere. A large suite can leave the important code
unexercised, and nothing could tell the difference. This was Aribase's highest-impact
finding.

**Fix.** `c8` (V8 native) wraps `scripts/coverage/suites.mjs`, which runs 24 self-contained
suites in sequence. `scripts/coverage/check.mjs` enforces global floors and a per-file
minimum, with two written waivers for code that needs a live service.

**Why a wrapper and not just `NODE_V8_COVERAGE`.** That was tried first and produced `0/0`:
`tsx`-loaded modules are not captured that way. The wrapper lets grandchild processes
inherit collection.

**Result.** 89.62% statements, 83.57% branches, 79.53% functions across 38 files.

**Verified.** Floor breached → exit 1. Unwaived file at 10% → exit 1. Restored → exit 0.

### 2. The mutation harness could corrupt the working tree (`8d1532e`)

**Defect.** `mutation-guards.test.mjs` mutated **tracked files in place** — five of them,
twelve times — and restored them in a `finally`. `finally` does not run on SIGINT, SIGTERM
or SIGKILL. A cancelled CI job, a Ctrl-C or an OOM kill left a deliberately broken
migration in the tree, with no error and no restore. The next unrelated command would fail
against sabotaged source, and a developer trusting `git status` could commit the mutant.

**How it was found.** A stray background process from an earlier experiment was still
mutating the tree while a batch suite run was in progress, which made three suites fail.
That was diagnosed as interference, not flake — and then as a defect in the harness itself.

**Fix.** The harness copies the repository to a temp directory once per process and mutates
the copy. `node_modules`, `.git`, `coverage` and `.next` are excluded; child processes get
`NODE_PATH` pointing at the real install.

**Verified hostilely.** SIGKILL mid-run: the two most-mutated files are **byte-identical**
before and after (`sha256` match). A sentinel file planted in the tree survived a full
harness run. All 13 guards still pass.

### 3. The dependency tree was not clean (`2af83a9`)

**Defect.** The pristine tree carried **1 high and 5 moderate** advisories:

- `postcss` (high) in production, via `next@15.5.29`'s vendored `node_modules/next/postcss`;
- `glob` and `minimatch` (moderate, dev) under `c8`'s `test-exclude`.

An earlier summary had recorded "0 vulnerabilities". That was wrong.

**Fix.** Scoped `overrides`, not `audit fix --force` (which proposed a Next 16 migration and
a coverage-tool downgrade).

**A near-miss, recorded on purpose.** An intermediate attempt deleted `package-lock.json`
and re-ran `npm install`, floating 84 packages including `@electric-sql/pglite` 0.4.2 →
0.4.6. That broke `test:migration-preflight` deterministically with
`error: role "postgres" already exists`. The lockfile was restored and the change redone by
removing only the specific nested entries. Re-measured 2026-12-12 against the pristine lockfile: the diff is **6 lockfile entries** across postcss and minimatch, one of which is a removal (`next/node_modules/postcss`) rather than an upgrade. The earlier "7" was an estimate; see dependency-and-supply-chain-report.md for the exact table.

**Verified.** `npm audit` → 0 (prod and dev). Coverage **identical** to four decimal places.
Preflight, all 21 migrations, e2e (145 checks), the PGlite suites, typecheck, lint and build
all pass.

### 4. `test:e2e` failed on a fresh clone (`329fffb`)

**Defect.** The suite spawns `next start`, which serves a compiled app and does not compile
one. On a clone with no `.next` it failed after ~30 s with `Error: app did not start` — a
message that blames the test for a missing prerequisite. CI never saw it because CI builds
first.

**Fix.** The suite checks for `.next` up front and prints `npm run build && npm run test:e2e`.
The CI step is named so the ordering is documented where it is enforced.

### 5. The coverage gate could be bypassed (`5572388`)

**Defect.** Found by attacking my own gate: a `coverage-summary.json` with a forged total of
99% and **zero per-file entries** passed. The gate compared percentages and never asked what
had been measured, so the cheapest way to raise coverage was to measure nothing. A drifted
`include` glob would have the same effect — fewer files, higher percentage.

**Fix.** The gate now requires at least 30 measured files and asserts that six named modules
appear.

**Verified.** Forged total with no files → exit 1 (7 problems reported). Missing summary →
exit 1. Empty summary → exit 1. Real summary → exit 0.

## Changes that were considered and refused

| Proposal                                           | Why refused                                                                                                     |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Add a Dockerfile / compose                         | Never executes on Vercel; `docker` unavailable so it could not be verified. See `containerisation-decision.md`. |
| Migrate to Jest/Vitest                             | The suites execute real code. Renaming them to satisfy a filename heuristic is churn.                           |
| Make all migrations idempotent                     | `create table if not exists` silently leaves a stale definition. A loud failure is safer.                       |
| Split the 923-LOC page to satisfy a LOC heuristic  | Moves code, reduces nothing. Plan recorded instead.                                                             |
| `npm audit fix --force`                            | Would have performed a Next major migration to fix a patch-level advisory.                                      |
| Delete mock "secret" fixtures to satisfy a scanner | They are how key handling is tested. Aribase itself judged them mock-only.                                      |
| Fabricate commit history / tags to raise a score   | Explicitly prohibited and dishonest.                                                                            |

## Verification sweep at the end of the session

| Check                  | Result                                     |
| ---------------------- | ------------------------------------------ |
| `format:check`         | clean                                      |
| `lint`                 | clean                                      |
| `typecheck`            | clean                                      |
| `build`                | pass                                       |
| `test:coverage`        | 24/24 suites, 89.62%                       |
| `test:coverage:check`  | pass                                       |
| `npm audit`            | 0 vulnerabilities                          |
| `test:mutation-guards` | 13/13                                      |
| `test:migrations`      | 21 → 35 tables, 79 indexes                 |
| `test:e2e`             | 145 checks                                 |
| Fresh clone, no `.env` | all of the above green                     |
| CI                     | `48663091831` success, 53 steps, 0 skipped |
