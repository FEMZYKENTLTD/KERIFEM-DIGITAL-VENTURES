# Testing and coverage report

## Verified facts

| Fact                                     | Value               | How measured                                                 |
| ---------------------------------------- | ------------------- | ------------------------------------------------------------ |
| Source LOC                               | 28,545              | `git ls-files 'app/*' 'lib/*' 'components/*' \| xargs wc -l` |
| Test/script LOC                          | 13,985              | `git ls-files 'scripts/*'`, excluding site/browser drivers   |
| Test-to-source ratio                     | **1 : 2.04**        | Derived                                                      |
| Test entry points in `package.json`      | 40                  | `npm run` script list                                        |
| Suites that run with no external service | 28                  | Enumerated in `scripts/coverage/suites.mjs`                  |
| Mutation guards                          | 13                  | `npm run test:mutation-guards`                               |
| CI steps exercising tests                | 53 total, 0 skipped | Run `48663091831`                                            |

Aribase counted `test_spec_files=6` and a 1:33 ratio. Both figures are wrong for this
repository: detection keyed on `*.spec.*` / `*.test.*` filenames, and this project names
its suites `*-check.ts` / `*.test.mjs` under `scripts/`. The real ratio is 1:2.04 — the
opposite failure mode. This is recorded rather than dismissed because the _lesson_ is
real: a test suite that cannot be discovered by conventional tooling is a discoverability
defect even when the tests are good.

## Coverage — measured, not estimated

Before this work there was **no coverage number at all**. A suite can be large and still
leave the code that matters unexercised, and nothing in the repository could tell the
difference. That was Aribase's single highest-impact finding and it was correct.

### Instrumentation

`c8` (V8 native coverage) wraps a sequential runner (`scripts/coverage/suites.mjs`) that
executes 28 self-contained suites in one process tree, so grandchild processes inherit
collection. `NODE_V8_COVERAGE` alone does **not** capture `tsx`-loaded modules — that was
tried and produced `0/0`, which is why the wrapper exists.

### Result

Run: `npm run test:coverage`, 2026-12-06.

```
All files   |  89.62 % Stmts |  83.57 % Branch |  79.53 % Funcs |  89.62 % Lines
```

38 files measured under `lib/`.

| Directory             | Statements |
| --------------------- | ---------- |
| `lib/` (root modules) | 86.80%     |
| `lib/analytics`       | 100%       |
| `lib/growth`          | 97.33%     |
| `lib/growth/research` | 70.10%     |

Well-covered by design: `guide-intent.ts` 99.61%, `guide-search.ts` 100%,
`admin-permissions.ts` 100%, `growthos.ts` 100%, `intelligence.ts` 100%.

Weakest measured: `lib/brevo.ts` 17.96%, `lib/growth/research/safe-https.ts` 27.96%,
`lib/attribution.ts` 57.14%, `lib/enquiry-store.ts` 55.37%.

### The gate

`npm run test:coverage:check` enforces:

- Global floors of 89 / 83 / 79 / 89 (set just under the measured values, so the gate is
  enforceable rather than aspirational).
- A 50% per-file minimum.
- Two written waivers, each with a reason rather than an exemption:
  - `lib/brevo.ts` — the transport path needs a live Brevo account; only payload building
    is reachable without one.
  - `lib/growth/research/safe-https.ts` — the full scheme/redirect matrix needs real
    sockets; the allowlist predicate is asserted directly.

**The gate was mutation-tested in both directions.** With the summary doctored to
`statements: 1.0`, the gate exits 1. With an unwaived file at 10%, it exits 1 and names
the file. Restored, it exits 0.

### Adversarial checks added 2026-12-12

Four suites now exist specifically to test the test infrastructure, on the principle that a
gate nobody has tried to defeat is a gate nobody knows works:

| Suite                       | What it proves                                                                                                                      |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `test:migration-atomicity`  | No migration can leave a partial schema; schema from zero still matches. Mutation-tested (unwrap one → fails).                      |
| `test:security-remediation` | The hardening migrations change grant state exactly as documented, and a NEW table is not born anon-TRUNCATE-able. Mutation-tested. |
| `test:coverage-gate`        | The coverage gate rejects six kinds of forged or drifted summary. Mutation-tested 5 ways against the gate itself.                   |
| `test:e2e-isolation`        | Port collision is detected and recovered, not reported as "app did not start". Mutation-tested 5 ways.                              |

