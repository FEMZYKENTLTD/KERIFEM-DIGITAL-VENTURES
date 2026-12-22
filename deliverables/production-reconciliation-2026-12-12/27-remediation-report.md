# Remediation report — register, PostgreSQL compatibility, Gate B

**Report date (prior version; not approval evidence):** 2026-12-06 · **Commit:** `e744957` · **PR #37:** `OPEN`, **draft**, base `main`
**Register status:** this report **restates, and does not replace,** the canonical authorization
register in `25-canonical-authorization-register.md`, which remains authoritative.
**Scope at report cutoff:** repository-only. No merge, no draft change, no deploy, no migration, no grant, no backup,
no recovery. At that cutoff, `supabase/` was byte-identical to `1d2cd1e`.

**Post-report update (authorization record dated 2026-12-06):** A later owner instruction
recorded authorization for D1 and D8 only. The current live ledger contains the ten
`20261201000001`–`20261201000010` rows and C1 row; see
`docs/production-migration-execution-2026-12-06.md` for read-only evidence. Exact execution time
is not established here: the report/session date is 2026-12-06, but the live database clock
returned 2026-12-20 and the generated ledger versions carry that date. D2–D7 were recorded as unauthorized in that 2026-12-06 owner instruction. No D2 credential, hosted
D3 drill, off-site backup, key rotation, or merge was performed during the original report's
investigation. A GitHub REST capture with response `Date` headers on 2026-12-20 later reports PR #37
merged at `2026-12-20T01:50:55Z`; this does not establish D6 authorization. No later D6 approval
record was identified in the reviewed repository, so authorization before that merge remains
unverified. See the current production execution report and raw API evidence.

**Owner instruction at this report's cutoff:** D1–D8 were **NOT AUTHORIZED**. That was the correct
state at cutoff, not a current instruction. D1 had passed the local disposable Supabase-shaped
PostgreSQL 17.12 test (40/40 assertions), but local verification alone did not authorize production
use. Production backup, data transfer, migration, DDL/DML, credentials, and deployment were
unperformed at that cutoff.

---

## 1. Verified remote state

| Item                     | Value                                           |
| ------------------------ | ----------------------------------------------- |
| Local HEAD = remote HEAD | `ccb78dc` (0 ahead / 0 behind)                  |
| Prior HEAD               | `1d2cd1e` — matched what was reported           |
| PR #37                   | `0PEN`, **`draft = true`**, `MERGEABLE`/`CLEAN` |
| PR totals                | **160 commits, +41722 / −1046, 414 files**      |
| Diff vs `main`           | `89ae1e5..ccb78dc`                              |

Sandbox note: the tree arrived re-cloned to `89ae1e5` again. Before touching it I verified the dirty
state had **0 added lines** against remote and **0 unique untracked files**, so aligning to
`1d2cd1e` discarded nothing. Recorded because a reset without that check would violate the
no-discard constraint.

---

## 2. Authorization register

### What was actually wrong

**Six** incompatible schemes, not three, and two collisions beyond the ones previously reported:

| Scheme | File                               | `D1`                   | `D7`                           |
| ------ | ---------------------------------- | ---------------------- | ------------------------------ |
| A      | `12-final-approval-package`        | decide the C1 fix      | re-baseline onto a new project |
| B      | `15-final-approval-recommendation` | decide the C1 fix      | renumber repository migrations |
| C      | `20-final-approval-package`        | apply the C1 migration | _(undefined)_                  |
| D      | `21-verification-phase-3-approval` | apply the C1 migration | ratify restore paths           |
| E      | `23-final-merge-readiness-review`  | apply the C1 migration | ratify restore paths           |
| F      | `24-final-approval-report`         | apply the C1 migration | ratify restore paths           |

The `D1` collision is the serious one: in A and B it is a **design decision**; in C–F it is
**production DDL**. Those require different authorizations from different people at different times.

