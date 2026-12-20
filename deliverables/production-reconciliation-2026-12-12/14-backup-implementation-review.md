# Backup implementation — independent code review

**Date:** 2026-12-06 · Reviewed at `7be58ea` · **Code read, not documentation.**
All findings reproduced in isolated databases; scripts committed under
`evidence/final-verification-2026-12-06/`.

---

## 1. What holds up

| Requirement                                 | Verdict              | Evidence                                                                                                                                                                                    |
| ------------------------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Complete schema export                      | **yes**              | 28/28 tables, 15 functions, 1 view, 179 constraints, 5 triggers, 15 policies, 183 grants replayed                                                                                           |
| Complete data export                        | **yes**              | generator reads `pg_catalog`, 28/28 tables, 322/322 rows in the drill                                                                                                                       |
| Independent manifest                        | **yes**              | `data-manifest.mjs` builds expectations from the **source catalog**, never the bundle; 4 checks + non-array detection                                                                       |
| Identity-column preservation                | **yes**              | `overriding system value` emitted unconditionally; explicit id `424242` survives                                                                                                            |
| FK dependency ordering                      | **yes**              | Kahn sort over `public`→`public` edges; drill restores 28 tables in valid order                                                                                                             |
| Trigger suspension                          | **yes**              | all `public` non-internal triggers disabled, exact list re-enabled, internal FK triggers untouched                                                                                          |
| Trigger restoration on the **success** path | **yes**              | all five return to `O`                                                                                                                                                                      |
| Trigger restoration on the **failure** path | **yes**              | `c2-atomic.mjs`: after a mid-replay failure the trigger is back to `O`                                                                                                                      |
| Orphan rows still rejected                  | **yes**              | internal FK triggers never disabled                                                                                                                                                         |
| Index coverage                              | **yes, with a note** | 34 restored vs 67 in production — the 33 difference is exactly the constraint-backed indexes, auto-created by the restored constraints (`backing_constraint=33, standalone=34`). Not a gap. |

The four defects found earlier in this phase (one-table export, identity columns, trigger
firing on restore, alphabetical ordering) are genuinely fixed and each has a test.

---

## 2. Defect B1 — **HIGH** — restored databases are not writable (sequences not restored)

**The capture documents sequence `last_value` and does not capture it.**

`scripts/backup/lib/logical-dump.sql` header claims
`INCLUDED … sequences (with last_value)`. The actual capture is:

```sql
'sequences', json_build_object('schema', n.nspname, 'name', c.relname,
                               'owned_by', pg_get_userbyid(c.relowner))
```

No `last_value`. `replayStructure` creates sequences with `create sequence if not exists`
and sets ownership — it never `setval`. Reproduced against the **real export path**, not a
synthetic table (`c2-drill-seq.mjs`):

```
source: 50 rows, max id = 50
sequence entries carry last_value? NO — name/owner only
restored rows: {"public.site_analytics_events":50}
application insert after restore → error: duplicate key value violates unique constraint
                                     "site_analytics_events_pkey"
```

A restored production database would reject the **first** new analytics event, and the same is
true of all six identity sequences (`growth_activity`, `growth_deletion_audit`,
`growth_discovery_requests`, `growth_gmail_connection_audit`,
`growth_hunter_contact_requests`, `site_analytics_events`).

**Why it was not caught:** no suite asserts that a restored database accepts a write. `dr-drill`
and `logical-completeness` verify that rows _match_; none verifies that the database is _usable_.
The drill's row-fidelity census compares source to target, so both being "full" looks like success.

**Fix (not applied):** capture `last_value` / `is_called` and `setval` after replay; add a
writability assertion (insert without an explicit id, expect a fresh value) to the drill.

---

## 3. Defect B2 — **HIGH** — a failed replay is not atomic, and is reported as success

`replay.mjs` states in two places that the replay runs "inside one transaction", and that this
"is what makes a failed restore leave nothing behind". **No `BEGIN` is issued anywhere in the
file.** Reproduced (`c2-atomic.mjs`) by failing the second table of a two-table replay:

```
parent rows surviving the failure: 2  (2 = NOT atomic)
child rows surviving the failure:  1
trigger after failed replay: {"tgname":"parent_audit","tgenabled":"O"}   ← this part is correct
*** NOT ATOMIC: a failed replay leaves a partially restored database behind.
```

A caller that treats "it threw" as "nothing happened" is wrong. There is no marker on the target
distinguishing a half-restored database from a good one.

**Fix:** wrap `replayData` in an explicit transaction (and the structure replay likewise), or
restore into a scratch schema and swap. Neither is applied.

---

## 4. Defect B3 — **MEDIUM** — a disabled trigger can survive a restore reported as successful

`enableUserTriggers` catches re-enable failures and logs a `WARNING`. The restore still returns
its counts, and the caller still sees success. Reproduced by making the re-enable fail:

```
replay returned: {"public.t":1}
logged: WARNING: could not re-enable trigger t.tr: simulated: trigger no longer exists
actual trigger state after replay: {"tgenabled":"D"}      ← left DISABLED
```

