# Independent re-audit

A second pass over the work above, written with the assumption that it is wrong. The method
was to attack each new guarantee rather than read it, because a guarantee that has only been
read has not been tested.

## Attacks and outcomes

### RA-1 — Can the mutation harness still touch the real tree?

**Attack.** Plant a sentinel file in the tree, run the full harness, then check whether the
tree was modified at all.

**Result.** The sentinel survived. `git status` on `supabase/` was clean. A separate attack
— SIGKILL mid-run — left the two most-mutated files byte-identical by `sha256`.

**Outcome: holds.** The harness copies first; the real tree is never a mutation target.

_Side observation:_ the harness also **failed** when the sentinel was an invalid `.sql` in
`supabase/migrations/`. That is correct: the baseline guard (guard 1) checks that the
un-mutated suite passes, so a pre-broken tree fails loudly rather than producing 13
meaningless "passes". This is the harness working as designed.

### RA-2 — Did documenting 28 variables leak any value?

**Attack.** Print every non-comment line of `.env.example` and look for anything with a
value.

**Result.** Every line is `NAME=` except `SUPABASE_URL=https://enhvqlqsuulfjyvmqxxv.supabase.co`
— the public project URL, which is already public and was present before this work.

**Outcome: holds.** No credential was added to a file that is committed.

### RA-3 — Can the coverage gate be bypassed?

**Attack.** Three attempts:

1. Forge a `total` of 99% with **zero per-file entries**.
2. Delete the summary file.
3. Write `{}`.

**Result.**

- Attack 1 **succeeded** on the first version of the gate. This was a real bypass and the
  most valuable finding of the re-audit: the cheapest way to raise coverage was to have
  nothing measured.
- Attacks 2 and 3 were already rejected (exit 1).

**Outcome: initially failed, now fixed.** The gate requires ≥30 measured files and asserts
six named modules are present. Re-attacked after the fix: exit 1 with seven specific
problems. Missing summary → exit 1. Empty summary → exit 1. Real summary → exit 0.

Commit `5572388`.

### RA-4 — Is the "0 vulnerabilities" claim real, or did the overrides hide it?

**Attack.** Check the actual resolved version of `postcss` under `next`, and audit with
`--omit=dev` as well as the full tree.

**Result.** `node_modules/next` now resolves `postcss@8.5.34` (previously a private 8.4.31).
`npm audit` → 0; `npm audit --omit=dev` → 0.

**Outcome: holds.** The advisory is gone from the resolved tree, not filtered from the
report.

### RA-5 — Did the dependency overrides change behaviour?

**Attack.** Compare coverage before and after to four decimal places, and re-run the
database suites.

**Result.** Coverage identical: 89.62 / 83.57 / 79.53 / 89.62. `pglite` still 0.4.2.
Preflight, all 22 migrations, e2e, PGlite suites, permission matrix, fixture parity all pass.

**Outcome: holds.** The overrides moved patch versions of tooling and the vendored
`postcss`; nothing behavioural changed.

### RA-6 — Does a fresh clone really work, or only with a warm `.next`?

**Attack.** Clone to a clean directory, `npm ci`, then run suites in an order that does
**not** match CI.

**Result.** `test:e2e` failed with `Error: app did not start`. A genuine defect: the suite
needs a prior build and did not say so. Fixed in `329fffb`; re-tested on a clone with no
`.next` and the suite now prints the exact command to run.

Re-run with the correct order: **everything green**, including coverage and the floor gate.

**Outcome: failed, then fixed and re-verified.** This is the finding that justifies doing a
fresh-clone test at all.

### RA-7 — Is CI claiming success over skipped work?

**Attack.** Read the step table for run `48667688801` and count conclusions.

**Result.** 53 steps, 53 success, **0 skipped, 0 failed**.

**Outcome: holds.** Not a green tick over a `continue-on-error` pile. The one
`continue-on-error` steps are the WebKit browser install and its suite, which are
deliberately non-blocking and are reported separately rather than folded into the aggregate.

### RA-8 — Are the new CI steps actually reachable?

**Attack.** Confirm each new gate appears as its own named step and reports success.

**Result.** `Coverage (floors enforced)`, `Coverage floors`, `Dependency vulnerability audit`,
`Environment variable documentation`, `Production build (required before the e2e suite)`,
`End-to-end workflow (against the compiled app)` — all present, all success, all named.

**Outcome: holds.** A failure in any one of them fails the job under its own name.

### RA-9 — Is a green CI run actually repeatable?

**Attack.** Commit a docs-only change and observe whether the identical code passes twice.

**Result.** Run `48669784659` on `8ae82d0` **failed** at `End-to-end workflow`. The commit
changed only Markdown. Re-running the same job, with no change, **passed**. A demonstrated
flake.

**Outcome: failed, partially mitigated.** The assertions are deterministic; the _startup_ is
not, because the suite binds fixed ports 4181/4191 and a collision on a shared runner makes
`next start` exit. The suite now tracks the child's exit status (fast failure instead of a
60-second timeout), prints the last 25 lines of server output, and names `EADDRINUSE` when
that is the cause.

This finding is recorded prominently because it is the kind of thing that gets quietly
re-run until green. Left undiagnosed it costs a debugging cycle every time it fires and
erodes trust in every genuine failure.

## Findings of the re-audit

| ID   | Finding                                                              | Severity | Status              |
| ---- | -------------------------------------------------------------------- | -------- | ------------------- |
| RA-3 | The coverage gate accepted a forged summary with zero measured files | **P2**   | **FIXED** `5572388` |
| RA-6 | `test:e2e` failed on a fresh clone with a misleading error           | **P2**   | **FIXED** `329fffb` |
| —    | No other attack succeeded                                            | —        | —                   |

Both findings were in code written during this same workstream. Stated plainly: the first
version of two of the new controls was weaker than it looked, and only attacking them found
it.

## What this re-audit could not test

| Area                             | Why not                                                  |
| -------------------------------- | -------------------------------------------------------- |
| Anything requiring production    | No credentials; outside the mandate's boundary           |
| Browser and accessibility suites | Playwright browsers not installable here; they run in CI |
| `initdb`-dependent backup suites | No Postgres binary in the sandbox                        |
| Real concurrency / load          | No load testing authorised against production            |
| Long-term dependency drift       | Observed within one session only                         |

## Honest summary

The controls added in this workstream now do what they claim, and two of them did not
before this re-audit found the gaps. The repository-level guarantees are in reasonable
shape. The production-level guarantees — a restore that has actually run, a backup that is
actually scheduled, a rollback that is actually documented — are **not**, and no amount of
repository work closes them.
