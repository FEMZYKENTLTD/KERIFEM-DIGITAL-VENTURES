# Final approval package — Gate A (executable), Gate B (a decision milestone, not a CI job), and the owner decision

> **SUPERSEDED DECISION REGISTER — historic record only.** This file's `D`-numbering (D1–D5) is scheme C.
> The canonical authorization register is **`25-canonical-authorization-register.md`**.
> Its D1–D5 happen to match the canonical meanings, but Bucket 7 is no longer the authority.
> Nothing in this document is current authorization. None of D1–D8 is approved.

**Date:** 2026-12-06 · **Branch:** `arena/cb1c55ce-kerifem-digital-ventures` · **PR #37 OPEN + DRAFT**
**No production writes were performed at any point.** Investigation was read-only throughout.

This document separates **seven** distinct things that are easy to conflate: what was fixed in the
repository, what was verified on a real PostgreSQL server, what was verified through real
`pg_dump`/`pg_restore`, what production defects remain, the C1 architectural recommendation, what
merge approval depends on, and what production authorisations are still needed.

---

## Bucket 1 — Verified repository fixes

These are code changes in the repository, each proven by a test that was **observed failing before
the fix and passing after**. None describes production.

| #   | Fix                                                                                                                                                                                                                                                                          | How it was verified                                                                                                                  |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | `local-pg-integration.sh` applied loose `supabase/*.sql` **before** the migrations, so the drill died on `relation "public.enquiries" does not exist` (exit 3) and _never reached `pg_dump`_. Now the enquiries baseline is applied first and skipped in the migration loop. | `npm run test:backup:pg` went from **exit 3** to **exit 0** ("ALL STAGES PASSED").                                                   |
| 2   | `restore.mjs` reported only `FAILED:` on a failed restore, even when the target had been left half-written. It now also prints an explicit `INCOMPLETE:` line telling the operator the target is not in a known-good state.                                                  | Gate A check 10. Reverting the fix reproduces `FAIL failed restore left 35 committed tables but did NOT report an incomplete state`. |

The Gate A script itself was also hardened after it produced **three vacuous passes and one
mis-ordered assertion** — see §Bucket 3, "Defects found in the gate itself".

## Bucket 2 — Actual PostgreSQL verification

Real server, not a substitute implementation, not the Node driver.

| Evidence                                                                               | Result                                                                                                                                                 |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| PostgreSQL server **16.2** (`pip download pgserver` → full tree incl. client binaries) | `postgres`, `pg_dump`, `pg_restore`, `psql` all report **16.2**                                                                                        |
| `npm run test:backup:pg` (disposable cluster, 23 migrations, loose SQL)                | **exit 0** — 34 policies, 82 indexes, 21 functions restored; 4 rows; tricky values intact; RLS non-owner 0 / owner 4 / anon 0; `auth` absent from dump |
| `npm run test:backup:full`                                                             | **exit 0** — storage drill SHA-256 `e4877630426660dcda040084341d5374a3cc19a091f16b0956a6cf6555f48383`                                                  |
| `npm run test:backup` (7 unit suites)                                                  | **exit 0**                                                                                                                                             |
| Earlier campaign: real PostgreSQL **17.4** harness                                     | 9/9                                                                                                                                                    |
| Earlier campaign: `test:e2e`                                                           | 145 passed, 0 failed                                                                                                                                   |

## Bucket 3 — `pg_dump` / `pg_restore` verification (Gate A)

**New:** `scripts/backup/test/pg-dump-restore-gate.sh` (`npm run test:backup:gate`), wired into
`.github/workflows/verify.yml` as **"Gate A — pg_dump/pg_restore round-trip"**.

**Local result: `GATE A: 57 passed, 0 failed`, exit 0** — against PostgreSQL **16.2**, using the
repository's own `backup.mjs` → `.kern` → `restore.mjs` path.

Isolation and shape: disposable `initdb` cluster on port 5601; source database built from the
fixture + enquiries baseline + loose `supabase/*.sql` + all migrations; representative seed data
including a dedicated `public.gate_identity_probe` table with **both** an `GENERATED ALWAYS AS
IDENTITY` and a `GENERATED BY DEFAULT AS IDENTITY` column plus a user trigger; separate **empty**
`gate_dst` database as the restore target; independent `psql` verification (never the tool's own
report) of:

