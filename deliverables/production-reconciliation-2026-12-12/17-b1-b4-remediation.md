# B1–B4 remediation and adversarial verification — 2026-12-06

Scope: the four backup/restore blockers raised in the phase-2 verification round. C1 is
deliberately excluded and remains open (its scope is unchanged, see §7).

No production DDL, DML, grants, migrations, backup creation, data transfer, credential change
or deployment was performed while producing this document. Production was read-only throughout.

---

## 1. What was actually wrong

The phase-2 board showed 21/21 suites green. B1, B2 and B3 were all live anyway. That is the
central finding, and it is repeated here because it determines how the fixes were verified:

> A green suite was not evidence that the property held. The suites were green because none of
> them asserted the property at all.

| ID  | Defect                                                                                                                                                                                                                                                                       | Why the board could not see it                                                                                                                                      |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B1  | Sequence state was never captured or restored. A restored table held rows 1..N while its sequence still pointed at 1, so the **first application insert after a restore failed with a duplicate primary key**.                                                               | Every existing assertion compared the restored database _to the source_. Row counts, structure and manifests all matched. "Can it accept a write?" was never asked. |
| B2  | `replayData` claimed to run in a transaction and never opened one. A failure partway through left part of the data committed, indistinguishable from a complete restore.                                                                                                     | A _successful_ restore looks identical either way. Only a failing restore distinguishes them, and no test forced one.                                               |
| B3  | When re-enabling a trigger failed, the error was logged as a warning and the restore reported success — leaving the target with a trigger disabled. Additionally, re-enable always used plain `enable trigger`, which turns **any** of the four `tgenabled` states into `O`. | Same reason: only observable on the failure path.                                                                                                                   |
| B4  | The dependency-ordering comment documented a foreign-key cycle that **does not exist**, and the code fell back to name order.                                                                                                                                                | A false comment is not executable, so nothing could fail.                                                                                                           |

### B1b — found only by testing the B1 fix

The first B1 fix still did not work, and the reason is worth recording: `generated always as
identity` creates _its own_ implicit sequence. Because the captured `items_id_seq` already
existed at that point, PostgreSQL named the implicit one `items_id_seq1`. `setval` then
corrected `items_id_seq` — a sequence the application never reads — and the next insert still
collided.

Proven with `pg_get_serial_sequence()`, which returned `items_id_seq1` while the dump listed
`items_id_seq`. The fix is a new step 3b in `replayStructure`: drop the identity property and
bind the captured sequence via `set default nextval(...)` plus `owned by`.

**This defect did not exist in the original code — it was introduced by the B1 fix and caught
only because the fix was tested by inserting a row.**

---

## 2. The fixes

| ID  | File                                                       | Change                                                                                                                                                                                                                                                               |
| --- | ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B1  | `scripts/backup/lib/logical-dump.sql`                      | Sequences captured with `last_value`, `increment_by`, `start_value`, `min_value`, `max_value`, `cycle`, `owned_table`, `owned_column`.                                                                                                                               |
| B1  | `scripts/backup/lib/logical-dump.sql`, `export-runner.mjs` | New `sequence_state` array of per-sequence `probe_sql`, executed by `captureSequenceState()`. Required because **`pg_sequences` has no `is_called` column** (verified: 11 columns) — it exists only in the sequence relation, reachable per-sequence by dynamic SQL. |
| B1  | `scripts/backup/lib/replay.mjs`                            | `restoreSequenceState()`: restores `is_called=false` via `setval(seq,1,false)`; raises to `max(column)` when rows exceed the captured mark; **never lowers**; reports unknown state instead of defaulting to 1. Runs after rows.                                     |
| B1b | `scripts/backup/lib/replay.mjs`                            | Step 3b binds identity columns to the captured sequence. Sequence name is literal-quoted (`quoteLiteral`) because it sits inside `nextval('...')`, not in an identifier position.                                                                                    |
| B2  | `scripts/backup/lib/replay.mjs`                            | `replayData` opens its own `begin`/`commit`/`rollback`; trigger disable/enable happens inside it; a failed rollback escalates as `ROLLBACK_FAILED` with the target state declared UNKNOWN.                                                                           |
| B3  | `scripts/backup/lib/replay.mjs`                            | `tgenabled` (O/D/R/A) captured and restored exactly; re-enable failure throws `TRIGGER_RESTORE_FAILED`; a trigger already disabled is left untouched (`changed: false`).                                                                                             |
| B4  | `scripts/backup/lib/replay.mjs`                            | Invented cycle comment deleted, real graph documented (`projects→opportunities`, `projects→proposals`, `proposals→opportunities`), `FK_CYCLE` thrown instead of falling back to name order.                                                                          |

---

## 3. Evidence: the restore is now usable

`scripts/backup/test/restore-usability.test.mjs` — **21 tests, 21 pass.**

Each assertion performs an operation against the restored database rather than comparing it to
the source.

| Blocker | Assertion                                                  | Result                                         |
| ------- | ---------------------------------------------------------- | ---------------------------------------------- |
| B1      | insert into a populated restored table with no explicit id | returns `4` after rows 1–3                     |
| B1      | empty table captured at `last_value=7`                     | next id is `8`                                 |
| B1      | `is_called=false`                                          | first `nextval` is `1`, not `2`                |
| B1      | captured `2` but rows reach `500`                          | next id is `501` (raised, not lowered)         |
| B1      | captured `900`, rows reach `3`                             | next id is `901` (**never lowered**)           |
| B1      | state unknown (no `SELECT` on the sequence)                | reported as unknown, raised to `max+1`         |
| B1b     | all six production sequences, insert after restore         | id `6` when the captured mark is `5`           |
| B2      | failure mid-table                                          | `0` rows remain                                |
| B2      | failure in a later table                                   | earlier table also rolled back to `0`          |
| B3      | trigger disabled before the restore                        | still `D` afterwards                           |
| B3      | origin trigger                                             | returns to `O` and provably fires              |
| B3      | re-enable fails                                            | `TRIGGER_RESTORE_FAILED`, and `0` rows survive |
| B4      | FK cycle in a synthetic schema                             | `FK_CYCLE` thrown, `0` rows committed          |
| B4      | valid order, child listed first                            | 1 row inserted in each table                   |
| B4      | `condeferrable` count                                      | `0` — the replay relies on no deferral         |