This directly contradicts the requirement that triggers return to their original states. A
warning in a log is not a failure signal; if the process exits zero, nobody reads it.

**Fix:** collect re-enable failures and throw at the end of `replayData`.

---

## 5. Defect B4 — **MEDIUM** — a non-existent "cycle" is described, and the real risk is unhandled

`replay.mjs` documents and "handles" a cycle:

```
growth_projects.opportunity_id   -> growth_opportunities  (deferrable)
growth_opportunities.proposal_id -> growth_proposals
growth_proposals.project_id      -> growth_projects
```

**None of those columns exist, and there is no cycle.** Verified live and against the built
schema:

```
growth_projects_opportunity_id_fkey : projects  -> opportunities   deferrable=false
growth_projects_proposal_id_fkey    : projects  -> proposals       deferrable=false
growth_proposals_opportunity_id_fkey: proposals -> opportunities   deferrable=false
```

`opportunities` is a **root**: both `projects` and `proposals` point _to_ it and it points back
at nothing. The dependency graph is acyclic, which is why the drill never logs
`FK cycle detected` — I confirmed the branch never fires.

Worse, all three FKs are `condeferrable = **false**`, so the comment's claim that the migrations
"make these particular constraints `deferrable initially deferred`" is false in both premises.

**Assessment:** the ordering code is _correct_ and the schema is _simpler than the code assumes_.
The cycle branch is dead code resting on invented facts, and it is dangerous in one specific way:
it is the mechanism by which the next real cycle would be silently mis-ordered, because the code
would emit the tables in name order and rely on a deferral that does not exist. Reproduced
(`c1-cycle.mjs`): with a real cycle populated, **5 of 6 table orders fail**, and only one
ordering happens to work — by luck, not by design.

**Fix:** delete the invented cycle narrative; make the sort **fail loudly** when it cannot
order, instead of falling back to name order with a comment claiming deferral; keep the
regression test that asserts which constraint is deferrable.

---

## 6. Defect B5 — **MEDIUM** — the `auth.users` exclusion is documented, not enforced

Four FKs from the four business tables target `auth.users`, and twelve `public` FKs do in total.
The export excludes `auth` by standing decision. `orderTablesByDependency` filters edges to
`public`→`public`, so **those FKs are invisible to it** — it cannot see that `growth_activity`
needs a row it has no way to order.

Reproduced end-to-end with the real replay (`c2-authfk.mjs`):

```
auth.users has NO the referenced user row:
  replay: FAILED — violates foreign key constraint "growth_activity_actor_id_fkey"
  rows restored: prospects=1 activity=0        ← and the prospect stays (see B2)
auth.users HAS the referenced user row:
  replay: succeeded
  rows restored: prospects=1 activity=1
```

The precondition "restore `auth` first, then `public`" is real and correctly documented, but it
is neither checked nor enforced. The replay discovers it by failing halfway through.

**Not fixable by exporting auth** — that is a deliberate exclusion of credential material, and
the right call. It should be enforced: preflight the bundle for `public` FKs whose target rows
will not exist, and fail **before** touching the target.

---

## 7. Defect B6 — **LOW** — trigger suspension is broader than the problem

`disableUserTriggers` disables **every** non-internal trigger in `public`, not only the three
audit triggers that caused the failure. A restore cannot currently be assumed to leave an
unrelated trigger's effect intact. With 5 triggers, all audit/touch, this is presently harmless;
it is a latent constraint on future migrations, and the drill's trigger test would not notice a
sixth trigger that a restore genuinely needed.

---

## 8. Complexity and fragility review

| Area                                         | Assessment                                                                                                      |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `data-manifest.mjs` (146 lines)              | Justified. It is the only thing that makes the completeness claim independent.                                  |
| `export-runner.mjs` (53 lines)               | Justified and small.                                                                                            |
| `orderTablesByDependency`                    | Correct algorithm, wrong documented premise. The cycle branch should throw.                                     |
| `disableUserTriggers` / `enableUserTriggers` | Correct idea; `enable` must propagate failure (B3).                                                             |
| `overriding system value` unconditional      | Right call — no per-table detection, verified no-op.                                                            |
| `data-export.sql` as a generator             | Right call. A static single statement cannot produce typed JSON for all tables.                                 |
| `logical-dump.sql` header                    | **Overstates scope** in three places: `last_value` (B1), the cycle (B4), and the single-transaction claim (B2). |

**Net:** the design is sound and materially better than what it replaced. The failure mode
throughout is **comments and manifests asserting properties the code does not implement**, and
tests that check data equality rather than database behaviour.

---

## 9. What the drill does and does not prove

Proves: structure rebuilds, 28/28 tables and 322/322 rows survive, identity values are not
renumbered, triggers do not re-fire, orphans are rejected, triggers return to `O`.

Does not prove: that the restored database can accept a write (B1), that a failed restore is
atomic (B2), that trigger restoration failures propagate (B3), that the bundle can restore
business rows at all (B5).