**`D9` was orphaned.** `17-b1-b4-remediation` and `18-final-closure` both enforced "do not merge yet
(D9)", but D9 was defined only in `15`, whose table had been superseded — so two documents enforced a
condition that no current document stated.

Two further non-decision registers used the same notation: `docs/backup-acceptance-2026-12-01.md`
(D1–D5 acceptance criteria) and `deliverables/23-forensic-quality-audit-2026-12-11.md` (D1–D10 audit
criteria).

### What was done

Publishing a register in one file would not have fixed this, so the fix is four-part:

1. **`25-canonical-authorization-register.md`** — the single authority. D1–D8 plus merge gate **M-1**,
   each with canonical meaning, required authorization, owner, closing evidence and status. At the
   report cutoff, none had yet been authorized; the post-report update above records current status.
2. **Supersession banners** on `12`, `15`, `20`, `21`, `23`, `24` — each names the canonical file and
   states that nothing in the document is current authorization.
3. **The orphaned D9** restated in `17`/`18` as merge gate **M-1**.
4. **Criteria documents marked**, not renumbered — their `D`-numbers are genuinely different things.

### Canonical register at the original report cutoff (historical; current register supersedes)

The table below records the state at this report's original cutoff only. For the current owner
instruction and production state, see `25-canonical-authorization-register.md` and the production
execution report.

| ID  | Canonical meaning                                                                  | Required authorization     | Current owner/design status                     | Execution state                                                                                        |
| --- | ---------------------------------------------------------------------------------- | -------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| D1  | Apply the C1 migration (Design B)                                                  | production DDL             | NOT AUTHORIZED; design approval not established | Local disposable Supabase-shaped PostgreSQL 17.12: 40/40 checks pass; production migration not applied |
| D2  | Provision `growth_maintenance` credentials                                         | credential change          | NOT AUTHORIZED                                  | No production LOGIN/password/secret provisioned                                                        |
| D3  | Disposable project: real backup→restore drill                                      | creates/destroys a project | NOT AUTHORIZED                                  | No hosted disposable Supabase project or real Supabase backup→restore drill                            |
| D4  | Rotate the legacy `service_role` key                                               | credential change          | NOT AUTHORIZED                                  | Key not rotated                                                                                        |
| D5  | First off-site production backup                                                   | production read + write    | NOT AUTHORIZED                                  | Backup not taken; destination setup not verified                                                       |
| D6  | Merge PR #37, end DRAFT                                                            | merge                      | NOT AUTHORIZED                                  | Last observed OPEN/draft; not merged                                                                   |
| D7  | Ratify Path A (`pg_dump`) as canonical recovery, Path B as verification instrument | governance only            | NOT AUTHORIZED; not ratified                    | No canonical-path ratification; no implementation changed                                              |
| D8  | Apply the ten unapplied migrations                                                 | production DDL             | NOT AUTHORIZED                                  | Ten unapplied migrations not applied                                                                   |
| M-1 | Merge gate: fixture-parity + C1 decided                                            | none — a condition         | C1 owner decision not established               | Fixture-parity passed; C1 decision limb unsatisfied, so merge remains blocked                          |

Never to be re-granted, under any identifier: any `service_role` privilege on the four GrowthOS
tables; `migration repair`; re-baselining onto a new project.

### Enforcement, because prose has already failed once

`scripts/docs/check-authorization-register.mjs` (**6 checks**) fails if any document defines a
`D`-register without being canonical or bannered, if `D7` has two meanings, if `D9` is cited as
authority, or if criteria documents are unmarked. Wire: `npm run test:authorization-register`, and a
CI step.

**Mutation-tested:** removing the banner from `15` makes it exit **1**; restoring it exits **0**. The
check is load-bearing, not decorative.

---

## 3. PostgreSQL compatibility

### The measurement, not the reasoning

I stood up a **real PostgreSQL 17.12 server** (`@embedded-postgres/linux-x64@17.12.0-beta.19`,
matching production) next to the existing 16.2, and ran the case that matters:

