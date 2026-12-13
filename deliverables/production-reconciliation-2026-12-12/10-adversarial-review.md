# 10 — Independent adversarial review

**Date:** 2026-12-13
**Scope:** Priority 8. An attempt to break the work in this branch rather than confirm it.

This review was performed by the same agent that wrote the code under review. That is a real
limitation and it is stated first because it is the most important caveat in the document: a
genuinely independent reviewer would probe differently and would probably find different
things. What follows is an adversarial _process_ — mutate the artefacts, see what survives —
not an adversarial _author_.

**The rule this document follows:** report surviving mutations and failed tests honestly. A
review that lists only what was fixed is a marketing document.

Provenance classes: **VERIFIED IN ISOLATED TEST** / **REPOSITORY-VERIFIED** /
**VERIFIED LIVE** / **UNVERIFIED** / **BLOCKED**.

---

## 1. Method

For each guard added in this workstream, the artefact it protects was deliberately broken and
the guard was re-run. A guard that still passed was recorded as a **surviving mutation**.
Where a guard could not be tested this way, that is stated rather than implied.

Two rounds were run because the first round found real holes:

| Round | What changed                                                                          |
| ----- | ------------------------------------------------------------------------------------- |
| 1     | Mutation-tested each new guard once, on construction.                                 |
| 2     | Re-tested after those fixes, plus tested guards against _each other's_ failure modes. |

---

## 2. Mutations that were caught

| #   | Mutation                                                                             | Caught by                                                  | Evidence                                                                               |
| --- | ------------------------------------------------------------------------------------ | ---------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| 1   | Rename `notification_message_id` → `notification_message_id_renamed` in the baseline | `test:baseline-fidelity`                                   | "column mismatch at notification_message_id"                                           |
| 2   | Revert the metrics body to the superseded `AT TIME ZONE 'UTC'` version               | `test:baseline-fidelity`                                   | "body still contains the superseded UTC expression"                                    |
| 3   | Inject `grant all on … to anon` in a post-remediation migration                      | `test:privilege-regression`                                | caught both the grant and the accompanying unpinned definer                            |
| 4   | Inject an unpinned `SECURITY DEFINER` function                                       | `test:privilege-regression`                                | "post-remediation SECURITY DEFINER function without search_path = ''"                  |
| 5   | Add an unclassified `supabase/zz_probe.sql`                                          | `test:loose-sql-provenance`                                | failed the classification ratchet **and** the object-closure check                     |
| 6   | Have a loose SQL file declare an object the chain lacks                              | `test:loose-sql-provenance`                                | "declares objects the migration chain does not establish"                              |
| 7   | `grant execute on function enquiry_metrics() to anon` in the baseline                | `test:baseline-fidelity` **and** `test:threat-model-facts` | "anon can EXECUTE enquiry_metrics" / "the enquiries baseline grants something to anon" |

---

## 3. Surviving mutations — the honest list

### 3.1 `test:privilege-regression` does not catch a plain `grant select … to anon`

**Mutation:** `grant execute on function public.enquiry_metrics() to anon` added to the
baseline migration. **The privilege-regression guard still passed 7/7.**

This is **by design and it is a scoping decision, not a bug** — the guard deliberately targets
_destructive_ grants (`TRUNCATE`, `ALL`) because a blanket "no grants to anon" rule would
false-positive on legitimate column-scoped read grants. But the effect is that a real,
undesirable `grant … to anon` slips past it.

**Why it is tolerable:** the mutation was caught by two other suites
(`test:baseline-fidelity`, `test:threat-model-facts`), so the outcome is safe. **Why it is
still a finding:** the coverage is accidental. A future `grant select on some_other_table to
anon` would be caught by neither guard, because `baseline-fidelity` is scoped to `enquiries`
and `threat-model-facts` to the 15 known tables. **UNVERIFIED that any guard would catch a
non-destructive anon grant on a new table.**

### 3.2 `test:baseline-fidelity` cannot verify ACL _identicality_ in this environment

**Mutation:** this one was not an injected mutation. It was found by asking whether the
replay reproduces production's ACL — a question the first version of the suite never asked.

Replay ACL: `{web_user=arwdDxtm/web_user, service_role=arwd/web_user}`
Production ACL (**VERIFIED LIVE**): `{postgres=arwdDxtm/postgres, service_role=arwdDxtm/postgres}`

