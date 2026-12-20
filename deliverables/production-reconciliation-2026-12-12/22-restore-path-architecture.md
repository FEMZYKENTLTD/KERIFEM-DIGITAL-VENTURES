# Restore-path architecture: two implementations, Path A recommended

**Record date:** 2026-12-06 (carried forward; not approval evidence). **Status:** the latest owner
instruction says D7 remains unauthorized and unratified. Path A is the technical recommendation for
recovery; Path B remains a verification instrument. This is not a governance ratification. Nothing
has been deleted, disabled or merged; both implementations remain present and runnable.

---

## 1. What actually exists

Two independent capture-and-restore implementations are live in this repository. Neither is dead
code; both run in CI on every push.

|                       | **Path A — physical/logical archive**                                                                        | **Path B — logical export + replay**                                                                                                                                                          |
| --------------------- | ------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Entry points          | `scripts/backup/backup.mjs` → `.kern` → `scripts/backup/restore.mjs`                                         | `scripts/backup/logical-backup.mjs` + `scripts/backup/dr-drill.mjs` → `scripts/backup/lib/replay.mjs`                                                                                         |
| Mechanism             | `pg_dump --format=custom --exclude-schema=auth`, encrypted into a `.kern` bundle; restored with `pg_restore` | Catalog-driven SQL export to JSON; restored by executing typed `INSERT`s through a replayer                                                                                                   |
| Artifact              | `.kern` (encrypted, SHA-256 manifest, provenance gate)                                                       | JSON capture (`dump` + `rows`), or the drill's in-memory bundle                                                                                                                               |
| What it was built for | **Production recovery.** Encrypt → upload → read back → restore                                              | **Evidence where `pg_dump` is unavailable.** The SQL channel only                                                                                                                             |
| Author's own framing  | —                                                                                                            | _"a strongly-verified logical export, not a pg_dump replacement … unsuitable as the sole recovery point for a production incident until the pg_dump path runs"_ (`logical-backup.mjs` header) |

That header is accurate and is the single most important fact in this document. Path B was never
claimed to be a production recovery mechanism, and it should not be treated as one.

---

## 2. Twelve-criterion comparison

Measured, not asserted. Evidence in `evidence/c1-verification-2026-12-06/`,
`scripts/backup/test/pg-dump-restore-gate.sh` (57 checks) and `scripts/backup/dr-drill.mjs`.

| #   | Criterion                  | Path A (`backup.mjs`/`restore.mjs`)                                                                                                                                                                                                            | Path B (`logical-backup.mjs`/`replay.mjs`)                                                                                                                                                                                                     |
| --- | -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **Format & intended use**  | `pg_dump` custom archive; encrypted bundle; off-site. **Production recovery.**                                                                                                                                                                 | JSON capture + replay. **Evidence / drill only.**                                                                                                                                                                                              |
| 2   | **Schema fidelity**        | Complete for `schema=public` by construction — 35 tables, 83 indexes, 209 constraints, 34 policies, 22 functions, 19 triggers, verified by independent `psql`                                                                                  | Rebuilt from a captured catalogue; 28 tables, 34 indexes, 179 constraints, 15 policies, 15 functions, 5 triggers on the production-fidelity fixture                                                                                            |
| 3   | **Data fidelity**          | Every row in the dump; verified per-table against the manifest                                                                                                                                                                                 | Every row via generated per-table extraction; verified by an independent catalog manifest **and** a catalog-vs-export census (added this phase)                                                                                                |
| 4   | **Ownership & privileges** | Preserved and compared per table (`table ownership identical`); `--no-owner` on restore means the restoring role owns them — **a real difference from production** that the drill records                                                      | Replayed explicitly: 183 grants re-applied, ownership compared, `resetAcl` records pre-grant REVOKEs it could not apply                                                                                                                        |
| 5   | **RLS policies**           | Native to the dump; 34 counted and compared                                                                                                                                                                                                    | Captured and recreated; 15 counted and compared; RLS verified by _visible row count_, not by "an error was raised"                                                                                                                             |
| 6   | **Triggers & states**      | Native; `tgenabled` **O/D/R/A** compared as `name:tgenabled` and asserted non-empty                                                                                                                                                            | Suspends user triggers during replay and **restores the captured four-state `tgenabled`**; internal FK triggers are never touched (or orphans would be accepted)                                                                               |
| 7   | **Functions & sequences**  | Native; functions compared by count; `setval` restores sequence state incl. the `is_called` flag                                                                                                                                               | Functions and sequences recreated; sequence state restored _after_ rows so the next insert cannot collide                                                                                                                                      |
| 8   | **Identity semantics**     | Preserved by `pg_restore`; Gate A proves `ALWAYS` rejects an explicit value while `BY DEFAULT` accepts one, on the same table                                                                                                                  | Preserved deliberately: identity sequences are renamed, not replaced with `nextval` defaults; `attidentity` re-read to confirm                                                                                                                 |
| 9   | **FKs & constraints**      | Native, enforced by `pg_restore`; orphan insert rejected after restore                                                                                                                                                                         | Dependency-ordered (`orderTablesByDependency`); a real cycle would now raise an error rather than being gambled on. **Verified: the graph is acyclic, all 36 FKs `condeferrable = false`**, so ordering — not deferral — is what makes it work |
| 10  | **Transaction & rollback** | `--single-transaction` per `pg_restore` call, but the tool makes **several** calls, so a later failure keeps earlier commits. A failed restore can leave a **half-written** database (measured: 35 committed tables). Now prints `INCOMPLETE:` | One explicit transaction over structure + data + sequence state; `ROLLBACK_FAILED` escalates rather than claiming a clean failure                                                                                                              |
| 11  | **`auth` dependency**      | **Excluded.** `pg_restore` aborts in its _pre-data_ phase on `schema "auth" does not exist` unless the auth surface pre-exists; nine NOT NULL FKs into `auth.users` are the second half. Placeholder-first is mandatory                        | Same exclusion, and the replay's trigger suspension exists _because_ of it: replaying a prospect with the audit trigger live aborts on `null value in column "actor_id"` — i.e. C1                                                             |
| 12  | **CI coverage**            | `gate-a` job (own job, fails on exit 42) + `test:backup:pg` + `test:backup:full` + the security drill                                                                                                                                          | `test:dr-drill`, `test:logical-completeness`, `test:backup:scenarios`, plus B1–B4 mutation suites                                                                                                                                              |

