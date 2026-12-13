# Final approval-gate report — PR #37

> **SUPERSEDED DECISION REGISTER — historic record only.** This file published register scheme F (D1–D8) in §9.
> The canonical authorization register is **`25-canonical-authorization-register.md`**.
> That register is now folded into the canonical one, which is authoritative.
> Nothing in this document is current authorization. None of D1–D8 is approved.

**Date:** 2026-12-06 · **Scope:** review only. Nothing merged, drafted/undrafted, deployed, released,
migrated, granted or backed up.
**Verdict:** **READY FOR MERGE WITH DOCUMENTED NON-BLOCKING RISKS** — no repository BLOCKER; three
HIGH findings, two of which are production-readiness (not merge) blockers.

---

## 1. Verified remote state

Established first, before trusting any prior figure.

| Item                       | Value                                                                                           |
| -------------------------- | ----------------------------------------------------------------------------------------------- |
| Branch                     | `arena/cb1c55ce-kerifem-digital-ventures`                                                       |
| Local HEAD                 | `39df235f5a11aa07a17c63df198caabe000ecfaa`                                                      |
| Remote HEAD                | `39df235` — **identical**, 0 ahead / 0 behind                                                   |
| PR headRefOid              | `39df235` — local HEAD **is** the PR tip                                                        |
| Working tree               | clean; 0 dirty paths; no stash                                                                  |
| PR #37                     | **`OPEN`**, **`draft = true`**, `MERGEABLE` / `CLEAN`, base `main`                              |
| Diff vs `main` (`89ae1e5`) | **158 commits, +40528 / −1046, 405 files**                                                      |
| Latest CI                  | run `49119541264` — **success**, `quality` 77/77 steps, `gate-a` 10/10, **0 skipped, 0 failed** |

### Two corrections to my own previous report

1. **"100 commits" was wrong.** `gh pr view` caps its commit list at 100 (REST returns 100/page).
   `gh api …/pulls/37` and `git log 89ae1e5..HEAD` both give **158**. Files (+40528/−1046/405) were
   confirmed correct against `git diff --shortstat`.
2. **The sandbox had re-cloned to the old base `89ae1e5` with a 356-file dirty tree.** I did not
   discard it blindly: `git diff` against remote showed **0 added lines** and all 57 untracked files
   already present in the remote tree, so nothing unique existed. Only then did I `reset --hard` to
   recover the pushed work. This is a recovery, not a discard — recorded because the distinction
   matters under your no-discard constraint.

---

## 2. Changed-file inventory

405 files across the PR. By area:

| Area                             | Files | Area                                                               | Files |
| -------------------------------- | ----- | ------------------------------------------------------------------ | ----- |
| `public/graphics` (image assets) | 161   | `deliverables/production-reconciliation-*`                         | 22    |
| `scripts/db`                     | 32    | `deliverables/engineering-excellence`                              | 22    |
| `docs/qa-2026-12-06`             | 27    | `supabase/migrations`                                              | 16    |
| `scripts/backup`                 | 26    | `docs/production-reconciliation-*`                                 | 13    |
| `evidence/*`                     | 14    | `scripts/browser`, `site`, `growthos`, `coverage`, `zod`, `images` | 19    |
| `app/*`, `components/*`, `lib/*` | ~20   | `public/projects`, `scripts/e`                                     | 11    |

**All review deliverables are tracked and in the PR diff** (`git diff --name-only 89ae1e5..HEAD`
confirms): `19-c1-architectural-decision.md`, `20-final-approval-package.md`,
`21-verification-phase-3-approval.md`, `22-restore-path-architecture.md`,
`23-final-merge-readiness-review.md`, plus `evidence/c1-verification-2026-12-06/*` (3 files) and
`evidence/final-verification-2026-12-06/*`. Nothing generated is missing from the PR: the only
ignored artefacts present locally are `.next/`, `next-env.d.ts`, `*.tsbuildinfo` and a
`recovery-report-*.md`, all correctly ignored.

---