```
pg_dump 16.2  ->  server 17.12
  exit 1
  pg_dump: error: aborting because of server version mismatch
  pg_dump: detail: server version: 17.12; pg_dump version: 16.2
  artifact: database.dump created at 0 bytes; pg_restore --list exit 1
```

Full matrix in `evidence/pg-compat-2026-12-06/matrix-results.txt`:

| Case                                       | Result                                                  |
| ------------------------------------------ | ------------------------------------------------------- |
| dump 16.2 → server 16.2                    | exit 0                                                  |
| **dump 16.2 → server 17.12**               | **exit 1, 0-byte artifact**                             |
| restore 16.2 → server 16.2                 | exit 0                                                  |
| restore 16.2 → server **17.12**            | **exit 0** — restoring into a newer server is permitted |
| restore into an **older** server           | **not tested** — no 15.x binaries obtainable            |
| restore 16.2 reading a 17-produced archive | **not tested** — no 17.x `pg_dump` obtainable           |

### Which comparison is correct

Not equality. PostgreSQL documents the rule precisely, and I verified it against the live server:
`pg_dump` **refuses a server newer than its own major version**, may dump older servers, and its
output loads into **newer** servers. Output is **not guaranteed** to load into an older major.

So four comparisons, with different weights:

| Comparison                               | Weight                           | Why                                                                         |
| ---------------------------------------- | -------------------------------- | --------------------------------------------------------------------------- |
| dump client vs **source server** major   | **REQUIRED** (`client ≥ server`) | the only thing PostgreSQL refuses outright                                  |
| restore client vs archive's dump client  | advisory                         | `pg_restore` applies no check; older reader of a newer TOC is a real hazard |
| restore client vs **destination server** | warn only                        | newer destination is supported                                              |
| destination vs source major              | warn only                        | down-major restore unsupported                                              |

Minor versions are never compared — within a major the format is stable, and rejecting on minor
would block legitimate recoveries.

**An equality check would have been wrong in both directions**: it would reject the supported
upgrade path (dump 17 → server 16) and the supported newer-destination restore.

### Implementation

`scripts/backup/lib/pg-compat.mjs` — the predicate, plus `readArchiveProvenance`, which pulls both
`Dumped from database version` and `Dumped by pg_dump version` out of the archive header, so a
restore-time check needs no external metadata.

| Wire          | Behaviour                                                                 | Tested                                                                                                      |
| ------------- | ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `backup.mjs`  | reads server + client version, fails at `stage=compat` **before** dumping | against the live 17.12 server: `BACKUP_EXIT=1`, message names 17.x; against 16.2: `stage=compat ok`, exit 0 |
| `restore.mjs` | reads provenance from the artifact, refuses incompatible, warns otherwise | 16-produced archive → 17.12 destination: allowed with a warning                                             |

**Tests:** `test:pg-compat` **14/14**. Two mutations prove they are load-bearing: replacing the rule
with naive equality → **1 failure**; removing the refusal → **2 failures**.

### CI now exercises production's major version

The `gate-a` job is a **16/17 matrix**. Major 17 is not in the runner's default apt sources, so the
step uses the **PGDG repository**. A new step asserts the leg actually ran the major it requested and
fails otherwise — without it the 17 leg could silently fall back to 16 and "verify" the wrong version,
which is worse than not running.

**Verified in CI — and it took three attempts, each failure worth recording.**

