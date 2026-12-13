# Final merge-readiness review — PR #37

> **SUPERSEDED DECISION REGISTER — historic record only.** This file's register (scheme E) is folded into
> **`25-canonical-authorization-register.md`**, which is authoritative. Nothing here is current authorization.

**Date:** 2026-12-06 · **Reviewer:** Arena agent, independent pass from a clean checkout
**Branch:** `arena/cb1c55ce-kerifem-digital-ventures`
**HEAD = origin HEAD:** `8708a78` · **PR #37:** `OPEN`, **draft**, `MERGEABLE`/`CLEAN`, base `main`,
100 commits, **+40183 / −1046**, 404 files
**Last CI:** run `49117103622` — **success**, 0 failed steps, **0 skipped** steps, jobs `quality` and `gate-a`

---

> **Erratum (added during the approval-gate review, `39df235`):** the header and §2 state
> "100 commits, +40183 / −1046, 404 files". Those figures were wrong in two ways.
> `gh pr view` caps its commit list at **100** (the REST API returns 100 per page), so
> "100 commits" was a pagination artefact, not a count — the true range is **158 commits**.
> The additions/files figures were also taken before this document itself was committed.
> Correct for `39df235`: **158 commits, +40528 / −1046, 405 files**, confirmed by
> `git diff 89ae1e5..39df235` and `gh api repos/…/pulls/37`. The conclusions in this document
> do not depend on those figures; the numbers are corrected here rather than silently edited.

---

## 1. Executive recommendation

**READY FOR MERGE WITH DOCUMENTED NON-BLOCKING RISKS.**

The repository changes are safe to merge. They are not safe to _operate_ as a production recovery or
attribution system yet, and this document does not claim otherwise.

What changed the verdict during this review: two defects that would have let the merge land with a
false guarantee were found and closed, and both were proven red before and green after.

- **A false green in the DR completeness check.** A manifest forged in the same direction as a
  truncated export produced `ok: true`, `failures: []`, exit 0. Fixed with an independent
  catalog-vs-export census; a guard now fails without the fix.
- **A guard that never ran in CI.** It reported `ok: true` with `detail: "SKIPPED — PGBIN not set"`
  and executed _before_ CI installed PostgreSQL, so it had never once exercised the decision it
  existed to protect. It now fails when it cannot run, and CI runs it after the install.

Both were invisible to a "does CI pass" reading, which is why the standing rule — _a guarantee must
be demonstrated by a red state when broken_ — mattered here.

Merging is safe because every remaining risk is either **documented**, **blocked behind a decision
the owner has not granted**, or **outside the code** (production operations). No unresolved risk can
be tripped by merging: nothing in this branch executes against production.

**Do not merge on this decision alone.** The PR is **DRAFT** and must stay open until the owner
approves. The three decisions in §7 require the owner, not a merge.

---

## 2. Exact state

| Item               | Value                                                                      |
| ------------------ | -------------------------------------------------------------------------- |
| Branch             | `arena/cb1c55ce-kerifem-digital-ventures`                                  |
| HEAD / origin HEAD | `8708a78` (0 ahead, 0 behind)                                              |
| Working tree       | clean; no stash; no untracked artefacts omitted                            |
| PR #37             | `OPEN`, **`draft = true`**, `MERGEABLE`, `mergeStateStatus = CLEAN`        |
| Diff vs `main`     | 100 commits, +40183 / −1046, 404 files                                     |
| CI                 | `49117103622` success — `quality` 77/77 steps, 0 skipped; `gate-a` success |
| Base commit        | `89ae1e5`                                                                  |

## 3. Commits introduced by this review

| Commit    | Files | Change                                                                                                                                                                         |
| --------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `3949af9` | 5     | Independent coverage census in `dr-drill.mjs`; guard that fails without PostgreSQL plus an anti-forgery guard; CI ordering fix; `22-restore-path-architecture.md`; runbook §0a |
| `8708a78` | 1     | Documents `MUTATION_GUARDS_ALLOW_NO_PG` in `.env.example`                                                                                                                      |