## 3. Final diff review — findings

| Claim under review                                     | Verified? | Evidence                                                                                                                          |
| ------------------------------------------------------ | --------- | --------------------------------------------------------------------------------------------------------------------------------- |
| DR census added (`tables_in_catalog_but_not_exported`) | **YES**   | `dr-drill.mjs:203`, `coverageOk` at `:633`, `ok` at `:639`, exit at `:705` gated on all four                                      |
| Exit cannot be swallowed                               | **YES**   | exactly two `process.exit`: `:215` (fatal) and `:705` (terminal, gated). No later status rebuild                                  |
| Missing-PGBIN fails closed                             | **YES**   | `mutation-guards.test.mjs:430` `ok: false`; override only via `MUTATION_GUARDS_ALLOW_NO_PG` (`:420`, `:481`)                      |
| CI orders install before guards                        | **YES**   | parsed from committed YAML: install index **60**, guards index **61**; resolves `initdb`, `::error::` hard-fail, exports `PGBIN`  |
| 12-criterion comparison present                        | **YES**   | `22-…md`, rows 1–12 all present (Prettier padded the cell widths)                                                                 |
| Runbook §0a accurate                                   | **YES**   | `docs/backup-recovery-runbook-2026-12-01.md:13`; names all four scripts; canonical = Path A                                       |
| All new env vars documented                            | **YES**   | `test:env-example` exit 0, `problems: 0`; `MUTATION_GUARDS_ALLOW_NO_PG` at `.env.example:96–102`                                  |
| No production execution path                           | **YES**   | no hardcoded production target in any changed script; `restore.mjs:36` throws on the production ref; `storage.mjs:141` refuses it |
| No privilege escalation                                | **YES**   | 0 `service_role` grants on the four C1 tables; revocation intact at `20261123040000_…`                                            |
| Deliverables tracked                                   | **YES**   | all five numbered deliverables in the diff                                                                                        |

### Finding: **Gate B is referenced but never defined** — MEDIUM

`Gate A` is defined (`20-…md` Bucket 3) and runs as a real CI job (`gate-a`). **`Gate B` appears
exactly 3 times and is never defined**: the title of `20-…md`, a commit message, and one range
reference. It has **no** CI job (`gate-b`/`GATE_B` match 0 times in workflows/scripts). Reading the
corpus, "Gate B" evidently means _the C1 decision_ (Bucket 5), but no document says so — so a reader
meeting "Gate B" cannot tell whether it is a test, a decision, or a gate that should have run and
did not.

### Finding: **conflicting `D`-number registries** — HIGH

Three incompatible schemes are in the tree:

| File                                                   | Scheme                                                                                                                       |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| `20-final-approval-package.md` Bucket 7                | **Canonical:** D1 C1 migration · D2 `growth_maintenance` creds · D3 disposable drill · D4 rotate key · D5 first backup       |
| `15-final-approval-recommendation.md` (historic)       | formerly D3 purge-hardening · D4 nine migrations · D5 ledger · D6 `migration repair` · D7 renumber · D8 merge · D9 fix M1–M4 |
| `21-verification-phase-3-approval.md`                  | D6 merge · **D7 ratify restore paths**                                                                                       |
| `23-final-merge-readiness-review.md` (mine, now fixed) | had D5=disposable drill, D5a, D6=migrations                                                                                  |

`**D7**` therefore means _"renumber migrations"_ in one document and _"ratify the restore paths"_ in
another. **For an authorisation register this is dangerous**: the phrase "approve D7" was ambiguous about whether
you are renumbering production migrations or ratifying documentation. Fixed for `23`; §9 below
publishes one canonical register.

### Finding: **PostgreSQL 17.12 production vs 16.2 drill** — HIGH (production readiness)

Verified live, read-only: production `server_version = 17.12`. The drill and Gate A use **16.2**
(locally confirmed; CI installs `postgresql-16`). `backup.mjs:194` _records_ `serverVersion` but
**nothing enforces compatibility** — `restore.mjs` has no version guard at all.

