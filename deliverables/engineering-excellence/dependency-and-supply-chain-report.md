# Dependency and supply-chain report

## Verified facts

| Fact                        | Value                           | How measured             |
| --------------------------- | ------------------------------- | ------------------------ |
| Lockfile                    | v3, committed, single ecosystem | `package-lock.json`      |
| Direct dependencies         | 18 production, 17 dev           | `package.json`           |
| Resolved packages           | 520 entries in the lockfile     | lockfile `packages`      |
| Advisories, all deps        | **0**                           | `npm audit`              |
| Advisories, production only | **0**                           | `npm audit --omit=dev`   |
| Audit in CI                 | yes, named step                 | `verify.yml`             |
| Update automation           | yes, npm + github-actions       | `.github/dependabot.yml` |

## The finding Aribase did not make

Aribase scored dependencies 55 (E) on structural signals: one lockfile, a clean
prod/dev split. It flagged `dep_audit_in_ci=false` and `dep_update_tooling='none'`.
Both were real.

What no reference reported is that **the pristine tree was not clean**. Measured on the
untouched baseline:

```
6 vulnerabilities (5 moderate, 1 high)
```

| Package                  | Severity | Reached via                                                      | Why it mattered                                                                                                                   |
| ------------------------ | -------- | ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `postcss` ≤ 8.5.22       | **high** | `next@15.5.29` → `node_modules/next/node_modules/postcss@8.4.31` | Four advisories, including an arbitrary file read via attacker-controlled `sourceMappingURL`. This is in the **production** tree. |
| `glob` ≤ 14.0.5          | moderate | `c8` → `test-exclude`                                            | `ignore` patterns bypassed when the path contains braces.                                                                         |
| `minimatch` 7.0.0–11.0.7 | moderate | `glob` and `test-exclude`                                        | ReDoS via globparts amplification.                                                                                                |

An earlier internal summary had recorded "0 vulnerabilities". That was wrong. The
correct figure is above, and it is recorded here rather than quietly overwritten,
because a stale green number is worse than a red one.

## The fix

`npm audit fix --force` proposed `next@16.5.1` and `c8@9.1.0` — a Next major migration
and a coverage-tool downgrade, to fix a patch-level issue. Both were rejected.

Instead, scoped `overrides`:

```json
"overrides": {
  "next": { "postcss": "^8.5.34" },
  "test-exclude": { "glob": "^15.0.3", "minimatch": "^11.0.12" }
}
```

Result: `npm audit` → 0 for both production and dev.

**Correction, re-verified 2026-12-12 against `154bc65^`.** This section previously said
"7 lockfile entries changed". That number was approximate and is now measured exactly.
Diffing the pristine `package-lock.json` (the commit before the first override landed)
against the current one for the three overridden packages gives **6 changed entries**:

| Entry                                              | Before | After   |
| -------------------------------------------------- | ------ | ------- |
| `node_modules/next/node_modules/postcss`           | 8.4.31 | removed |
| `node_modules/postcss`                             | 8.5.6  | 8.5.34  |
| `node_modules/glob`                                | 7.2.3  | 15.0.3  |
| `node_modules/glob/node_modules/minimatch`         | absent | 11.0.12 |
| `node_modules/test-exclude/node_modules/minimatch` | absent | 11.0.12 |
| `node_modules/@typescript-eslint/.../minimatch`    | 10.2.6 | 11.0.10 |

Two of those work in the other direction from a naive "everything went up" reading, and
that matters: `next/node_modules/postcss` **disappears** rather than being upgraded, which
is the intended effect of the override — Next stops carrying a private vulnerable copy and
resolves to the shared one. And the typescript-estree `minimatch` moved 10.2.6 → 11.0.10,
with 11.0.12 held only by the two nested copies the override targets. Nobody should read
this ledger as "six packages were upgraded"; it is "one private copy was eliminated, two
nested copies were added, three versions moved."

Also measured: `@electric-sql/pglite` is still **0.4.2**, unchanged. The near-miss below is
the reason that is checked rather than assumed.

The `postcss` override is safe by construction rather than by hope: the rest of the tree
(the root `postcss`, `autoprefixer`, `tailwindcss`, `postcss-import`) already resolved to
8.5.34. The override stops Next from keeping a private, older copy and lets it share the
one the project already builds with.

### A near-miss worth recording

An intermediate attempt deleted `package-lock.json` and re-ran `npm install`. That let npm
float **84 packages**, including `@electric-sql/pglite` 0.4.2 → 0.4.6. The upgrade broke
`test:migration-preflight` **deterministically** with:

```
error: role "postgres" already exists
```

The lockfile was restored and the change redone by removing only the specific nested
entries and running `npm install --package-lock-only`, so the diff stayed to the entries above and nothing else.

This is recorded because it is the classic false attribution: an unrelated package drifts,
a test fails, and the test gets blamed. It was not a test defect. It was an uncontrolled
dependency change, and the guard against it is the committed lockfile plus `npm ci`.

### Proof the overrides are inert for behaviour

| Check                                                                               | Result                                                  |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------- |
| Coverage                                                                            | **identical** — 89.62 / 83.57 / 79.53 / 89.62, 38 files |
| `test:migration-preflight`                                                          | pass                                                    |
| `test:migrations` (22 migrations, 34 tables, 79 indexes)                            | pass                                                    |
| `test:e2e` (145 checks)                                                             | pass                                                    |
| `test:growthos`, `test:manager-db`, `test:permission-matrix`, `test:fixture-parity` | pass                                                    |
| `typecheck`, `lint`, `build`                                                        | pass                                                    |
| `pglite` version                                                                    | **0.4.2**, unchanged from baseline                      |

## Automation

### Audit in CI

```yaml
- name: Dependency vulnerability audit
  run: npm audit --audit-level=high
```

Offline against the lockfile, so it needs no credentials and cannot be flaky. It is a
named step, not folded into another, so an advisory failure is not misreported as
something else.

### Dependabot

`.github/dependabot.yml`, two ecosystems:

- **npm**, weekly, grouped minor/patch (one reviewable PR rather than seventeen), security
  fixes opened immediately, majors for React/React DOM/Next/ESLint excluded because they
  are coupled and need the browser suite.
- **github-actions**, monthly, grouped.

The grouping is a deliberate reliability choice: ungrouped weekly automation produces a PR
queue nobody reviews, which is how dependency tooling gets switched off.

## Supply-chain gaps that remain

These are real and are **not** claimed as solved:

| Gap                                                                         | Class | Status                                                                                                                                                                                                |
| --------------------------------------------------------------------------- | ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Third-party actions pinned to tags (`actions/checkout@v4`), not commit SHAs | P3    | **Open.** A tag can be re-pointed at new code; a SHA cannot. Fixing it properly means enabling Dependabot's SHA-pinning so the pins do not go stale. Recorded as a recommendation, not silently left. |
| No `engines` field in `package.json`                                        | P4    | **Open.** Node 22 is pinned in the workflow, which is the effective source of truth.                                                                                                                  |
| No SBOM produced                                                            | P4    | **Open.** Would help a downstream consumer audit the tree. Not required by any stated criterion.                                                                                                      |
| No `npm provenance` / signed publish                                        | n/a   | Not applicable: this project publishes no packages.                                                                                                                                                   |

## What this report does not claim

- It does not claim the dependency tree is free of vulnerabilities. It claims `npm audit`,
  at the time of the run, against the advisory database, reported zero. A zero-day or an
  advisory published after the run would not appear.
- The two moderate dev-only findings were in tooling (`c8`), not in anything that ships.
  They are fixed, but the distinction matters for anyone reading the severity.