`8708a78` exists because CI **failed** on `3949af9`: `test:env-example` requires every variable read
by code to be documented, and the new opt-out was not. That is the gate working — recorded here
rather than quietly amended, because a review that only shows its own greens is not a review.

Phase 3's commit `2bcc6ca` (8 files, +1459/−3) was already pushed and is unchanged.

---

## 4. DR completeness — the correction, verified

### The defect

`compareManifest` builds the manifest **and** parses the export in the same process. A manifest wrong
in the same direction as the export therefore agrees with it. Proven, not theorised:

```
mutation: missingTables.length = 0   +   growth_prospects omitted from data-export.sql
before fix:  ok: true   completeness_ok: true   failures: []   exit 0
             tables_covered_by_export: 27 / tables_in_schema: 28
```

`rowCensus` missed it because the omitted table was **empty** — the one case a row-count census
cannot see. Nothing else looked.

### The fix

`rowCensus` now computes, from the catalog and the export independently, which tables one has that
the other lacks, and reports `tables_in_catalog_but_not_exported` /
`tables_exported_but_not_in_catalog`. This signal never passes through the manifest, so the two
cannot vouch for each other. It feeds `coverageOk`, the `ok` field, the exit code, and a
`{kind: 'coverage'}` failure.

After the fix, the identical mutation:

```
exit 1 · completeness_ok: true · failure kinds: ['coverage']
catalog-minus-export: ['public.growth_prospects']
```

### Mutation matrix — real PostgreSQL 16.2

| #   | Mutation                                             | Expected | Measured                                                              |
| --- | ---------------------------------------------------- | -------- | --------------------------------------------------------------------- |
| M0  | none                                                 | green    | **exit 0**, 28/28, 0 failures                                         |
| M1  | remove **populated** table (`site_analytics_events`) | red      | **exit 1**, 27/28                                                     |
| M2  | remove **empty** table (`growth_prospects`)          | red      | **exit 1**, 27/28                                                     |
| M3  | manifest omits the table (both sides agree)          | red      | **exit 1**, `structure: true`, `data: true`, kind `completeness`      |
| M4  | **forge manifest + omit table**                      | red      | before: **exit 0 (FALSE GREEN)** → after: **exit 1**, kind `coverage` |

M3 and M4 are the load-bearing pair. M3 proves the completeness check is independent of structure and
data; M4 proves the _new_ census is independent of the manifest. Without M4 the fix would have been
untested against the exact attack it was written for.

### The failure cannot be swallowed

`dr-drill.mjs` has exactly one terminal `process.exit` (line 668) and one fatal exit (line 197). The
terminal exit is gated on `structureOk && dataOk && completenessOk && coverageOk`, so a coverage
failure reaches the exit code by construction. There is no later report-generation step that rebuilds
the status.

### The guard now exercises the real decision

The guard previously pushed `{ok: true, detail: 'SKIPPED — PGBIN not set'}` — a vacuous pass — and
ran **before** CI's PostgreSQL install. Now:

- a missing toolchain is a **failure**, overridable only by `MUTATION_GUARDS_ALLOW_NO_PG`, which is
  documented in `.env.example` and must stay unset;
- CI installs PostgreSQL (step 62) **then** runs the guards (step 63) and hard-fails if `initdb` is
  missing;
- verified locally: without `PGBIN` the guard reports `ok: false` and the suite exits 1; with `PGBIN`
  it is 15/15, none skipped.

`verify.yml` parsed: install at index 60, guards at 61 — guards after install, confirmed.
CI run `49117103622`: **step 62 success (install), step 63 success (guards), 0 skipped**.

---

## 5. Restore-path recommendation

Full comparison: `deliverables/production-reconciliation-2026-12-12/22-restore-path-architecture.md`.

**Canonical supported recovery path: A — `backup.mjs` / `restore.mjs`** (`pg_dump --format=custom`).
It is the only path that produces a recoverable artifact without an external SQL channel, it captures
the schema natively rather than re-implementing it, and it is the path the recovery runbook documents
and the production authorisation already contemplates.