Impact: restoring a 17.12 archive with a 16.x `pg_dump`/`pg_restore` is **not supported** (clients
refuse newer server versions). A real recovery against production must use 17.x client binaries,
which have never been exercised. The 16.2-vs-17.12 pairing is stated in
`21-…md:30` but the _operational consequence_ is not documented anywhere.

---

## 4. CI and test evidence

Environment: Node **v22.22.3**, npm **10.9.8**, PostgreSQL **16.2**, clean checkout of `39df235`.

| Check                             | Result                                 |
| --------------------------------- | -------------------------------------- |
| 21 suites                         | **21/21 exit 0**, `suites=21 failed=0` |
| Mutation guards                   | **15/15**, 0 skipped                   |
| Gate A                            | **57 passed, 0 failed**                |
| Gate A, no binaries               | **exit 42** (failure, not skip)        |
| DR drill (clean)                  | exit 0, **28/28**, 0 failures          |
| lint / typecheck / format / build | 0 / 0 / 0 / 0                          |
| E2E                               | **145 checks, 0 failures**             |
| `npm audit`                       | **0 vulnerabilities**                  |
| `test:env-example`                | exit 0, 0 problems                     |

CI `49119541264`: `quality` **77/77 steps, 0 skipped, 0 failed**; `gate-a` 10/10. The mutation-guard
step is step **63**, immediately after PostgreSQL install at **62** — the ordering fix is live in CI,
and it executed (not skipped) this run.

**Unverified, stated plainly:** I could not read the CI job log to confirm which PostgreSQL _major_
Gate A used in CI (artifact download blocked by network policy; log API returned empty). CI installs
`postgresql-16`, so 16.x is the expectation, but I did not observe it.

---

## 5. DR completeness and M4 regression protection

The M4 guard was tested for being **load-bearing**, not merely present. I removed `coverageOk` from
both the `ok` field and the exit gate in `dr-drill.mjs`, then ran the guards:

```
MUTANT: coverage removed from ok + exit gating
"a forged manifest cannot make the DR drill green when the export omits a table"
  ok: false   detail: "a forged manifest must not hide an omitted table"
GUARD_EXIT = 1
```

Restored and confirmed clean (`git status` 0 paths). **The guard fails when the fix is removed**, so
it genuinely protects the M4 case. Full matrix:

| Mutation                               | Before fix                   | After fix                   |
| -------------------------------------- | ---------------------------- | --------------------------- |
| M0 clean                               | exit 0, 28/28                | exit 0, 28/28               |
| M1 populated table removed             | exit 1, 27/28                | exit 1                      |
| M2 **empty** table removed             | exit 1, 27/28                | exit 1                      |
| M3 manifest omits table                | exit 1, kinds `completeness` | exit 1                      |
| M4 **forged manifest + omitted table** | **exit 0 — false green**     | **exit 1, kind `coverage`** |

---

## 6. Restore architecture

**Recommendation (not authorisation): Path A — `backup.mjs`/`restore.mjs` — canonical; Path B —
`logical-backup.mjs`/`replay.mjs` — verification instrument only.** Neither deleted nor disabled.
Rationale and the 12-criterion table: `22-restore-path-architecture.md`.

**Path A is not yet a demonstrated recovery capability.** It has never run against a real Supabase
project, and the version gap in §3 is unresolved. "Canonical" designates _which path to invest in
and document_, not _which path is proven_.

**Remaining ambiguity I could not resolve by inspection:**

- `restore.mjs` invokes `pg_restore` several times, so `--single-transaction` gives **per-call**
  atomicity, not whole-procedure atomicity. It prints `INCOMPLETE:` on failure (measured: 35 tables
  committed) but cannot roll back. Path B _is_ atomic. The runbook states Path A's guarantees but
  does not state this residual risk in the recovery steps themselves — only in §0a/`22`.
- `restore.mjs` uses `--no-owner`, so a restored database is owned by the restoring role. Faithful
  for a disposable drill, silently divergent if ever used as a production recovery target.