| Commit        | CI                | Result                                                                                                                                                                                                                                 |
| ------------- | ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ccb78dc`     | `49147366460`     | matrix added; superseded by later fixes                                                                                                                                                                                                |
| `0d011e3`     | `49148099878`     | **both legs failed.** Runner preinstalls **18**; my `sort -rV` fallback picked it, so each leg would have run 18 and reported green for a version it never touched. The new assert caught it: _"requested PostgreSQL 16 but found 18"_ |
| `e91c4e8`     | `49150617115`     | **gate-a (17) PASSED** — production's major now genuinely verified. **gate-a (16) failed**: I had gated PGDG behind `>= 17`, assuming Ubuntu still carries 16. It no longer does                                                       |
| **`e744957`** | **`49153654712`** | **success — all three jobs** (`quality`, `gate-a (16)`, `gate-a (17)`), 0 failed, 0 skipped                                                                                                                                            |

The failure mode in `0d011e3` is the one that matters: a matrix leg silently testing a different
major would have produced a green that proved nothing about the version it named. The assertion
existed precisely for that, and it fired.

### How to create and restore the production backup

- **Create** with **`pg_dump` 17.x** (client must be ≥ 17 for a 17.12 server).
- **Restore** with **`pg_restore` 17.x**; a 16.x `pg_restore` is permitted by the guard but warns,
  because it may not read a 17-era TOC.
- **Destination**: 17.x. Restoring into 16.x is unsupported.
- **Extensions / Supabase schemas**: `auth` is excluded by standing decision; nine NOT NULL FKs into
  `auth.users` make placeholder-first mandatory. Restoring Supabase extensions (`pgcrypto`,
  `uuid-ossp`, `pg_trgm`) requires them present in the target — unchanged from before, but a real
  prerequisite for D3/D5.

---

## 4. Gate B

**Determination:** Gate B is the **C1 architectural approval milestone** — a decision, not a check. It
was referenced three times and defined zero times, and one line ("Gate A + Gate B range … verified
green in CI") wrongly implied it was a CI job. No `gate-b` job, script or variable has ever existed.

Defined in **`26-gate-b-definition.md`**: owner (repository owner), required evidence (design
choice + specified migration + isolated layer evidence — all three exist), acceptance criteria, and
the boundary that _passing Gate B authorises nothing_; the DDL that follows needs D1 separately.
Gate B maps to **D1**.

**No CI job was created.** It would assert nothing until Design B exists — a vacuous green, the exact
failure mode already found twice in this review.

`20-final-approval-package` title, Bucket 5 and the CI-range line are corrected.

---

## 5. PR scope

**163 commits, +42097/−1046, 415 files.** Reviewed as a whole, not only the latest phase.

### By area

| Area                                                      | Lines     | Nature                                                                                         |
| --------------------------------------------------------- | --------- | ---------------------------------------------------------------------------------------------- |
| `scripts/`                                                | ~19,300   | backup/restore, DR drill, mutation guards, remediation harnesses, DB verification              |
| `deliverables/`                                           | ~11,700   | 27 numbered reports + engineering-excellence set                                               |
| `docs/`                                                   | ~3,900    | runbooks, QA records, acceptance criteria                                                      |
| `evidence/`                                               | ~2,900    | C1 verification, remediation, final verification, pg-compat (new)                              |
| `public/graphics`                                         | 161 files | optimised `.webp` derivatives, ~81 MB, referenced dynamically via `lib/graphics-gallery.ts:53` |
| `supabase/migrations`                                     | 16 files  | 6 added, 10 pre-existing touched                                                               |
| `.github/`, `app/`, `components/`, `lib/`, `package.json` | ~2,400    | CI jobs, UI, dependencies                                                                      |

### Architectural changes

1. **Two restore implementations; Path A is technically recommended, D7 not ratified** —
   `backup.mjs`/`restore.mjs` (pg_dump) is the recommended recovery path; `logical-backup.mjs`/`replay.mjs`
   is a verification instrument. Owner ratification remains unauthorized.
2. **DR completeness made independent of the manifest** — catalog-vs-export census plus a
   fail-closed guard.
3. **Gate A as its own job** with real binaries and `exit 42` when it cannot run.
4. **Version compatibility as a first-class predicate**, wired into both backup and restore.
5. **A single authorization register**, mechanically enforced.

### Unrelated or separable changes

| Item                                                                        | Assessment                                                                                                                                                      |
| --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 161 optimised `.webp` assets (~81 MB)                                       | **Marketing/UI work, unrelated** to backup reconciliation. Referenced and functional, but this is the bulk of the binary diff and would normally be its own PR. |
| `app/`, `components/`, `lib/` UI changes (~1,100 lines)                     | Portfolio/graphics site work, **unrelated** to the reconciliation scope.                                                                                        |
| Idempotency guards (`begin;`/`commit;`) added to 10 pre-existing migrations | Reconciliation-adjacent (replay safety), but edits **published** migrations. Defensible, worth noting.                                                          |
| `DELIVERY-STATUS-2026-12-13.md` (228 lines)                                 | Status doc; fine.                                                                                                                                               |

**No superseded or duplicated implementation found.** Both restore paths remain present by design and
neither is disabled. No duplicate basenames among deliverables.

**Historical changes that should have been separate PRs:** the 161 image assets and the ~1,100 lines
of UI work. Not split — that would rewrite history, which requires your approval.

---

## 6. Verification

Environment: Node **v22.22.3**, npm **10.9.8**, PostgreSQL **16.2** and **17.12**, at `ccb78dc`.

| Check                               | Result                     |
| ----------------------------------- | -------------------------- |
| 21 suites                           | **21/21 exit 0**           |
| Mutation guards                     | **15/15**, 0 skipped       |
| `test:pg-compat` (new)              | **14/14**                  |
| `test:authorization-register` (new) | **6/6**                    |
| Gate A                              | **57/57**, exit 0          |
| Gate A without binaries             | **exit 42**                |
| DR drill                            | exit 0, **28/28**          |
| E2E                                 | **145 checks, 0 failures** |
| lint / typecheck / format / build   | 0 / 0 / 0 / 0              |
| `test:env-example`                  | exit 0, **0 problems**     |
| `npm audit`                         | **0 vulnerabilities**      |
| `supabase/` changed                 | **0 files**                |
| `service_role` grants on C1 tables  | **0**                      |

Mutations run this phase, all restored afterwards: register banner removed → exit 1; pg-compat
equality rule → 1 failure; pg-compat refusal removed → 2 failures; `backup.mjs` against live 17.12 →
fails at `stage=compat` before dumping.

---

## 7. Files changed

**Added:** `scripts/backup/lib/pg-compat.mjs`, `scripts/backup/test/pg-compat.test.mjs`,
`scripts/docs/check-authorization-register.mjs`, `evidence/pg-compat-2026-12-06/matrix-results.txt`,
`deliverables/…/25-canonical-authorization-register.md`, `deliverables/…/26-gate-b-definition.md`,
`deliverables/…/27-remediation-report.md`.
**Modified:** `scripts/backup/backup.mjs`, `scripts/backup/restore.mjs`, `.github/workflows/verify.yml`,
`package.json`, `docs/backup-acceptance-2026-12-01.md`, `deliverables/23-forensic-quality-audit-2026-12-11.md`,
`deliverables/production-reconciliation-2026-12-12/{12,15,17,18,20,21,23,24}`.
**Commits:** `ccb78dc` (register, compat, Gate B) → `0d011e3` (register check hardened) → `e91c4e8`, `e744957` (Gate A matrix corrected).

---

## 8. Updated merge risks

| #            | Finding                                                        | Blocks merge? | Blocks prod readiness? | Status                                                                                                                      |
| ------------ | -------------------------------------------------------------- | ------------- | ---------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| H1           | Restore paths previously undocumented                          | No            | No                     | **Resolved** (runbook §0a, `22`); D7's formal owner ratification remains unauthorized                                       |
| H2           | Recovery never executed against real Supabase                  | No            | **Yes**                | **Open** — needs **D3**                                                                                                     |
| H3           | PG 17.12 vs 16.2 toolchain                                     | No            | **Yes**                | **Mitigated** — predicate + `stage=compat` + CI 16/17 matrix. Cannot be closed without a 17.x drill (**D3**)                |
| H4           | Conflicting `D`-number registers                               | No            | No                     | **Resolved** — canonical register + mechanical check; mutation-proven                                                       |
| M1           | Gate B undefined                                               | No            | No                     | **Resolved** — `26`, mapped to D1, no fake CI job                                                                           |
| M2           | `restore.mjs` not atomic across calls                          | No            | No                     | Open — documented; prints `INCOMPLETE:`                                                                                     |
| M3           | `--no-owner` divergence                                        | No            | No                     | Open — documented                                                                                                           |
| M4           | Gate A fixture ≠ production shape                              | No            | No                     | Open — documented in `22` §2                                                                                                |
| M5           | C1 attribution ambiguity                                       | No            | **Yes**                | At report cutoff: local D1 verification green; production application pending. Later applied under D1; see execution report |
| **M6 (new)** | 161 image assets (~81 MB) + ~1,100 lines UI unrelated to scope | **No**        | No                     | **Accepted as-is** — referenced and functional; splitting needs your approval                                               |
| **M7 (new)** | PG17 CI leg depends on the PGDG repository                     | No            | No                     | **Unverified from sandbox** — next CI run is the test; the leg fails loudly rather than silently testing 16                 |

**BLOCKER: none.**

---

## 9. Production-readiness restrictions

Unchanged and not addressed by this phase: no production backup exists; no restore has run against a
real Supabase project; `auth` is excluded with nine NOT NULL FKs making placeholder-first mandatory;
Path A restores are not atomic across the procedure; attribution during restore fails on `actor_id`
until D1; **backups are not scheduled** (the workflow's schedule was suspended 2026-12-01, so nothing
is being produced automatically).

New: the recovery procedure now _can_ handle 17.12 — it refuses rather than silently producing an
empty artifact — but it has still never been exercised with 17.x client binaries.

---

## 10. Authorization record and execution state (original report cutoff; superseded)

At this report's original cutoff, none of D1–D8 had been performed and the cutoff-era owner
instruction did not authorize them; earlier repository claims of authorization and D7 ratification
were superseded at that time. This historical cutoff is not the later authorization record. The
post-report update at the top of this file records subsequent D1/D8 authorization and the current
ledger evidence, with chronology qualifications. D1 had been verified in a disposable local
PostgreSQL 17.12 cluster. At the original cutoff, no production backup, data transfer, migration,
DDL/DML, credentials, merge, or deployment was performed.

---

## 11. Verdict at the original report cutoff (superseded)

**At the original report cutoff: LOCAL D1 VERIFICATION GREEN; D1–D8 UNAUTHORIZED; PRODUCTION OPERATIONS UNPERFORMED.** The later authorization record is stated at the top of this file and supersedes this cutoff snapshot.

The report's original register, version predicate, and Gate B claims remain backed by their recorded
checks. In the historical continuation, the D1 draft was applied twice in a disposable local
Supabase-shaped PostgreSQL 17.12 cluster and passed **40/40** assertions (see
`evidence/c1-verification-2026-12-06/c1-applied-migration-results.md`), including trigger attribution,
the maintenance RLS/column-grant boundary, actor FK/shape, and `service_role` denial. This did not
touch a hosted or production project. At that historical point, `supabase/` contained the D1 draft
not yet applied to production; no production migration, grant, DDL, DML, backup, credential change,
merge, or deployment had occurred.

The blanket statement that D1–D8 remain unauthorized is superseded: the top-of-file update records
later D1/D8 authorization. D2–D7 remain unauthorized. At the original cutoff, no D2 credentials,
D3 hosted Supabase backup/restore drill, D4 key rotation, D5 off-site backup, D6 merge, or D8
production migration had occurred. M6 remains an accepted out-of-scope asset payload, and M7's
PG17 CI install was unverified at that cutoff.

PR #37 was last observed **OPEN** and **DRAFT** in that historical report. D6 remained unauthorized
at that cutoff and no merge was performed during that report's turn.