- **tables** — name sets identical (35)
- **rows** — every table, per-table counts, not just one probe table
- **indexes** (83), **constraints** (209), **foreign keys** (37), **policies** (34), **functions** (22)
- **triggers** (19) and **`tgenabled` states** — `O`, `D`, `R`, `A` compared as `name:tgenabled`, asserted **non-empty**
- **ownership** — per-table owner identical
- **identity semantics** — `attidentity`, `NOT NULL` and default compared; asserted **non-empty** (10 identity columns restored, including `a` and `d` side by side)
- **sequence state** — names identical, and `last_value` continuity proven by real inserts
- **real inserts** — into `ALWAYS` identity: explicit value **rejected**; into `BY DEFAULT`: explicit value **accepted**; two plain inserts produce ids **greater than the pre-existing max**, and the sequence keeps advancing
- **foreign-key integrity** — orphan insert rejected on a FK created for the probe, so the result cannot be corrupted by an unrelated NOT NULL column
- **`auth` exclusion** — absent from `pg_restore --list`, and no constraint referencing `auth` survives
- **`auth` as a STRUCTURE dependency** — a bare database fails in `pg_restore`'s **pre-data** phase with `schema "auth" does not exist` (30 tables created before the abort), plus 9 foreign keys into `auth.users` — the data-phase half
- **injected failed restore** — a wrapper at the `pg_restore` binary boundary lets real objects be created, then aborts: exit non-zero, **35 committed tables left behind**, and the tool now reports `INCOMPLETE:`

### Fail-closed behaviour (required, and proven)

| Condition                              | Result                                                 |
| -------------------------------------- | ------------------------------------------------------ |
| No binaries on `PATH`                  | `GATE A CANNOT RUN: missing binaries: …` → **exit 42** |
| `PGBIN` pointing at an empty directory | same, listing all seven missing tools → **exit 42**    |

The CI step converts **exit 42 into a job failure** with an explicit annotation
("the pg_dump/pg_restore path is UNVERIFIED"). There is no `continue-on-error`, no `if:`, and no
`|| true` on that step, so it cannot skip-to-pass.

### Defects found in the gate itself, and fixed

The gate initially reported green while proving nothing. Each is now guarded:

1. `text || "char"` and `text || boolean` are type errors, and `psql -At` sends errors to stderr —
   so two toggled checks compared `[]` against `[]` and printed **PASS**. Fixed with explicit casts,
   `-q`, stderr folding, and an `assert` that **fails when both sides are empty**.
2. The pre-existing `max(always_id)` was read _after_ the probe inserts, so "new id > max" could never hold.
3. The FK probe picked the first FK in the database (`growth_activity.actor_id`, NOT NULL) and
   reported an FK failure that was really a NOT NULL failure.
4. The failure target was a bare database, so the restore aborted on the `auth` dependency rather
   than the injected failure — the injection was proving nothing.

Mutation testing confirms the guards bite: reintroducing the ambiguous cast, emptying the identity
query, adding `--schema-only` to the restore, or removing the `INCOMPLETE:` report each turn the
gate **red**. Reverting the `restore.mjs` fix reproduces the failure exactly.

## Bucket 4 — Remaining production defects

**C1 — HIGH — non-JWT writes to prospects/evidence/tasks fail.** Audit triggers and
`created_by uuid not null default auth.uid()` require JWT claims. Machine contexts (SQL scripts,
`psql`, `supabase db push`, restores) have none. **The UI is not broken** — `requireOwner()` supplies
the claims. Three layers: the NOT NULL default, the audit trigger, and a **non-deferrable** FK to
`auth.users`. Decision in Bucket 5; **not applied**.