Each of these was written because the thing it tests had previously been asserted in prose
rather than executed. In two cases the assertion in the documentation turned out to be
wrong (the default-privilege claim, the "7 lockfile entries" figure), which is the argument
for the approach rather than an embarrassment about it.

### What is _not_ covered, and why

13 suites produce no coverage in this run. Each excluded entry carries its reason in
`scripts/coverage/suites.mjs`, so the gap is auditable rather than invisible:

| Suite                                          | Reason                                                             |
| ---------------------------------------------- | ------------------------------------------------------------------ |
| `test:backup:scenarios`, `test:backup:logical` | spawn child processes whose coverage is not merged                 |
| `test:mutation-guards`                         | runs mutants inside a disposable copy; coverage of a copy is noise |
| `test:backup:pg`, `test:backup:full`           | need `initdb`, absent in this environment                          |
| `test:integration`                             | needs a deployed preview and credentials                           |
| `test:smoke`, `test:site`                      | need a running server; drive HTTP, not modules                     |
| `test:a11y`                                    | needs a browser engine                                             |
| `test:partial-failure`                         | long-running analysis, not pass/fail                               |
| `test:rerun-audit`                             | non-idempotent by documented design                                |
| `test:migration-preflight`                     | covered indirectly by the mutation guards                          |
| `test:admin-authorization`                     | exercised by `test:e2e`                                            |

## Test integrity

Coverage proves code was _executed_. It does not prove the assertions would _notice_ a
regression. The mutation guards do.

13 guards, each removing exactly one protection and asserting the owning suite fails:

Verbatim from the run (`passed 13 total 13`):

| #   | Guard                                                            | Result |
| --- | ---------------------------------------------------------------- | ------ |
| 1   | preflight passes unmodified (baseline)                           | pass   |
| 2   | preflight FAILS when the revocation is removed from 000008       | pass   |
| 3   | preflight FAILS when 000009 over-revokes a table the app reads   | pass   |
| 4   | restore scenarios FAIL when the ACL reset is removed             | pass   |
| 5   | restore scenarios FAIL when view options are dropped             | pass   |
| 6   | the drill FAILS when a statement is skipped during replay        | pass   |
| 7   | permission matrix FAILS when anon is re-granted TRUNCATE         | pass   |
| 8   | the drill FAILS if the grant capture only covers one object type | pass   |
| 9   | the restore FAILS if table ownership is not applied              | pass   |
| 10  | the drill FAILS if sequence ownership is not applied on restore  | pass   |
| 11  | permission matrix FAILS when an RLS policy becomes permissive    | pass   |
| 12  | fixture parity FAILS when the fixture diverges from production   | pass   |
| 13  | the fixture FAILS if ownership transfer does not take effect     | pass   |

Guard 1 is the control: it proves the baseline passes, so that a failure in guards 2–13
cannot be blamed on the un-mutated suite being broken already.

**A false belief corrected here.** During this session an early batch run showed three of
these suites failing. The cause was a stray background process left mutating the tree —
not flakiness, and not a code defect. That accident is what exposed G-02: the harness could
corrupt the repository. It has been fixed and verified hostilely (SIGKILL mid-run leaves
the tree byte-identical).

## Suites that legitimately do not run here

These are **not** passed and are **not** claimed as passed:

| Suite                    | Behaviour                                                    | Reason                                        |
| ------------------------ | ------------------------------------------------------------ | --------------------------------------------- |
| `test:backup:pg`         | cannot run                                                   | no `initdb` / Postgres binary in this sandbox |
| `test:backup:full`       | exits **42** (documented environment skip)                   | same                                          |
| `test:integration`       | cannot run                                                   | needs a deployed preview and credentials      |
| `test:smoke`             | cannot run                                                   | needs a running production server             |
| `test:a11y`, `test:site` | cannot run locally without a server/engine; **do run in CI** | browser binaries unavailable here             |

`test:site` was run successfully against a locally started production server earlier in
this workstream: 32 pages, 94 images, 25 links, 0 problems. That is a real result from a
real run, at a named commit.

## Recommendations (not performed)

1. Merge the two child-process backup suites into the coverage run so their code is
   measured. Needs `c8` to merge coverage across spawned processes via
   `NODE_V8_COVERAGE`, which the current wrapper does not do.
2. Raise the floors toward 92/86 as `lib/brevo.ts` and `safe-https.ts` gain real coverage,
   then remove their waivers.
3. Add a coverage trend comment to pull requests so a slow decline is visible before it
   crosses a floor.