---

## 7. C1 / D1 status

**Design B is NOT implemented.** Verified: `actor_kind` appears in **no** file under
`supabase/migrations/`, `scripts/`, `lib/`, `app/` or `components/`. It exists only as a design
script in `evidence/c1-verification-2026-12-06/c1-designs.mjs`. It is **not resolved**.

Separated as required:

- **(A) Verified production facts** — 5 triggers `tgenabled='O'`; `service_role` has **0**
  privileges on the four tables; all four tables 0 rows; `auth.users` 1 row; server 17.12.
- **(B) Isolated test evidence** — `c1-correction.mjs` and `c1-designs.mjs`, **9/9 each**, PostgreSQL
  16.2, three independent layers each failing when removed.
- **(C) Repository implementation** — only the files in §2. **No C1 migration exists.**
- **(D) Proposed D1 architecture** — Design B (`actor_kind user|system` + check constraint + deferred
  FK). Awaiting D1. Not applied.
- **(E) Actions needing separate authorisation** — §10.

No migrations, grants, DDL, DML or privilege changes were applied. The deliberate `service_role`
revocation stands; I did not restore it.

---

## 8. Production-readiness limitations

1. **No production backup exists.** Nothing in this branch is a recovery point.
2. **No restore has ever run against Supabase.** Gate A is a local 16.2 rehearsal.
3. **Version mismatch (§3)** — production is 17.12; the toolchain is 16.2 with no compatibility guard.
4. **Path A restores are not atomic across the procedure** and can leave a partially-written target.
5. **`auth` is deliberately excluded** from the artifact; placeholder-first is mandatory (nine NOT
   NULL FKs into `auth.users`).
6. **Attribution during restore is unresolved** — replaying with audit triggers live fails on
   `actor_id` (C1, D1 pending).
7. **Backups are not scheduled** — the workflow's schedule was suspended 2026-12-01; it is
   `workflow_dispatch` only, so no backup is currently being produced automatically.

Points 3, 4 and 7 are operationally material and are **not** fixed by merging.

---

## 9. Merge-risk findings

### BLOCKER — none

No finding blocks the repository merge. Nothing in the PR executes against production, and no test
can pass vacuously (verified: the M4 guard fails when its fix is removed; 0 skipped CI steps).

### HIGH

| #   | Finding                                                          | Evidence / files                                                                                      | Impact                                                                                      | Blocks merge?               | Blocks prod readiness?                | Remediation / acceptance                                                                     |
| --- | ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | --------------------------- | ------------------------------------- | -------------------------------------------------------------------------------------------- |
| H1  | Two restore paths, differing guarantees, previously undocumented | `docs/backup-recovery-runbook-2026-12-01.md` §0a; `22-…md`                                            | Operator could use Path B for an incident and get weaker guarantees                         | **No** — fixed in-diff      | No                                    | **Requires D7 ratification** (governance)                                                    |
| H2  | Path A never executed against real Supabase                      | `20-…md` Bucket 3; `21-…md:30`                                                                        | Recovery capability is unproven for the actual target                                       | **No**                      | **Yes**                               | Requires **D3** (disposable project drill). Cannot be closed in-repo                         |
| H3  | Production 17.12 vs toolchain 16.2; **no version guard**         | live query `17.12`; CI installs `postgresql-16`; `backup.mjs:194` records, `restore.mjs` has no check | A 16.x `pg_restore` cannot restore a 17.12 archive; recovery would fail at the worst moment | **No** (no production path) | **Yes**                               | Add a client/server version compatibility check + document the 17.x requirement; then **D3** |
| H4  | Conflicting `D`-number authorisation registries                  | `15-…md`, `20-…md`, `21-…md`, `23-…md`                                                                | The identifier `D7` resolved to two different actions (renumber migrations vs ratify docs)  | **No**                      | No — but affects authorisation safety | Resolved by the canonical register below; **adopt it**                                       |

### MEDIUM