**Documentation defect — corrected.** `docs/backup-recovery-runbook-2026-12-01.md` described the
`auth.users` exclusion only as a **COPY-phase** problem (nine NOT NULL FKs). Gate A check 9b shows
it is also a **structure-phase** problem: `pg_restore` aborts while creating tables, before any row
is copied, because defaults and function bodies call `auth.uid()`. An operator following the old
text could believe the placeholder is needed only for data. The runbook now states both phases and
warns against reusing a target from a failed restore.

**`auth.users` exclusion — documented and handled safely.** The exclusion stands (owner decision).
Gate A proves its absence is _safe to detect_ and that the failure mode is explicit rather than
silent corruption. The placeholder-first procedure remains mandatory for rows that name a human.

## Bucket 5 — C1 architectural decision (this is "Gate B" — a decision milestone, not a CI job)

Full document: **`19-c1-architectural-decision.md`** (3 options × 8 criteria).

**Recommendation: Option 3 — a dedicated `growth_maintenance` role** with table-scoped grants,
**no `BYPASSRLS`**, plus an explicit `actor_kind` (`'user'`/`'system'`) on `growth_activity`, a
check constraint binding `actor_kind` to `actor_id`, and the `auth.users` FK made
**`deferrable initially deferred`**.

Why not the others, briefly:

- **Option 1 (user-context only)** works by impersonating a human, so machine writes are recorded as
  though the owner performed them by hand. A ledger that answers the wrong question confidently.
- **Option 2 (service-role / admin path)** **reverses a deliberate security decision** —
  `20261123040000_growthos_restrict_service_role.sql` revoked exactly these privileges on purpose —
  and `BYPASSRLS` would make every policy on those tables decorative. It also does not fix
  `auth.uid()`, which reads a session GUC, not the role.

Option 3 requires **one migration** (five statements of substance) plus role provisioning and one
explicit RLS policy adjustment for the machine path. **No `service_role` grant is added; no existing
constraint is weakened or dropped** — `actor_kind` is new, and the FK is relaxed in _timing_, not in
_enforcement_.

## Bucket 6 — Merge approval requirements

### CI evidence: run `49077461296` on `4d1b2f3` — **fully green**

| Job       | Result      | Failed steps | Skipped steps |
| --------- | ----------- | ------------ | ------------- |
| `gate-a`  | **success** | 0            | **0**         |
| `quality` | **success** | 0            | **0**         |

Run duration ~26 minutes. That near-miss matters: the preceding run `49075224537` was **cancelled**
because `quality` hit its 25-minute cap — the mutation guards, now genuinely executing the PGlite
scenarios, pushed the job from failing fast to ~21+ minutes. The cap was raised to 45 in `4d1b2f3`.
Without that change the green state would have been intermittent for a reason unrelated to any
defect.

Earlier confirmation, same shape: run `49073401686` on `38113b1` — also green, 0 failed, 0 skipped.

| Job       | Result      | Failed steps | Skipped steps |
| --------- | ----------- | ------------ | ------------- |
| `gate-a`  | **success** | 0            | **0**         |
| `quality` | **success** | 0            | **0**         |

This is the first run in which **nothing was skipped**. Specifically:

- `gate-a` step 5 "Locate or install PostgreSQL server and client binaries" — **success**
- `gate-a` step 6 "Gate A — pg_dump/pg_restore round-trip" — **success**
- `quality` step 62 "Mutation guards (the checks can fail)" — **success** (was failing on `b7a20d1`)
- `quality` step 63 "Install disposable PostgreSQL server" — **success** (previously skipped)
- `quality` step 74 "Database security drill (disposable, synthetic data)" — **success** (previously
  skipped, so `pg_dump` had never run in CI)

Gate A therefore now runs **twice** in CI with real binaries: once as its own job against native
`pg_dump`/`pg_restore`, and once inside the existing security drill.

### What changed since the last package

Three CI-evidence findings, all fixed:

1. **Gate A was being skipped.** As a step inside `quality` it sat after ~74 others, so an unrelated
   earlier failure skipped it — skip-to-pass arriving from the outer workflow rather than the
   script. It is now an independent `gate-a` job with no `needs:` and no `if:`.