**Path B — `logical-backup.mjs` / `replay.mjs` — is a verification instrument, not a recovery
mechanism**, by its own source header. Keep it: it drills at production's exact shape and is the only
harness that exercises the C1 audit triggers during a replay.

**Neither is deleted or disabled.** D7 is a governance decision.

### Gap found and fixed

No runbook distinguished the two. `docs/backup-recovery-runbook-2026-12-01.md` documents `restore.mjs`
only, and **no** `docs/*.md` mentioned `logical-backup`, `replay.mjs` or `dr-drill` at all. An
operator could have used Path B for a recovery and received different guarantees without knowing.
The runbook now opens with **§0a** stating which path is canonical, what the other is for, and that
figures from one are not claims about the other.

### A fidelity distinction worth stating plainly

The two drills run against **different databases**, both correctly:

|                                               | Fixture                             | tables / policies / functions / triggers |
| --------------------------------------------- | ----------------------------------- | ---------------------------------------- |
| Path A (Gate A)                               | full 23-migration chain             | 35 / 34 / 22 / 19                        |
| Path B (drill)                                | exactly what production has applied | 28 / 15 / 15 / 5                         |
| **Live production** (read-only, this session) | —                                   | **28 / 15 / 15 / 5**                     |

Path B's fixture matches production exactly. Path A's is production **plus** the ten migrations
production has never received. A result from one is not a result about the other.

---

## 6. C1 / D1 separation

**(A) Verified production facts** — read-only, no writes:
five triggers `tgenabled = 'O'`; `service_role` holds **zero** privileges on the four tables; all
four tables have 0 rows; `auth.users` has 1. Layers: L1 `created_by` default, L2 audit `actor_id`,
L3 non-deferrable FK.

**(B) Isolated reproduction** — `evidence/c1-verification-2026-12-06/` — `c1-correction.mjs` and
`c1-designs.mjs`, **9/9 each, exit 0**, PostgreSQL 16.2. Three independent layers each shown to fail
when removed.

**(C) Repository changes implemented** — only what §3 lists. No C1 migration exists.

**(D) Proposed architecture awaiting D1** — **Design B** (`actor_kind` `user|system`, distinguishing
the three auth contexts rather than assuming they are identical).

> **Design B is NOT implemented.** Verified this session: no `actor_kind` in
> `supabase/migrations/`, `scripts/`, `lib/` or `app/`; no C1 migration exists. It exists **only** as
> a design script in `evidence/`. **It is not resolved, and must not be described as resolved.**

**(E) Production operations needing separate authorisation** — §8.

### Design A vs B

| Criterion                                     | Design A (status quo)                               | Design B (`actor_kind`)                            |
| --------------------------------------------- | --------------------------------------------------- | -------------------------------------------------- |
| Attribution integrity                         | A system actor is indistinguishable from a user     | `user \| system` makes the three contexts explicit |
| Actor identity                                | `auth.uid()` is `null` under service-role, silently | The null is represented, not conflated             |
| Authorization boundaries                      | Unchanged                                           | Unchanged — RLS untouched                          |
| RLS                                           | Works today                                         | Works, no policy change required                   |
| Trigger behaviour                             | Five triggers fire with a null actor path           | Fires with an explicit `system` kind               |
| FK integrity / auditability / maintainability | Fine; the ambiguity is _semantic_, not structural   | Slightly more state, materially clearer audit rows |

Design B is a modelling improvement, not a security fix: no current defect is caused by its absence.
Nothing is blocked on it. **D1 remains ungranted.**

**Privileges confirmed intact:** the deliberate `service_role` revocation stands
(`20261123040000_growthos_restrict_service_role.sql` unchanged). No migration grants `service_role`
on the four tables — the only `service_role` grants in the tree are on `site_analytics_events`,
`site_analytics_sessions`, `enquiries`, the `enquiry_metrics()` function, `purge_site_analytics()`
and `growth_campaign_attribution` (all pre-existing, all intended). No grants, DDL or DML were applied
to production by this review.

---

## 7. Independent verification — measured