Two deviations, both now asserted rather than hidden:

1. **Owner is `web_user`, not `postgres`.** PGlite's bootstrap superuser owns what it creates.
   Consequence: the replayed ACL has a `web_user` entry that production does not, and lacks the
   `postgres` entry that production has. If this baseline were somehow applied by a
   non-`postgres` role, the owner ACL would differ.
2. **`service_role` shows `arwd`, production shows `arwdDxtm`.** Production runs PG 17.12,
   which adds `MAINTAIN`. The fixture's Postgres is older. `TRUNCATE` (`D`) _is_ present in
   both, which is the security-relevant character; `x`/`m` are maintenance verbs.

The suite now asserts: no `anon`/`authenticated` entry, `service_role` holds a superset of
production's non-`x`/`m` privileges, and ownership differs **in the expected direction**. It
explicitly does **not** claim ACL identicality. Recorded as **UNVERIFIED — ACL identicality**.

### 3.3 The threat-model guard's negative controls are the only negative controls

Three of the ten checks in `test:threat-model-facts` are negative controls that run the
detector queries against a deliberately dirty database. The other seven are positive
assertions against the clean fixture. **A future change could make one of those seven
vacuously true** — for example, if the schema fixture stopped loading the 15 tables, the
"all 15 have RLS enabled" check would iterate over an empty set and pass.

**Surviving mutation:** none was found by direct testing, but the _structure_ permits it.
Mitigation that exists: `test:production-fidelity` independently pins the table count at 28,
so an empty fixture fails there. **REPOSITORY-VERIFIED that the mitigation is present;
UNVERIFIED that it is sufficient.**

### 3.4 `schema-inventory`'s `AMBIGUOUS_BOTH` was raised, not tightened

The ratchet went from 6 to 9. This is recorded openly in §6 of
`08-migration-reconciliation.md`: the three enquiries objects are now dual-defined because
the loose files were kept as provenance. **The count is allowed to be 9 now.** A reviewer
should read this as "a limit was relaxed", which is exactly what happened, with the reason
given. It is not a silent increase, but it _is_ an increase.

### 3.5 The DR drill cannot reach its most important target

`test:dr-drill` verifies an isolated restore. It **cannot** verify a production restore, and
**Finding A** in `09-backup-dr-evidence.md` (27 of 28 tables' rows are not exported by the
logical path) is **not fixed** — it is documented and assigned to an owner decision. The drill
exits non-zero on the current repository, which is the correct behaviour and also means the
drill is not in CI (see §4.3).

---

## 4. Failed tests encountered during this work, and what they meant

Every failure below is a real failure that occurred. None was silenced by loosening an
assertion without a recorded reason.

| Failure                                                                                             | Interpretation                                                                    | Resolution                                                               |
| --------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `test:base-schema-parity` — 3 failures                                                              | The test's own message said it was obsolete once a migration existed              | **Retired**, not fixed. Replaced by `test:base-schema-single-source`.    |
| `test:schema-inventory` — `LOOSE_ONLY` rose / `AMBIGUOUS_BOTH` rose / `enquiries` not outside chain | All three were correct: the old architecture was encoded in the assertions        | Assertions rewritten; the "cannot reconstruct" assertion **inverted**    |
| `verify:package` — "expected 22 migration files, found 23"                                          | Correct                                                                           | Updated to 23, baseline counted as unapplied                             |
| `test:baseline-fidelity` — 3 failures on **correct** code                                           | "drop" matched the header comment; `search_path` renders `""` not `''`            | Test fixed: comment-stripped analysis, both quote forms accepted         |
| `test:baseline-fidelity` — `Cannot access 'tableAcl' before initialization`                         | A temporal dead zone introduced by a bad patch                                    | Declaration reordered                                                    |
| `test:threat-model-facts` — `db.close is not a function`                                            | `productionBase()` returns `{db, failures}`, not a db                             | Fixed, and the `failures` array is now asserted instead of assumed empty |
| DR drill — 100+ skipped statements                                                                  | **A genuine finding**, not a drill bug: restore targets must be Supabase projects | Finding B written up; `CLUSTER_FLOOR` exported                           |
| DR drill — `seeded_analytics_rows: 0`                                                               | The seed swallowed its own error and the drill timed an empty database            | Seed now asserts the count it achieved and fails otherwise               |

