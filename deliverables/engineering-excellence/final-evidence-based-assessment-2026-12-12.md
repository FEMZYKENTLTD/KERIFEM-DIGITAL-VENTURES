# Final evidence-based assessment — 2026-12-12

Every criterion below carries: the original finding and where it came from, the exact
remediation, the files and commit, the command run and what it actually printed, the
adversarial check performed, and what remains.

Baseline for this phase: `50e6dae`. Head: `577ec38`. Nine commits, tree clean.

**Status vocabulary, used strictly:**

- **PASS** — executed in this environment, output quoted, and a mutation proved the check
  can fail.
- **PARTIAL** — executed, but part of the property cannot be established here.
- **FAIL** — established as not working.
- **NOT APPLICABLE** — the criterion does not apply to this architecture, with the reason.
- **UNVERIFIED** — cannot be executed from this environment. Never used for anything that
  was tested and passed.
- **EXTERNAL BLOCKER** — requires production credentials or owner authority. Documentation
  completeness does not change this label.

---

## 1. E2E port-collision risk — **PASS**

| Aspect           | Detail                                                                                                                                                                                                                                                                                                     |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Original finding | A docs-only commit failed CI and passed on re-run with no change (`48669784659`). Reported as "app did not start".                                                                                                                                                                                         |
| Root cause(s)    | Two, and the second was not the one on the label. (1) Fixed ports. (2) **`fetch` had no timeout anywhere**, so the startup poll blocked forever against a listening-but-silent socket — which made the `EADDRINUSE` retry **dead code**.                                                                   |
| Remediation      | `listen(0)` in the mock; `reservePort()` for the app; `timedFetch` + `AbortSignal.timeout(REQUEST_TIMEOUT_MS)` on `get`/`postJson`/`postBoundForm` + 2 upload paths; EADDRINUSE retry; process-group kill.                                                                                                 |
| Files / commit   | `scripts/e2e/full-workflow-check.mjs`, `scripts/e2e/mock-supabase.mjs`, `scripts/e2e/isolation.test.mjs` — `f3a4c69`, hardened `120fba7`                                                                                                                                                                   |
| Commands         | `npm run test:e2e-isolation` → 9 checks pass · `npm run test:e2e` → **145/145** · 4 concurrent runs → 8 distinct ports, 0 stale processes · forced collision → recovered in ~19 s, 145/145 · missing build → exit 1 in 78 ms                                                                               |
| Adversarial      | 5 mutations caught (first version missed non-awaited arrows). **A 6th attack defeated the original check and is fixed in `120fba7`**: 999999999 ms timeout passed, because the check verified the shape of the fix, not its effect. Now both the call-site argument and the constant's bound are asserted. |
| Remaining        | None known. Browser suites are a separate, documented gap.                                                                                                                                                                                                                                                 |

## 2. Migration reliability — **PASS**