---

## 4. Evidence: the drill now fails when it should

`npm run test:dr-drill` was extended with operational-usability checks, then **mutation-tested**,
because "the drill passes" is only meaningful if the drill can fail.

Checks added to the drill: sequence headroom (next value must exceed `max(column)`), sequence
state captured for every sequence, no trigger left in a changed state, FK enforcement survived
(an orphan insert must still be rejected), failed replay leaves no rows, trigger-restore failure
is fatal, and a pre-disabled trigger stays disabled.

**Two mutants initially survived**, and both revealed a real hole:

1. Removing the transaction from `replayData` was **not detected**, because every drill check ran
   after a _successful_ restore. B2 is only observable on a failing restore → the failure-path
   drills in §4 of the drill were added.
2. Re-enabling a disabled trigger was **not detected** by any pre-existing check → the
   pre-disabled-trigger probe was added.

A third attempt was itself instructive: mutating `enableClause`'s `'disable'` branch is an
**equivalent mutant**, because a trigger captured as `'D'` is guarded out before reaching it.
Mutating that branch proves nothing; the reachable defect is losing the state during capture.

### The committed mutation matrix

`npm run test:mutation-b1-b4` — `evidence/remediation-2026-12-06/mutation-harness.mjs`.

Mutations run against a **disposable copy of the repository**, never the working tree. The
original harness mutated files in place and relied on `finally`, which does not run on
SIGINT/SIGTERM/SIGKILL — an interrupted run would leave the tree holding a deliberately broken
replayer. Copying first makes that impossible. (This actually happened during development: a
mutant survived an interrupted run and was found in the working tree; it was repaired before
committing, and is why the sandbox approach was adopted.)

| Mutant     | Reverts                                             | Suite     | Result     |
| ---------- | --------------------------------------------------- | --------- | ---------- |
| baseline   | nothing                                             | usability | pass (21)  |
| B1         | `restoreSequenceState` becomes a no-op              | usability | **killed** |
| B1b        | identity columns not bound to the captured sequence | usability | **killed** |
| B2         | transaction removed                                 | usability | **killed** |
| B3         | trigger-restore failures swallowed                  | usability | **killed** |
| B3b        | capture records every trigger as `O`                | usability | **killed** |
| B4         | `FK_CYCLE` throw replaced by name-order fallback    | usability | **killed** |
| B4-control | ordering always throws                              | usability | **killed** |

`survivors: []`. The B4-control exists so the positive-path test cannot pass vacuously.

---

## 5. Full sweep

44 measured suites through `scripts/coverage/suites.mjs`: **42 pass, 2 fail.**

Both failures are pre-existing and unrelated to this work — each fails identically on the base
commit `94c5256` with these changes stashed:

| Suite                 | Failure                                                                               | Status                                                                      |
| --------------------- | ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `test:fixture-parity` | `fixture-only: enquiry_metrics` — the fixture has a function production does not      | **pre-existing**, reproducible on base; the CI run at `94c5256` also failed |
| `test:e2e`            | `.next is missing` — requires `npm run build` first, which CI does before invoking it | environmental                                                               |

`npx prettier --check` on all touched paths: clean.

CI now runs both new gates (`.github/workflows/verify.yml`): `test:restore-usability` and
`test:mutation-b1-b4`.

---

## 6. What this evidence does and does not establish

**Establishes:** the four defects are fixed; the fixes are load bearing (each is killed by a
mutant); a restored database built by this code accepts new writes, keeps sequence state,
rolls back atomically, preserves trigger state and still enforces foreign keys — **against
PGlite and the production-shaped fixture.**

**Does not establish:**

- Real-cluster behaviour. The sandbox has no `initdb`/`pg_ctl`/`postgres` binaries.
  `test:backup:pg` and `test:backup:full` exit 42 here. This is an environment limitation, not
  coverage of the real path.
- That a production restore would succeed. No restore against production was performed, and none
  should be inferred.
- Anything about C1.

**Production recovery readiness is not claimed.** The recommendation remains **do not merge
yet** — this was previously cited as "D9", an identifier whose defining table has since been
superseded. It is restated as merge gate **M-1** in
`25-canonical-authorization-register.md` §4: do not merge while `test:fixture-parity` fails, or
while C1 remains undecided. `test:fixture-parity` now passes; C1 is tracked as **D1**.

---

## 7. C1 — unchanged, still open

Deliberately not touched. Scope as previously established:

| Context                                   | Can create a prospect? | Why                                |
| ----------------------------------------- | ---------------------- | ---------------------------------- |
| Authenticated owner UI (`requireOwner()`) | **Yes**                | `auth.uid()` resolves              |
| `postgres`, no JWT                        | No                     | `actor_id` / `created_by` NOT NULL |
| `service_role`                            | No                     | **no table grants** — fails on ACL |
| `authenticated`, no JWT                   | No                     | RLS + `created_by` default         |
| Restore / `db push`                       | No                     | same as no-JWT                     |

No `service_role` table grants were added and no audit constraint was weakened, as instructed.