### Fixture fidelity — an important asymmetry

Path B's drill runs against `productionBase()`, which builds **exactly what production has applied**:
**28 tables, 15 policies, 15 functions, 5 triggers**. Verified live against project
`enhvqlqsuulfjyvmqxxv` this session: 28 / 15 / 15 / 5. Exact match.

Path A's Gate A runs against the **full 23-migration chain**: 35 tables, 34 policies, 22 functions,
19 triggers — production _plus_ the ten migrations production has never received.

Both are correct for their purpose and neither is a defect, but they are **not the same database**,
and a claim measured on one must not be stated as a claim about the other.

---

## 3. Why both exist — and why that is a risk

Path B exists for a defensible reason recorded in its own header: the environment had no
`pg_dump`, no `psql` and no destination credentials, so "blocked, nothing to do" was the
alternative. Building a verified logical export was reasonable.

The risk is not duplication in the abstract. It is that **two paths with different guarantees feed
the same word, "restore"**:

- Path A can leave a half-written target and cannot be re-run without recreating it.
- Path B is atomic and rolls back cleanly, but does not carry the `auth` surface, physical layout,
  WAL or role definitions.
- The `auth` exclusion bites differently in each: pre-data failure in A, trigger failure in B.

An operator reading either runbook would not learn that the other path exists.

---

## 4. Documentation gap — verified

| Document                                     | Documents                                                                                                                                                                  |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docs/backup-recovery-runbook-2026-12-01.md` | `restore.mjs`, `pg_restore` — **Path A only** (4 references each)                                                                                                          |
| `docs/backup-runbook-2026-12-01.md`          | `backup.mjs`, `pg_dump` — **Path A only**                                                                                                                                  |
| Any runbook for Path B?                      | **None.** No `docs/*.md` mentions `logical-backup`, `replay.mjs` or `dr-drill`; the only reference anywhere is `deliverables/19-backup-restore-release-prep-2026-12-10.md` |

**This is a HIGH-severity documentation defect**, not because Path B is wrong, but because its
guarantees and limitations appear nowhere an operator would look during a recovery. It is fixed by
the addendum in §5 below rather than by deleting anything.

---

## 5. Recommendation

**Canonical supported recovery path: A — `backup.mjs` / `restore.mjs`.**

Reasons, in order of weight:

1. **It is the only path that produces a recoverable artifact.** Path B needs an external SQL
   channel and destination credentials it deliberately does not hold; it cannot be the recovery
   point for an incident, by its own description.
2. **It captures the schema natively.** Path B reconstructs from a capture, which is a
   re-implementation of `pg_dump`'s job and carries re-implementation risk — the very risk this
   phase found once already.
3. **It is the path production authorisation already contemplates** (D5), and the one the recovery
   runbook documents.

**Role of Path B: a verification instrument, not a recovery mechanism.** Keep it, run it in CI, and
use it for exactly what it does well — proving the schema and data are reconstructible, at
production's real shape, where `pg_dump` is unavailable. It is also the only harness that exercises
the C1 audit triggers during a replay, which is how the C1/restore interaction was found.

**Not recommended:** deleting or disabling either. Removing Path B would lose the production-shaped
drill and the trigger-suspension proof; removing Path A would remove the only recoverable artifact.
Neither has evidence that would justify it, and both are approved-by-existence in CI.

---

## 6. Required documentation change (applied in this phase)

The recovery runbook must state that a second path exists and must not be used for recovery. See
`docs/backup-recovery-runbook-2026-12-01.md` §0a. It states, in the place an operator reads first:
which path is technically recommended, what the other is for, and that the two do not carry the
same guarantees. The current runbook also records that D7 has not been authorized or ratified.

## 7. Technical recommendation; owner decision pending

**D7 is not authorized or ratified** under the latest owner instruction. The technical recommendation
is Path A (`pg_dump` / `.kern`) for recovery, with Path B (logical capture and replay) used as a
verification instrument. This recommendation is not a governance decision and does not make Path A
canonical. Both implementations remain present and runnable; neither is deleted or disabled.
