# 09 — Backup & DR: isolated restore evidence, and two gaps it exposed

**Date:** 2026-12-12 (drill added 2026-12-13)
**Scope:** Priority 7. Isolated restore evidence only. **No production backup was taken and
no data was transferred.** Those remain BLOCKED on owner authorisation.

This document deliberately separates **isolated restore evidence** from **production
recovery evidence**. They are not the same thing and nothing here should be read as the second.

---

## 1. What was measured, and how

`npm` has no script for this yet; run it directly:

```bash
node scripts/backup/dr-drill.mjs --iterations 5
```

The drill:

1. builds a **production-shaped** replica (28 tables, 15 policies, 15 functions — the same
   fixture `test:production-fidelity` uses) and seeds it to production's data volume
   (318 analytics rows, 4 enquiries);
2. **captures** it with the repository's own `lib/logical-dump.sql` and
   `lib/data-export.sql`;
3. **replays** into a fresh target using the repository's own `lib/replay.mjs`;
4. re-captures and **compares** structure, then censuses rows table by table.

### Results (VERIFIED IN ISOLATED TEST, 5 iterations)

| Stage                     | p50         | p95     |
| ------------------------- | ----------- | ------- |
| capture                   | 27 ms       | 58 ms   |
| replay (structure + data) | 272 ms      | 274 ms  |
| **end-to-end**            | **~1.76 s** | ~1.82 s |

Structure replay is **complete and verified** on the tables it covers. Every table, policy,
function, trigger, index and constraint in the dump is recreated; the comparison reports no
missing objects when the export's data coverage is not in play.

> **These numbers are not a production RTO and must never be quoted as one.** They measure a
> 14 MB database replaying into an in-process WASM Postgres on the same machine. A real
> restore is dominated by provisioning a project, retrieving credentials, transferring the
> bundle, and repointing clients — none of which is measured here. The previous plan's
> "RTO ≤ 4 h, estimated" still stands as the planning figure for a production restore; what
> this drill adds is a measured **lower bound** on the mechanical part.

---

## 2. Finding A — the logical export covers ONE table's rows, not 28

**Severity: HIGH for the logical backup path. VERIFIED IN ISOLATED TEST.**

`scripts/backup/lib/data-export.sql` captures rows for exactly one table:

```sql
'public.enquiries', (select coalesce(json_agg(to_jsonb(e)), '[]'::json)
                       from (select * from public.enquiries ...) e)
```

Nothing else. A restore from this path therefore rebuilds all 28 tables and their structure,
then restores **enquiries rows only**.

The drill states this precisely rather than approximately:

```
tables_in_schema:                28
tables_covered_by_export:         1
rows_in_source:                 322
rows_not_restored:              318
tables_with_rows_but_not_exported:
  [("site_analytics_events", 318)]
```

In the seeded replica that is 318 of 322 rows. In production the same gap applies to every
table outside `enquiries` — and production's `site_analytics_events` holds 318 rows while
`enquiries` holds 4, so this is not a contrived result.

### Why this had not been noticed

**This is the important part, and it is a test-design lesson, not an oversight by whoever
wrote the export.**

`verify-restore.mjs` compares a **structure** capture against a restored **structure**
capture. Its row-count check compares the bundle's own manifest to the restore — and the
manifest is derived from the same one-table export, so it agrees with itself. The drill's
first version inherited that check and reported `"row counts match the manifest"` as passing
while 318 rows were gone.

A test that verifies a restore against the backup's own description of itself can never find
a missing table. It can only find a restore that failed to apply what the backup contained.

### What this does and does not affect

- **`backup.mjs` (the production path) is NOT affected.** It uses `pg_dump`, which captures
  every table. This gap is specific to the logical export.
- **`logical-backup.mjs` IS affected**, and it is the only backup implementation that can run
  in this environment. It is described in its own header as "a strongly-verified logical
  export, not a pg_dump replacement … unsuitable as the sole recovery point for a production
  incident". That self-description is **accurate**, and this measurement is the first
  quantified confirmation of it.
- The export is still useful as **schema** recovery evidence. It is not data recovery.

### Recommended fix (not applied)

`data-export.sql` should enumerate tables from the catalog rather than name one, e.g. build
the JSON from `pg_class` for `relkind='r'` in `public`, honouring row-count limits. That is a
contained change to one SQL file plus the replayer's table list. It was **not** made here
because it changes backup behaviour, and this workstream's boundary is repository work that
does not alter recovery tooling without review. It is written up as an owner decision.

---

## 3. Finding B — a restore target must already be a Supabase project

**Severity: MEDIUM, operational. VERIFIED IN ISOLATED TEST.**

The drill's first run built its restore target the obvious way — an empty database plus the
`anon`/`authenticated`/`service_role` roles — and **failed with 100+ skipped statements**:

- `schema "auth" does not exist` — foreign keys into `auth.users` could not be created;
- `role "postgres" does not exist` — every explicit grant failed;
- `relation "public.growth_evidence" does not exist` — dependent objects cascaded.

This is not a defect in the drill. `restore.mjs` runs:

```
pg_restore --no-owner --schema=public --single-transaction --dbname <target> database.dump
```

`--schema=public` scopes the restore to `public` and `--no-owner` skips ownership, both of
which **assume the target already has** the Supabase schemas, roles and extension objects.
Restoring into a bare Postgres cluster does not fail loudly — the replayer records each
unappliable statement and continues, so the operator gets a half-built database plus a long
skip list rather than an error.

The precondition is now stated once, in `scripts/backup/lib/shaped-db.mjs` as
`CLUSTER_FLOOR`, and the drill exercises it.

### Operator checklist this implies

Before any restore, confirm the target has:

- [ ] schemas `auth`, `storage`, `extensions`, `public`, `supabase_migrations`
- [ ] roles `postgres`, `anon`, `authenticated`, `service_role`
- [ ] an `auth.users` table (referenced by foreign keys and `growth_is_owner()`)
- [ ] **zero user tables in `public`** — `restore.mjs` refuses a non-empty target unless
      `--wipe-target` is given, and that flag must only ever be used on a disposable project

---

## 4. What remains genuinely unmeasured

| Thing                               | Status            | Why                                                                                                           |
| ----------------------------------- | ----------------- | ------------------------------------------------------------------------------------------------------------- |
| Production restore time             | **BLOCKED**       | requires taking a production backup, then restoring it into a scratch project — both owner-authorised actions |
| RPO                                 | **BLOCKED**       | a property of the backup _schedule_; the schedule itself is unverified                                        |
| Whether a production backup exists  | **BLOCKED**       | earlier finding: zero off-site bytes confirmed; no backup destination was reachable                           |
| PITR availability                   | **UNVERIFIED**    | a platform setting; no tool available here exposes it                                                         |
| `auth` schema / credential recovery | **EXCLUDED**      | standing owner decision; excluded from every export by design                                                 |
| Physical/WAL recovery               | **NOT ATTEMPTED** | no tool in this environment can observe it                                                                    |

**RPO/RTO remain subject to owner approval.** The drill does not change the approved figures;
it replaces "no restore has ever been timed" with a measured lower bound for the part that
can be timed without touching production.

---

## 5. Standing statement

- Isolated restore of the **schema**: **VERIFIED IN ISOLATED TEST**, end-to-end in ~1.8 s.
- Isolated restore of the **data**: **NOT VERIFIED for 27 of 28 tables** — Finding A.
- Production recovery: **NOT TESTED, BLOCKED.**
- No production backup was taken. No data left this environment.

This is restore evidence from an isolated environment. It is **not** production recovery
evidence and must not be presented as an achieved production RTO.