Environment: **Node v22.22.3**, **npm 10.9.8**, **PostgreSQL 16.2**, clean checkout of `8708a78`.

| Check                                                                         | Result                                                  |
| ----------------------------------------------------------------------------- | ------------------------------------------------------- |
| 21 suites                                                                     | **21/21 exit 0**, `suites=21 failed=0`                  |
| Mutation guards                                                               | **15/15**, none skipped (was 14; +1 anti-forgery guard) |
| Gate A (real `pg_dump`/`pg_restore`)                                          | **57 passed, 0 failed**                                 |
| Gate A without binaries                                                       | **exit 42** — a failure, not a skip                     |
| DR drill (clean)                                                              | **exit 0**, 28/28 tables, 0 failures                    |
| `test:security-remediation`                                                   | exit 0, 16 assertions                                   |
| Migration tests (`migrations`, `atomicity`, `preflight`, `permission-matrix`) | all exit 0                                              |
| `verify:package` / `verify:ledger-sql` / `verify:extension-schema`            | exit 0 (19 / 10 / 5)                                    |
| Coverage gate (adversarial)                                                   | exit 0, 8 assertions                                    |
| Lint                                                                          | exit 0, 0 errors                                        |
| Typecheck                                                                     | exit 0                                                  |
| Build                                                                         | exit 0                                                  |
| E2E                                                                           | **145 checks, 0 failures**                              |
| Dependency audit                                                              | **0 vulnerabilities**                                   |
| `test:env-example`                                                            | exit 0, 0 problems                                      |

Per-suite assertion counts: `migrations` 19, `production-fidelity` 7, `baseline-fidelity` 13,
`base-schema-single-source` 7, `privilege-regression` 8, `loose-sql-provenance` 10,
`threat-model-facts` 12, `purge-hardening` 19, `anon-grant-guard` 12, `ledger-integrity` 6,
`logical-completeness` 18, `dr-drill` 30, `security-remediation` 16, `default-privilege-owners` 5,
`schema-inventory` 6, `verify:package` 19, `verify:ledger-sql` 10, `verify:extension-schema` 5,
`coverage-gate` 8, `backup` 6, `backup:scenarios` 13.

### Investigation of skips and suppressed errors

- **Zero suites reported an empty assertion count** — every suite has a non-zero count above.
- **Zero skipped steps in CI** (`49117103622`: 77/77 executed). The previous run's skips were a
  consequence of an earlier step failing, not independent skips.
- **One suppressed error found and reviewed:** `migration-atomicity.test.mjs:220`
  `await db.exec('rollback;').catch(() => {})` — a cleanup rollback inside a catch that has already
  recorded `failed = true`; the following assertions (`failed === true`, `after === 0`) are what carry
  the claim. Justified, not masking.
- **No test passes merely on exit 0** — the exit codes above are backed by parsed assertion counts,
  and the DR guard was demonstrated red before being accepted as green.

### Notable CI catch (recorded, not hidden)

CI run `49115089589` **failed** on `3949af9` at "Environment variable documentation": the new opt-out
was read by code but absent from `.env.example`. Fixed in `8708a78`. The next run,
`49117103622`, is fully green.

---

## 8. Risks

### BLOCKER — none.

### HIGH

| #   | Risk                                                                                                                                                                                                           | Status                                                                                        |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| H1  | Two restore paths with different guarantees, previously undocumented                                                                                                                                           | **Fixed** — §0a in the runbook; `22-restore-path-architecture.md`. Needs **D7** ratification. |
| H2  | The pg_dump recovery path has **never run against a real Supabase project** — Gate A proves it against a local PostgreSQL 16.2 cluster. Production `auth` surface, extensions and role layout remain unproven. | **Open, unavoidable without authorisation (D5).** Documented.                                 |
| H3  | A failed Path A restore can commit partially (`--single-transaction` applies per call, and the tool makes several). Measured: 35 committed tables left behind.                                                 | **Mitigated** — prints `INCOMPLETE:`. Not eliminated.                                         |

### MEDIUM