| Aspect           | Detail                                                                                                                                                                                                                                                                                                                                                         |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Original finding | 8 of 21 migrations had no transaction wrapper; a mid-file failure left a half-built schema, so a retry failed for a different reason than the first attempt.                                                                                                                                                                                                   |
| Measurement      | Executed statement-by-statement against a shaped database: relations **1 → 2** on `growthos_foundation` failing part-way. Whole-file `exec` reported **0 debris** because PGlite wraps multi-statement strings in an implicit transaction — the measurement method had to be corrected before the defect was visible.                                          |
| Remediation      | All 10 unwrapped migrations wrapped in `begin; … commit;`. **Behaviour-preserving, verified not assumed**: schema fingerprint identical before and after, `0bd2fe53…`, 122 relations / 304 columns / 79 indexes / 34 policies / 20 functions.                                                                                                                  |
| Classification   | Re-runnable **12/22**; atomic-but-not-repeatable **10/22**; **non-atomic 0/22** (was 8). The 10 are accepted forward-only — a second apply is _supposed_ to fail, and now it fails cleanly. No `IF NOT EXISTS` blanket-concealment applied.                                                                                                                    |
| Files / commit   | 10 migration files, `scripts/db/migration-atomicity.test.mjs`, `scripts/db/probe-rerun.mjs` — `0f1db8a`, `4ef588b`                                                                                                                                                                                                                                             |
| Commands         | `test:migration-atomicity` → **5/5** · `test:migrations` → `PASS all 22 migrations apply on a fresh database`, 79 indexes · `test:rerun-audit` → nonAtomic 0                                                                                                                                                                                                   |
| Adversarial      | Unwrapping one migration fails the suite and names the file. A comment that merely mentions `begin;` is rejected. `probe-rerun` previously exited **99** regardless of result — it leaked a PGlite handle per migration and was killed at timeout — so its exit code carried no information; now 0 unless the dangerous class is non-empty, and wired into CI. |
| Remaining        | `probe-rerun`'s `inExplicitTransaction` predicate is `/^begin;/m`, weaker than the atomicity test's statement splitter. Redundant guard; recorded, not exploitable.                                                                                                                                                                                            |

## 3. Production security investigation — **PASS (investigation) / EXTERNAL BLOCKER (state)**

| Aspect                                          | Detail                                                                                                                                                                                                                                                                                                                                                                                                       |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Sources reconciled                              | `deliverables/13`, `15`, `17`, `21`; redacted capture `docs/qa-2026-12-06/evidence/production-baseline-2026-12-10.json` (digest `700898e2…`)                                                                                                                                                                                                                                                                 |
| Findings                                        | anon TRUNCATE on 15 tables; 16 relations open to anon (one is a `security_invoker` view that fails closed with 42501, so effective 15); RLS forced on 0 of 28 tables; broad default privileges; `purge_site_analytics` executable by anon/authenticated with `search_path=public`; ledger mismatch on 9 of 17 production versions                                                                            |
| **Real defect found here**                      | The release package claimed migration `09` "also alters default privileges". **No migration in the repository contained an `alter default privileges` statement at all.** Migration `09` fixes the 16 open relations; the 17th would be born open. This is the difference between fixing an incident and fixing its cause, and it was the only substantive error in the security package.                    |
| Remediation                                     | New `20261201000010_default_privilege_hardening.sql`: revokes anon table/sequence/function defaults and authenticated table/function defaults; **keeps** `service_role` EXECUTE (the retention job is its only caller — losing it breaks pruning silently) and the `postgres` owner grant (SECURITY DEFINER functions reach tables through it). Role-existence guards so it still applies on a bare cluster. |
| Files / commit                                  | `supabase/migrations/20261201000010_…`, `scripts/db/security-remediation.test.mjs` — `528b35e`                                                                                                                                                                                                                                                                                                               |
| Commands                                        | `test:security-remediation` → **15/15** (10 at `528b35e`, +5 at `ea89ef1`). Measured before/after on a shaped database: `anon_exec true→false`, `auth_exec true→false`, `svc_exec true` (retained), `cfg search_path=public → ""`, `prosecdef true` (preserved), `anon_grants 14→0`, `anon_destructive_rels → 0`.                                                                                            |
| Adversarial                                     | Removing the anon table-default revoke fails the suite. A later migration re-granting anon everything is caught at 245 grants / 34 destructive relations.                                                                                                                                                                                                                                                    |
| Remediation SQL, rollback, verification queries | `deliverables/21` §6–§9 — exact SQL, per-statement rollback notes, and 7 post-migration verification queries                                                                                                                                                                                                                                                                                                 |
| **Still open**                                  | Production itself is unchanged. All of it needs owner execution. **`supabase_admin`'s default privileges are proven unreachable from the executing role** — see §3a.                                                                                                                                                                                                                                         |

### 3a. Production state — now VERIFIED, not inferred