2. **"Mutation guards" had been failing** on `b7a20d1` and earlier, and that is what skipped the
   PostgreSQL install and the drill. The cause was not the guarantee under test: the harness copies
   the repo without `node_modules` and relies on `NODE_PATH`, **which ESM ignores**, so every
   PGlite-backed scenario died on `Cannot find package '@electric-sql/pglite'` before reaching the
   mutated code. The guard was testing its own broken environment. Fixed by symlinking the real
   `node_modules` into the sandbox; now 13/13.
3. **The gate's own checks were initially vacuous** (see Bucket 3) — four defects fixed, each
   confirmed by re-introducing the bug and watching the gate turn red.

### Still outstanding before merge approval

1. **C1 remains open.** A HIGH product defect is not a blocker for these repository fixes, but it
   must not be reported as resolved. It needs decision **D1**.
2. **Merge gate M-1 stands** (previously cited as "D9" — see
   `25-canonical-authorization-register.md` §4) — no claim of production recovery readiness or "complete production backup
   verification". What is verified is the archive path against disposable clusters with real
   binaries on PostgreSQL 16.2. Production has not been restored from, or backed up to, anything in
   this work.
3. PR #37 stays **OPEN + DRAFT**; commit history preserved, nothing merged.

## Bucket 7 — Production execution authorisations still required

None of these were performed, and none is requested piecemeal:

| ID     | Action                                     | Nature                                 |
| ------ | ------------------------------------------ | -------------------------------------- |
| **D1** | Apply the C1 migration (Option 3)          | Production DDL + role provisioning     |
| **D2** | Provision `growth_maintenance` credentials | Credential change                      |
| **D3** | Supabase disposable-project restore drill  | Creates and destroys a project         |
| **D4** | Rotate the legacy service-role key         | Credential change                      |
| **D5** | Take the first off-site production backup  | Production read + write to destination |

---

## Exact commit range

- Baseline for the accepted closure work: **`94c5256`**
- `0374b05` — "Restore usability: B1-B4 fixed, and each fix mutation-tested"
- `b7a20d1` — "Identity semantics, whole-restore atomicity, green board, real PostgreSQL"
- `46d66ea` — "Gate A: real pg_dump/pg_restore verification, and Gate B C1 decision"
- `0abb38c` — "Gate A runs as its own job; fix a mutation guard that could never pass"
- `ba010bf` — "Gate A: locate a complete PostgreSQL tree before reaching for apt"
- `38113b1` — "Mutation guards: link node_modules into the sandbox so the mutants really run"
- `9538d18` — "Record CI evidence: run 49073401686 green, zero skipped steps"
- `4d1b2f3` — "CI: raise the quality job timeout, it is now at the boundary"

**Gate A range: `b7a20d1..4d1b2f3`. Gate A verified green in CI: run `49077461296`.**
Gate B is **not** a CI result — it is the C1 decision milestone, defined in
`26-gate-b-definition.md`, and it maps to **D1** in `25-canonical-authorization-register.md`.
It is currently OPEN.
Full workstream range from the accepted baseline: **`94c5256..4d1b2f3`**.

## Owner decision summary

**What changed and is safe to accept:** the drill that never reached `pg_dump` now runs and passes;
a real `pg_dump` → `.kern` → `pg_restore` round trip is verified against PostgreSQL 16.2 on all
fifty-seven checks, and the gate **fails loudly** if the binaries are missing or any check is
incomplete. On failure the restore tool now tells the operator the target is incomplete instead of
leaving them to guess.

**What it found:** a genuine gap in the recovery runbook (the `auth` dependency bites at schema
creation, not just at row copy), and a genuine bug in the restore tool's failure reporting.

**What it recommends:** fix C1 with a narrow maintenance role that keeps RLS in force and records
`actor_kind` explicitly — not by re-granting `service_role`, and not by impersonating the owner in
scripts.

**What CI now proves:** run `49073401686` is green end to end with zero skipped steps — Gate A as
its own job, plus the pre-existing security drill that had never actually executed `pg_dump`.

**What it asks for:** nothing yet. One thing stands between this and merge: C1 must either be fixed
under **D1** or explicitly accepted as a known HIGH defect. Production authorisations remain with
the owner.