| #   | Risk                                                                                                                 | Status                                                      |
| --- | -------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| M1  | Path A's drill fixture (35 tables) is not production's shape (28); a Gate A pass is not a production-fidelity claim. | Documented in `22-…md` §2.                                  |
| M2  | `restore.mjs` uses `--no-owner`, so the restoring role owns restored objects — a real divergence from production.    | Recorded by the drill; needs an operational note before D5. |
| M3  | C1 attribution ambiguity (system vs user actor) persists.                                                            | **D1 pending.** Design B specified, not implemented.        |
| M4  | The ten unapplied migrations are unproven in production.                                                             | Out of scope; ordering proven locally only.                 |

### LOW

`pg_dump`/`pg_restore` version coupling (16.2 assumed, matching not enforced at runtime) ·
`.env.example` advisories: `SUPABASE_PUBLISHABLE_KEY` documented but not directly matched by the scan;
13 variables allow-listed as "unexamined" (`NODE_ENV`, `CI`, `PATH`, …, `BACKUP_WORKFLOW_RUN_ID`) —
none load-bearing for a guarantee.

### INFORMATIONAL

The `service_role` grants on `site_analytics_*`, `enquiries`, `enquiry_metrics()`,
`purge_site_analytics()` and `growth_campaign_attribution` are pre-existing and intended; none touch
the four C1 tables.

---

## 9. Production recovery limitations

1. **No production backup has been taken.** Nothing here constitutes a recovery point.
2. **The recovery path has not been executed against Supabase.** Gate A is a local PostgreSQL 16.2
   rehearsal; the `auth` schema is excluded and must pre-exist (placeholder-first), and nine NOT NULL
   FKs into `auth.users` make that mandatory.
3. **Restores are not atomic across the whole procedure** (H3).
4. **`auth` credentials are deliberately never in the artifact** — a standing owner decision, not an
   omission to be fixed.
5. **The logical path is not a recovery mechanism.** It cannot restore without an external SQL channel.
6. **Attribution during restore is unresolved** — replaying with audit triggers live fails on
   `actor_id` (C1, D1 pending).

---

## 10. Actions requiring separate authorisation

None performed. Each requires explicit owner approval:

| ID     | Action                                                        | Why it is separate                        |
| ------ | ------------------------------------------------------------- | ----------------------------------------- |
| **D1** | Apply the C1 migration (Design B)                             | production DDL + role provisioning        |
| **D2** | Provision `growth_maintenance` credentials                    | credential change                         |
| **D3** | Disposable Supabase project: real backup→restore drill        | creates and destroys a project            |
| **D4** | Rotate the legacy `service_role` key                          | credential change                         |
| **D5** | Take the first off-site production backup                     | production read + write to a destination  |
| **D6** | Merge PR #37 and end DRAFT                                    | your decision, not a recommendation       |
| **D7** | Ratify Path A as canonical, Path B as verification instrument | governance only, no code change           |
| **D8** | Apply the ten unapplied migrations                            | production DDL                            |
| —      | Re-grant any `service_role` privilege on the C1 tables        | **deliberately revoked — do not restore** |

The identifiers above are the canonical registry (D1–D5 as defined in
`20-final-approval-package.md` Bucket 7; D6–D8 added here). **This table supersedes the
D-numbering used in `15-final-approval-recommendation.md` and `21-verification-phase-3-approval.md`,
which reuse D6–D9 for different decisions** — see `24-final-approval-report.md` §9. An earlier
revision of this document used D5/D5a/D6 in a way that collided with the canonical registry; that
was corrected here rather than left to be misread as an authorisation.

---

## 11. Decision

**READY FOR MERGE WITH DOCUMENTED NON-BLOCKING RISKS.**

The code is safe to merge: tests are load-bearing, the false green is closed and guarded against
regression, CI executes every guard rather than skipping it, and the documentation risk that could
have led an operator to the wrong recovery path is fixed. The remaining risks are production-operation
risks, and merging this branch does not execute any of them.

The branch does **not** make the system production-ready for recovery or attribution. Those require
D1, D5 and D7. The PR stays **OPEN and DRAFT** until the owner approves.