| #   | Finding                                                      | Impact                                     | Blocks merge? | Remediation                                                                                   |
| --- | ------------------------------------------------------------ | ------------------------------------------ | ------------- | --------------------------------------------------------------------------------------------- |
| M1  | **Gate B referenced, never defined**; no CI job              | Reader cannot tell if a gate was skipped   | No            | Define Gate B explicitly as the C1 decision, or rename the references                         |
| M2  | `restore.mjs` not atomic across calls; leaves partial target | Failed recovery can commit half a database | No            | Document in the recovery steps; consider a single `pg_restore` invocation or explicit cleanup |
| M3  | `restore.mjs --no-owner` divergence                          | Restored ownership differs from production | No            | Operational note before D3                                                                    |
| M4  | Gate A fixture (35 tables) ≠ production shape (28)           | Gate A pass is not a fidelity claim        | No            | Already documented in `22-…md` §2                                                             |
| M5  | C1 attribution ambiguity persists                            | System vs user actors indistinguishable    | No            | **D1**                                                                                        |

### LOW

- `pg_dump`/`pg_restore` version coupling not enforced (`restore.mjs` has no guard). _(subsumed by H3)_
- `.env.example` advisory: `SUPABASE_PUBLISHABLE_KEY` documented but not directly matched by the scan.
- 13 allow-listed "unexamined" env vars; none load-bearing.

### INFORMATIONAL

- `.env.example:9` carries the production project URL. `SUPABASE_URL` is a **public** client
  identifier, not a secret, and Vercel builds need it — not a leak. Recorded because it will draw a
  scanner alert.
- Pre-existing `service_role` grants on `site_analytics_*`, `enquiries`, `enquiry_metrics()`,
  `purge_site_analytics()`, `growth_campaign_attribution` — intended, none on the four C1 tables.

### Canonical authorisation register (adopt this)

| ID     | Action                                                 | Nature                             |
| ------ | ------------------------------------------------------ | ---------------------------------- |
| **D1** | Apply the C1 migration (Design B)                      | production DDL + role provisioning |
| **D2** | Provision `growth_maintenance` credentials             | credential change                  |
| **D3** | Disposable Supabase project: real backup→restore drill | creates/destroys a project         |
| **D4** | Rotate the legacy `service_role` key                   | credential change                  |
| **D5** | First off-site production backup                       | production read + write            |
| **D6** | Merge PR #37 and end DRAFT                             | your decision                      |
| **D7** | Ratify Path A canonical / Path B instrument            | governance only                    |
| **D8** | Apply the ten unapplied migrations                     | production DDL                     |

The D1–D8 register in this document is itself now folded into `25-canonical-authorization-register.md`, which is authoritative. The historical D6–D9 numbering in `15-…md` and `21-…md` is superseded there.

---

## 10. Actions requiring your authorisation

**None performed.** Each needs explicit approval: **D1–D5, D7, D8** as registered in §9, plus
**D6** (merge). Explicitly excluded and not to be re-granted: any `service_role` privilege on the
C1 tables.

Please decide H3's remediation (version guard) before or alongside D3 — a drill with 16.x binaries
against 17.12 production would fail for a reason unrelated to the code, and could be misread as a
code defect.

---

## 11. Decision

**READY FOR MERGE WITH DOCUMENTED NON-BLOCKING RISKS.**

No BLOCKER exists. The merge is safe because nothing in this branch executes against production, and
the guarantees the branch claims are demonstrated by red states: the M4 guard fails when its fix is
removed, Gate A exits 42 without binaries, and the mismatch guard fails closed without PostgreSQL.

Two HIGH findings are **production-readiness** blockers, not merge blockers — H2 (never drilled against
Supabase) and H3 (17.12 vs 16.2 with no version guard). A third, H1 (undocumented restore paths), is
fixed in-diff and needs D7 ratified. H4 (ambiguous D-numbers) is resolved by the register in §9.

PR #37 remains **OPEN** and **DRAFT**. Awaiting your explicit approval.