Six read-only catalog queries were run against project `enhvqlqsuulfjyvmqxxv` on
2026-12-12. Full record: `live-production-verification-2026-12-12.md`. No DDL, DML, grant,
migration, backup or credential change was performed.

| Claim                                               | Result                            | Verdict               |
| --------------------------------------------------- | --------------------------------- | --------------------- |
| anon can execute `purge_site_analytics`             | `anon=true`, `authenticated=true` | **CONFIRMED**         |
| anon TRUNCATE on 15 tables                          | **15**                            | **CONFIRMED exactly** |
| 16 relations open to anon                           | **16**                            | **CONFIRMED exactly** |
| RLS forced                                          | 28 tables, **0 forced**           | **CONFIRMED**         |
| Ledger mismatch                                     | 17 entries, **0 from December**   | **CONFIRMED**         |
| `growth_campaign_attribution` is `security_invoker` | `security_invoker=true`           | **CONFIRMED**         |
| `enquiries` not client-readable                     | anon/auth SELECT `false`          | **CONFIRMED**         |

**One finding is worse than documented, and it corrects my own commit `528b35e`.**
`pg_default_acl` returns **six** rows for `public`, not three: both `postgres` **and**
`supabase_admin` own defaults, and both carry `anon=arwdDxtm` on tables. And:

```
select current_user, pg_has_role(current_user,'supabase_admin','member'), rolsuper
-- postgres | false | false
```

`postgres` is neither a member of `supabase_admin` nor a superuser, so
`alter default privileges for role supabase_admin ...` **fails**. Migration `10` closes the
`postgres`-owned half of the hole and **cannot** close the other. It narrows the gap; it
does not close it. That residual is an **external blocker** requiring `supabase_admin`
access, and the exact three SQL statements are recorded in the migration header.

**One earlier inference is disproved.** Reporting described anon exposure as effectively 15
because the `security_invoker` view fails closed. The view and its setting are confirmed,
but `security_invoker` protects the view's own reads and says nothing about the
`SECURITY DEFINER` function that the same unauthenticated role can execute. The two are
independent surfaces; the view does not reduce the total. Correct statement of the risk:
**anon can truncate 15 application tables and execute the analytics purge — availability
and integrity, not confidentiality.** `enquiries` is genuinely not client-readable, and
"customer data is leaking" would be false.

## 4. Production backup blocker — **PARTIAL**

| Aspect                 | Detail                                                                                                                                                                                                                                                                                                                                      |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Original finding       | G-01: no production backup has ever been created and restored.                                                                                                                                                                                                                                                                              |
| What was wrong before  | This environment has no `initdb`, so `test:backup:pg` and `test:backup:full` exit 42. That was recorded as an unavoidable skip. It was not: `pgserver` supplies the real binaries.                                                                                                                                                          |
| Now executed           | Encrypted backup → sha256 read-back → restore into a **second empty database** → schema, row counts, unicode/multiline round-trip, RLS as `anon` and as `authenticated`.                                                                                                                                                                    |
| Independent check      | The test trusted `restore.mjs`'s own `tables: source=34 target=34`. It now counts with `psql` against **both** databases and compares the sorted **table-name set**. Renaming one restored table passes every count check — including `restore.mjs`'s report — and only the name comparison catches it (`TABLE NAME SET MISMATCH`, exit 1). |
| Result                 | tables 34=34, policies 34=34, indexes 82=82, functions 21=21, name sets identical, row counts 4=4, tricky values intact, RLS: non-owner 0 / owner 4 / anon 0                                                                                                                                                                                |
| Files / commit         | `scripts/backup/test/local-pg-integration.sh`, `scripts/coverage/suites.mjs` — `4a62a50`                                                                                                                                                                                                                                                    |
| **Still open**         | A backup taken from production after the last write, stored off-host, checksum recorded independently, restored into a **disposable hosted project** and diffed against the committed schema digest. None of it can be done here; none of it has been. **G-01 remains P0 EXTERNAL BLOCKER.**                                                |
| Authorization required | `pg_dump` against production, retrieval of the backup encryption key, and creation of a disposable restore project. See `deliverables/21` §5.                                                                                                                                                                                               |