### 4.1 A mutation test that proved nothing

While testing `test:threat-model-facts`, probe migrations were added to
`supabase/migrations/` expecting the guard to fail. **It passed, and the probes were never
loaded** — `productionBase()` applies an explicit migration list, not a directory scan. The
mutation test was silently useless.

This is recorded because it is the exact failure mode this workstream has hit repeatedly: a
test that appears to validate something and cannot fail. The fix was to run the _detector
queries_ against a deliberately dirty database rather than trying to poison a fixture that
ignores new files.

### 4.2 A guard with no negative control

`test:privilege-regression` was written with three negative controls from the start, after
this lesson. `test:loose-sql-provenance` likewise. `test:baseline-fidelity`'s controls are the
mutations in §2 rows 1–2.

### 4.3 Coverage gaps in CI

`test:dr-drill` is **not** in `.github/workflows/verify.yml`. It exits non-zero by design
(Finding A), so wiring it in would make the build permanently red. It is recorded in
`suites.mjs` as a measured suite and must be promoted to CI **once the export covers all
tables**. Until then, the gap between "a drill exists" and "the drill runs on every commit" is
real and is stated here rather than glossed.

Seven pre-existing scripts (`test:smoke`, `test:site`, `test:a11y`, `test:integration`,
`test:growthos`, `test:manager-db`, `test:gmail-oauth`) are also absent from `verify.yml`.
These were outside this workstream's scope and were **not** investigated for whether their
absence is intentional.

---

## 5. What was checked and found sound

Positives are listed only where they were actively probed, not assumed.

- **The baseline is safe to apply to production.** No unguarded `create table`/`index`/`add
column`; constraints wrapped in `DO` blocks; no `drop`/`truncate`/`delete`/type change; no
  ledger reference. **VERIFIED IN ISOLATED TEST** via comment-stripped static analysis.
- **Reconstruction is complete.** 23/23 migrations apply, 28/28 production tables present,
  0 missing. **VERIFIED IN ISOLATED TEST.**
- **One definition of `enquiries`.** Exactly one declaring file across 271 scanned files, with
  a negative control on the matcher. **VERIFIED IN ISOLATED TEST.**
- **The four threat-model premises hold against the current migrations** — 15 tables and no
  others, RLS on for all, no policy naming `anon`/`PUBLIC`, no `CREATE` on `public`, exactly
  one anon-executable definer and it is still unpinned. **VERIFIED IN ISOLATED TEST** against
  a production-shaped fixture; the corresponding production facts are **VERIFIED LIVE**.
- **Every script referenced by `package.json` exists on disk.** Checked mechanically.
- **The four loosely-classified SQL files are accounted for** and none is authoritative.

---

## 6. What this review cannot do

- **It is not independent.** Same author as the code. A second pair of eyes should re-run §2
  and look specifically for guards that pass for the wrong reason.
- **It cannot see production.** Every production claim here traces to a read-only `SELECT`
  recorded in an evidence file; none is a behavioural test against production.
- **It cannot test what was never built.** There is no guard for a non-destructive `anon`
  grant on a new table (§3.1), and no fix for the one-table data export (§3.5).
- **Mutation testing covers the artefacts added in this branch**, not the pre-existing suites
  in `scripts/db/` that were already present.

---

## 7. Honest summary

| Statement                                                          | Class                                                      |
| ------------------------------------------------------------------ | ---------------------------------------------------------- |
| Every guard added in this branch was mutation-tested               | VERIFIED IN ISOLATED TEST                                  |
| Every guard caught the mutation it was built for                   | **FALSE** — §3.1 survives for a non-destructive anon grant |
| Two guards were initially unable to fail at all and were rewritten | VERIFIED IN ISOLATED TEST                                  |
| All 15 database/verification suites pass                           | VERIFIED IN ISOLATED TEST                                  |
| The DR drill passes                                                | **FALSE** — it exits non-zero, correctly, on Finding A     |
| The repository reconstructs the production schema                  | VERIFIED IN ISOLATED TEST                                  |
| The repository can restore production data from its logical export | **FALSE** — 27 of 28 tables uncovered                      |
| Production operation is ready                                      | **FALSE**                                                  |

Standing verdict, unchanged: **repository READY, production operation NOT READY.**
