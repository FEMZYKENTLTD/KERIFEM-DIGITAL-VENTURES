# 16 — Verification evidence (exact commands and exit codes)

**Date:** 2026-12-06 · **Commit verified:** `7be58ea826f8146b5809a98fbcc37618da75a38d`
**Environment:** node v22.22.3, fresh clone, `npm ci` clean.

---

## 1. Fresh checkout

```bash
git clone --branch arena/cb1c55ce-kerifem-digital-ventures \
  /home/user/KERIFEM-DIGITAL-VENTURES /home/user/fresh-verify
cd /home/user/fresh-verify
git rev-parse HEAD   # 7be58ea826f8146b5809a98fbcc37618da75a38d
npm ci               # exit 0
```

**Environment limitation, stated so it is not mistaken for coverage:** no PostgreSQL server
binaries (`initdb`/`pg_ctl`) exist in this sandbox, so suites requiring a real cluster fall back
to PGlite. Every suite nonetheless executed real assertions — no suite reported skipped tests.

---

## 2. All 21 suites

| Suite                            | Exit | Passed | Failed | Notes                        |
| -------------------------------- | ---- | ------ | ------ | ---------------------------- |
| `test:migrations`                | 0    | —      | 0      | sequence replay              |
| `test:production-fidelity`       | 0    | 6      | 0      |                              |
| `test:baseline-fidelity`         | 0    | 12     | 0      |                              |
| `test:base-schema-single-source` | 0    | 6      | 0      |                              |
| `test:privilege-regression`      | 0    | 7      | 0      |                              |
| `test:loose-sql-provenance`      | 0    | 9      | 0      |                              |
| `test:threat-model-facts`        | 0    | 11     | 0      |                              |
| `test:purge-hardening`           | 0    | 18     | 0      |                              |
| `test:anon-grant-guard`          | 0    | 11     | 0      |                              |
| `test:ledger-integrity`          | 0    | 6      | 0      | `# skipped 0`                |
| `test:logical-completeness`      | 0    | 17     | 0      |                              |
| `test:dr-drill`                  | 0    | —      | 0      | `0 skipped` in replay report |
| `test:security-remediation`      | 0    | 15     | 0      |                              |
| `test:default-privilege-owners`  | 0    | 4      | 0      |                              |
| `test:schema-inventory`          | 0    | 5      | 0      |                              |
| `verify:package`                 | 0    | 18     | 0      |                              |
| `verify:ledger-sql`              | 0    | 9      | 0      |                              |
| `verify:extension-schema`        | 0    | 4      | 0      |                              |
| `test:coverage-gate`             | 0    | 7      | 0      |                              |
| `test:backup`                    | 0    | —      | 0      |                              |
| `test:backup:scenarios`          | 0    | 12     | 0      |                              |

**21/21 exit 0.**

---

## 3. CI registration confirmed

```
.github/workflows/verify.yml:127  run: npm run test:logical-completeness
.github/workflows/verify.yml:131  run: npm run test:dr-drill
.github/workflows/verify.yml:141  run: npm run test:ledger-integrity
scripts/coverage/suites.mjs:54    ['test:dr-drill', 'restore drill: ...']
```

The DR drill is in CI **and** in the coverage gate's measured list. Previously it was excluded
as "fails by design".

---

## 4. Vacuity checks

| Check                                                                       | Result                                                                           |
| --------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Async tests using `await test(...)` (so a rejected promise fails the run)   | `logical-completeness` 17/17, `purge-hardening` 18/18                            |
| Synchronous `node:test` suites (assertions are direct, cannot be swallowed) | `ledger-integrity` 6, `anon-grant-guard` 11                                      |
| Floating/unawaited runner calls                                             | **none found**                                                                   |
| `catch {}` blocks swallowing without failing                                | **none found** in `replay.mjs`, `data-manifest.mjs`, `ledger-integrity.test.mjs` |
| Mutation: corrupt an evidence md5                                           | `ledger-integrity` exits **1**; restored → **0**                                 |

**One genuine swallow exists in production code, not tests:** `enableUserTriggers` catches
re-enable failures and logs a warning (defect B3). It is reported, not hidden.

---

## 5. Adversarial mutations re-run

| Mutation                                                | Suite              | Expected | Result                                    |
| ------------------------------------------------------- | ------------------ | -------- | ----------------------------------------- |
| Edit a migration recorded as content-identical          | `ledger-integrity` | fail     | **exit 1**                                |
| Renumber a repository migration to production's version | `ledger-integrity` | fail     | **exit 1**                                |
| Delete the gmail sequence revoke                        | `ledger-integrity` | fail     | **exit 1**                                |
| Corrupt an evidence digest                              | `ledger-integrity` | fail     | **exit 1**                                |
| Revert to the one-table export                          | `dr-drill`         | fail     | **ok:false, covered 1/28, 318 rows lost** |
| Fail the second table of a two-table replay             | replay             | observe  | **not atomic — see B2**                   |
| Make trigger re-enable fail                             | replay             | observe  | **restore still returns success — B3**    |
| Insert after restore without explicit id                | replay             | observe  | **duplicate key — B1**                    |

The last three mutations did **not** correspond to an existing guard. That is the finding: the
suites test data equality, not database behaviour.

---

## 6. Live production inspection (read-only)

| Query                                                   | Result                                                                                                                        |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Triggers on the four tables                             | 5, all `tgenabled = O`, all non-internal                                                                                      |
| Audit function owners                                   | `postgres`, `SECURITY DEFINER`, `search_path = ''`                                                                            |
| `growth_activity.actor_id`                              | `attnotnull = true`                                                                                                           |
| `growth_activity_actor_id_fkey`                         | → `auth.users(id)`, **`condeferrable = false`**                                                                               |
| Table grants                                            | `service_role`: **none** on all four; `authenticated`: SELECT / INSERT / UPDATE per table; `growth_activity`: **SELECT only** |
| `growth_evidence.created_by`, `growth_tasks.created_by` | `NOT NULL DEFAULT auth.uid()`, FK → `auth.users(id)`, non-deferrable                                                          |
| Cycle constraints                                       | `projects→opportunities`, `projects→proposals`, `proposals→opportunities`, **all non-deferrable**; **no cycle exists**        |
| Schema object counts                                    | 28 tables, 1 view, 6 sequences, 15 functions, **67 indexes**, 179 constraints, 5 triggers, 15 policies, 28 RLS-enabled        |
| Index breakdown                                         | 33 constraint-backed + 34 standalone → matches the 34 the replay reports                                                      |

**No DDL, DML, grant, migration, repair, backup or restore was executed against production.**
