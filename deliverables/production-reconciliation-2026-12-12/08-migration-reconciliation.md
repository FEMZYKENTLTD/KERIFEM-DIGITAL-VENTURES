# 08 — Migration reconciliation: the enquiries layer

**Date:** 2026-12-12 (revised 2026-12-13)
**Scope:** Priority 3 of the production-reconciliation programme.
**Verdict for this document:** the repository-level defect is **RESOLVED**. Production is
**unchanged** and the ledger is **not** reconciled. Those were never the same task.

Every claim carries a provenance class:

- **VERIFIED LIVE** — read from production project `enhvqlqsuulfjyvmqxxv`, read-only.
- **VERIFIED IN ISOLATED TEST** — proven by running the code against a disposable database.
- **REPOSITORY-VERIFIED** — established by reading the repository.
- **UNVERIFIED** — not established.
- **BLOCKED** — requires owner authorisation.

---

## 1. What was actually wrong

`public.enquiries` exists in production. Nothing in this repository created it.

Five entries in `supabase_migrations.schema_migrations` created and evolved it, applied
directly to production on 21–23 November 2026. None has a corresponding file in
`supabase/migrations/`. A fresh reconstruction from the chain therefore could not build the
enquiry layer at all — the table, its three indexes, and `enquiry_metrics()` were absent.

The repository worked around this by **stubbing the table in three separate files**:

| Where                                     | What it contained                                                |
| ----------------------------------------- | ---------------------------------------------------------------- |
| `supabase/enquiries.sql`                  | A loose file. Not a migration. Never applied by the chain.       |
| `scripts/db/migration-sequence-check.mjs` | An inline 6-column stub, plus a comment admitting it was a copy. |
| `scripts/backup/lib/shaped-db.mjs`        | Another inline stub with its own column set.                     |

And a fourth, which nobody noticed until this investigation:

| `scripts/backup/logical-backup.mjs` | A backup round-trip fixture that happened to create `public.enquiries` with four columns. |

So the table had **four definitions** and one of them disagreed with production on column
count. This is the actual defect. The missing migration was a symptom of it.

**VERIFIED LIVE:** production `enquiries` has 8 columns, 3 constraints, 4 indexes, RLS enabled
with zero policies, ACL `{postgres=arwdDxtm, service_role=arwdDxtm}`.

---

## 2. What the five entries actually say

Captured read-only from `supabase_migrations.schema_migrations.statements`, preserved verbatim
in `evidence/production-only-entries-2026-12-12.json`. **VERIFIED LIVE.**

They are **cumulative, not independent**. Each extends what the previous one built.

| Version          | Name                               | Effect                                                                                                                                                                                                                           |
| ---------------- | ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `20261121150119` | `create_private_enquiries`         | **Creates** the table: `id`, `created_at`, `payload`, `notification` + CHECK. Adds `enquiries_created_at_idx`. Enables RLS. Revokes all from `public`/`anon`/`authenticated`. Grants `select, insert, update` to `service_role`. |
| `20261121174336` | `enquiry_admin_and_metrics`        | `grant delete` to `service_role`. Creates `enquiry_metrics()` — **v1**, UTC, no `deleted_at` filter.                                                                                                                             |
| `20261122135550` | `enquiry_notification_diagnostics` | Widens the notification CHECK to include `ambiguous`. Adds `notification_detail jsonb`, `notification_message_id text`.                                                                                                          |
| `20261123055948` | `enquiry_workflow_and_recycle_bin` | Adds `workflow_status` + CHECK, `deleted_at`, and two indexes. Rewrites metrics (**v2**, still UTC) to exclude soft-deleted rows.                                                                                                |
| `20261123060651` | `enquiry_metrics_orders_months`    | **Final** metrics (v3): `Africa/Lagos` timezone, adds `orders` and `months` keys.                                                                                                                                                |

**Three successive bodies of `enquiry_metrics()` exist in the ledger.** Only v3 is correct.
Any reconstruction that reads the ledger and replays it in order ends up at v3; any
reconstruction that reads a single entry might not.

This is why the five could not simply be turned into five migration files.

---

## 3. What was done, and why it is safe

A single **baseline** migration: `supabase/migrations/20261121000000_enquiries_baseline.sql`.

It states the **net result** of all five entries, not their sequence. Applied to an empty
database it builds exactly what production has. Applied to production it is a **no-op**.

### Why a baseline and not a replay

Replaying the five verbatim would:

- run `create table public.enquiries` against a database that already has it → **error**;
- reconstruct v1 and v2 of `enquiry_metrics()` and then overwrite them → pointless churn;
- re-issue `revoke all … from public, anon, authenticated` and the service_role grants →
  redundant, but harmless.

A baseline avoids all three. This is also what Supabase's own guidance recommends for
"schema drift" projects: capture the live state as a new baseline rather than fabricating
history.

### Why it is safe against production

Every statement is guarded. **VERIFIED IN ISOLATED TEST**, and asserted by
`test:baseline-fidelity`:

- `create table if not exists`, `create index if not exists`, `add column if not exists`;
- constraints (which have no `if not exists` in PostgreSQL) are added inside `do $$` blocks
  that check `pg_constraint` first;
- no `drop table`, `drop column`, `truncate`, `delete from`, or `alter column … type`;
- no reference to `supabase_migrations` — it **cannot** touch the ledger.