Documentation completeness in `deliverables/19`/`21` does **not** change this label.

## 5. Dependency and coverage controls — **PASS**

| Aspect           | Detail                                                                                                                                                                                                                                                                                                                                                                                 |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dependencies     | Live `npm audit` on this commit: **0** vulnerabilities, production and dev. `@override`-affected entries: 6, not the "7" two deliverables claimed. Composition matters: `next/node_modules/postcss 8.4.31` is **removed** (the point of the override), two nested `minimatch` copies are **added**, three versions moved. `@electric-sql/pglite` still **0.4.2**, checked not assumed. |
| Files / commit   | `dependency-and-supply-chain-report.md`, `remediation-log.md` — `e8cd368`                                                                                                                                                                                                                                                                                                              |
| Coverage         | **89.62 / 83.57 / 79.53 / 89.62**, 38 files, 28 measured suites. Floors 89/83/79/89 + 50 per file. Unchanged throughout — no number moved to make a gate pass.                                                                                                                                                                                                                         |
| Gate testability | The gate hardcoded its summary path, so it could only ever see the real summary and had never been shown to reject anything. Path is now injectable.                                                                                                                                                                                                                                   |
| Adversarial      | `test:coverage-gate` 7/7: rejects a total-only summary, too few files, a missing required module, a sub-floor total, a single low file, and a lowered floor; plus a control that a healthy summary passes. **5 mutations against the gate itself all caught.**                                                                                                                         |
| Files / commit   | `scripts/coverage/check.mjs`, `check.test.mjs` — `e8cd368`                                                                                                                                                                                                                                                                                                                             |
| Remaining        | Critical uncovered paths are unchanged and documented per-file with waivers that state a reason (`lib/brevo.ts`, `lib/growth/research/safe-https.ts`). No artificial coverage added.                                                                                                                                                                                                   |

## 6. Deliverable accuracy — **PASS**

Corrected against the current commit, all verified by grep that zero stale instances remain:

| Stale claim                                     | Actual                                                                             | Count   |
| ----------------------------------------------- | ---------------------------------------------------------------------------------- | ------- |
| "21 migrations → 35 tables"                     | 22 migrations → 34 tables, 79 indexes                                              | 9 files |
| "8 non-atomic migrations"                       | 0 non-atomic                                                                       | 1       |
| "11 of 21 re-runnable"                          | 12 of 22                                                                           | 1       |
| "7 lockfile entries changed"                    | 6, one a removal                                                                   | 2       |
| G-18 "PARTIALLY MITIGATED … ports remain fixed" | FIXED `f3a4c69`, and the cause was the missing `fetch` timeout, not the fixed port | 1       |
| "24 measured suites"                            | 28                                                                                 | 1       |

The G-18 row is the most instructive: it was not merely out of date, it was **wrong about
the cause**, and would have sent a reader to change port allocation when the actual defect
was an unbounded `fetch`.

## 7. Independent audit — **PARTIAL (structural limitation)**

`deliverables/engineering-excellence/second-independent-audit-2026-12-12.md`, commit
`577ec38`. Attacks rather than readings, against the four references.

- **One attack succeeded:** the 31-year abort timeout (`120fba7`).
- **Five held:** comment decoy on `begin;`, decoy `begin;` without a wrapper, a later
  migration re-granting anon, and the rename-based restore attack.
- **Limitation stated, not hidden:** the same agent wrote the code and the audit. No agent
  in this session can mark its own remediation independently verified, and this document
  does not.

## 8. Independent workstreams — **PARTIAL**

Work was separated by concern (database/migrations, security, backup, testing/CI,
docs/accuracy) and each produced its own commits and tests. What was **not** achieved is
genuine independence: one agent performed all of it, and cross-review was self-review. The
mitigation used throughout was adversarial testing — every new control was attacked until
it failed — which is a substitute for independence in the narrow sense of "the check can
fail", not in the sense of "a second party agrees".

## 9. Repository safety — **PASS**

| Check                | Result                                                                                                                                                                                                                                                |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PR #37               | **OPEN and DRAFT** — never merged, never marked ready                                                                                                                                                                                                 |
| Working tree         | **clean** (`git status --porcelain` empty)                                                                                                                                                                                                            |
| Commits              | 9, each with a message stating what was measured and what was assumed                                                                                                                                                                                 |
| Production mutation  | **none** — no migration applied, no grant changed, no data touched, no credential rotated, no deploy, no release                                                                                                                                      |
| Irreversible actions | none; every mutation test copies first and restores, verified by `diff -q`                                                                                                                                                                            |
| Secrets              | no values disclosed, referenced or stored                                                                                                                                                                                                             |
| Production queries   | 6, all `SELECT` against catalogs; **no write of any kind**                                                                                                                                                                                            |
| Sandbox reset        | Occurred mid-session (fresh clone at `89ae1e5`). Recovered via `git reset --hard origin/<branch>` — no history rewrite, no force-push. All nine commits were already pushed and intact. `node_modules` and ignored `coverage/` recreated by `npm ci`. |

## 10. Remaining open items — stated, not resolved

| ID   | Item                                      | Class                   | Why it is still open                                                                                               |
| ---- | ----------------------------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------ |
| G-01 | No production backup created and restored | **P0 EXTERNAL BLOCKER** | Needs production credentials and a disposable hosted project                                                       |
| G-10 | Backup workflow unscheduled               | P2 OWNER DECISION       | Owner suspended it 2026-12-01                                                                                      |
| —    | Production security state unchanged       | EXTERNAL BLOCKER        | Needs owner execution of `08`, `09`, `10`                                                                          |
| —    | `supabase_admin` default privileges       | EXTERNAL BLOCKER        | **PROVEN** unreachable: `postgres` is not a member of `supabase_admin`, not superuser. Exact 3 statements recorded |
| —    | Migration ledger mismatch                 | EXTERNAL BLOCKER        | Owner decision; ordering blocker for any pending migration                                                         |
| O-01 | No health endpoint                        | P3 OPEN                 | Would need a real need first; recorded                                                                             |
| O-02 | No observability/error tracking           | P3 OPEN                 | External service decision                                                                                          |
| O-03 | No rollback runbook for production        | P2 OPEN                 | Cannot be written honestly without a restore that has run                                                          |
| G-14 | Single aggregate CI job                   | P3                      | Design decision                                                                                                    |
| G-15 | 9 files > 500 LOC                         | P3 ACCEPTED             | Splitting changes nothing measurable                                                                               |
| G-16 | Actions pinned by tag                     | P3                      | Needs Dependabot SHA mode                                                                                          |
| G-17 | No `engines` field                        | P4                      | Workflow is the source of truth today                                                                              |
| —    | Browser/WebKit/a11y not run here          | UNVERIFIED              | Run in CI; non-blocking by design, which is itself a gap                                                           |

## Verdict

**Repository: READY.** Every material gap that can be closed in-repo has been, and each
closure is backed by an executed test plus a mutation proving the test can fail.

**Production operation: NOT READY.** One P0 external blocker (no production backup ever
restored), several production security conditions awaiting owner execution, and an
unresolved migration-ledger mismatch that makes applying pending migrations by normal
tooling unsafe until decided.

The distance between those two statements is not documentation. It is credentials, owner
authority, and a restore that has actually run against production. No amount of repository
work closes it, and this document does not claim otherwise.

**This assessment is not a declaration that the engagement is complete and the repository
is enterprise-ready.** It is a record of what was executed, what was measured, what was
disproved, and what remains outside this environment's reach.