### What applying it would and would not do

|                     | Effect                                                                             |
| ------------------- | ---------------------------------------------------------------------------------- |
| Schema              | **No change.** The table and function already exist in the required shape.         |
| Ledger              | **No reconciliation.** A version row would be added; the five orphan entries stay. |
| `MIGRATIONS_FAILED` | **Not affected.** See `07-migrations-failed-root-cause.md`.                        |

**Applying this migration is therefore not the fix for the ledger mismatch.** It is the fix
for the repository defect. Those are separate problems and conflating them is how a "fix" ends
up corrupting a ledger. **Applying it is BLOCKED pending owner authorisation** — not because it
is unsafe, but because it writes to production and that is outside this workstream's boundary.

---

## 4. One source of truth, enforced

`scripts/db/base-schema.mjs` now reads the baseline migration and exports it. Both fixtures
import from it. The two inline stubs are gone. `supabase/enquiries.sql` is deleted.

`test:base-schema-single-source` (6/6) scans **271 files** and asserts that exactly one file
declares the table — the baseline — with a negative control proving the matcher can fail.

**The old parity test was retired, not fixed.** `test:base-schema-parity` compared three
hand-written copies to keep them honest. That is the correct guard for the wrong architecture:
it would have kept the copies in sync and preserved the duplication forever. Its own failure
message said to delete it once a migration existed. It was deleted.

`scripts/backup/logical-backup.mjs`'s fixture was renamed to `backup_fixture_rows`. It is a
round-trip test that needs _a_ table with a JSONB column, RLS and a trigger. Naming it
`enquiries` made it a fourth definition that no one was comparing.

---

## 5. Proof the repository can now reconstruct production

**VERIFIED IN ISOLATED TEST.** Building from the migration chain alone:

|                           | Before                      | After        |
| ------------------------- | --------------------------- | ------------ |
| Migrations applied        | 22 / 23 failed at the first | **23 / 23**  |
| Tables produced           | 34                          | 35           |
| Production tables covered | 27 of 28                    | **28 of 28** |
| Missing vs production     | **1 — `enquiries`**         | **0**        |
| Extra vs production       | 6                           | 6            |

The 6 extras are `growth_documents`, `growth_document_events`, `growth_backup_runs`,
`growth_notification_preferences`, `growth_notifications`, `growth_task_assignments` — exactly
the tables of the ten unapplied migrations `20261201000001`–`000010`. They are the _intended_
result of a fresh build and the reason `test:production-fidelity` (which models production,
not a fresh install) is kept separate from `test:migrations`.

`enquiries` reproduces production exactly, checked by **column name in ordinal order**, not by
count:

```
id, created_at, payload, notification,
notification_detail, notification_message_id, workflow_status, deleted_at
```

8 columns · 3 constraints · 4 indexes · RLS enabled · 0 policies · `enquiry_metrics()` STABLE,
SECURITY INVOKER, `search_path` pinned empty.

`test:baseline-fidelity` (9/9) is the check that this stays true. It applies the baseline to an
empty database and compares the catalog against recorded production truth.

> **A note on how that test was built.** Its first version passed 9/9 while checking only the
> column _count_, so renaming `notification_message_id` to anything else still passed. Mutation
> testing found this; the test now compares names. A count is not a schema.

---

## 6. Two ratchets regressed, deliberately

Two existing tests failed after the change. Both failures were **correct** — the tests encoded
the old architecture. Neither was silenced; both were rewritten to assert the new one.

**`test:schema-inventory`**

|                  | Was | Now   | Why                                                                                                                                                                                          |
| ---------------- | --- | ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `LOOSE_ONLY`     | 5   | **0** | Objects moved _into_ the chain. This is the goal being met.                                                                                                                                  |
| `AMBIGUOUS_BOTH` | 6   | **9** | The three enquiries objects are now defined both in the migration and in the retained provenance files. Dual-defined is what this metric measures, so it rose for a benign, recorded reason. |
| `STAGED_ONLY`    | 14  | 14    | Unchanged. `manager_access.sql` is still outside the chain.                                                                                                                                  |

The assertion **"the repository still cannot be rebuilt from migrations alone"** has been
**inverted**. It guarded the defect; it now guards the fix.

**`verify:package`** — expected 22 migration files, found 23. Updated to 23, with the baseline
counted as unapplied (it has no ledger row in production).

---

## 7. What is still not true

- **The ledger is not reconciled.** Production still has five entries with no repository
  migration and will gain a sixth if the baseline is applied. Reconciling it means deciding
  whether to `migration repair` — **BLOCKED**, and explicitly _not_ done. `supabase migration
repair` was never run.
- **No migration was applied to production.** Everything above about production is read-only.
- **`MIGRATIONS_FAILED` is still unexplained.** The baseline does not address it and must not
  be presented as if it does.
- **The six extra tables are still unapplied.** Their migrations exist and are ordered, but
  applying them is a separate, owner-authorised decision with its own review.

---

## 8. Standing verdict

**Repository: READY.** The chain reconstructs the production schema with zero missing tables
and zero duplicated objects, and a single source of truth is enforced by a test that has been
mutation-tested.

**Production operation: NOT READY.** The ledger mismatch is unresolved, `MIGRATIONS_FAILED` is
unexplained, ten migrations are unapplied, and the security remediation in
`02-security-remediation-matrix.md` has not been applied.
