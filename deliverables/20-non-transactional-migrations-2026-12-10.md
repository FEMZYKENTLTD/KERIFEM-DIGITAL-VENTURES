# The eight non-transactional legacy migrations

**Date:** 2026-12-10
**Evidence:** `npm run test:partial-failure` (reproduces every number below)
**Scope:** analysis and forward-only recommendations only. **No historical migration was modified.**

---

## Method, and what it measures

Each migration is applied to a disposable database that already reflects it. Then,
for every statement boundary, a _fresh_ database is brought to the migration's
pre-state, the first N statements are applied (as an interrupted run would), the
session is rolled back, and the whole file is replayed.

That measures the thing that matters after a failed deployment: **what is left
behind, and can the file simply be run again?**

A migration is:

- **recoverable-by-retry** — a retry converges. Either the file is transactional, or
  its only failure mode is an error on an object that already exists, and the
  remaining work is additive.
- **requires-repair** — a retry is blocked by objects the failed run left behind, so
  the operator must drop or rename something before the file can apply. This is the
  class that turns one incident into two.

| Migration                                          | Statements | Objects created | Worst-case objects left behind | Boundaries where retry is blocked | Verdict              |
| -------------------------------------------------- | ---------- | --------------- | ------------------------------ | --------------------------------- | -------------------- |
| `20261123000000_growthos_foundation`               | 21         | 9               | **8**                          | 20                                | requires-repair      |
| `20261123010000_growthos_intelligence`             | 32         | 13              | **13**                         | 31                                | requires-repair      |
| `20261123020000_growthos_csv_import`               | 3          | 1               | 1                              | 2                                 | recoverable-by-retry |
| `20261123050000_growthos_delete_prospect`          | 9          | 3               | **3**                          | 8                                 | requires-repair      |
| `20261128090000_growthos_campaigns`                | 10         | 5               | **5**                          | 4                                 | requires-repair      |
| `20261128164319_growthos_gmail_connection`         | 13         | 5               | **5**                          | 12                                | requires-repair      |
| `20261128182200_growthos_hunter_discovery_limiter` | 10         | 3               | **3**                          | 9                                 | requires-repair      |
| `20261128184655_growthos_hunter_contacts`          | 17         | 6               | **6**                          | 16                                | requires-repair      |

The two **transactional** files (`…000002`, `…000003`) leave **0** objects behind at
every boundary: they fail on retry but roll back cleanly. They are not in this
class and need no corrective migration.

### One correction to the earlier count

`20261123020000_growthos_csv_import` is non-transactional but **safe to retry**: it
contains exactly one object (`create function public.growth_import_prospects`), so
the only thing a retry can collide with is that function. There is no partial state
to be stuck in. Of the eight, seven genuinely require repair.

---

## Per-migration reports

### 1. `20261123000000_growthos_foundation`

- **Statements that can leave partial state:** 2 × `create table` (unguarded),
  4 × `create index` (unguarded), 2 × `create policy` (unguarded), plus grants.
- **Objects created:** `growth_prospects`, `growth_activity`, 4 indexes, 2 policies,
  and the activity trigger.
- **Dependencies:** none inbound. This is the root of the GrowthOS graph;
  `growth_prospects` is referenced by foreign keys from `growth_intelligence`,
  `growth_hunter_contacts` and `growth_delete_prospect`.
- **Safe retry:** **no.** A failure after `create table growth_prospects` leaves the
  table and its indexes; a retry fails immediately with
  `relation "growth_prospects" already exists` and nothing after it ever applies.
- **Forward-only corrective preferable:** **yes**, but not urgently — it only bites
  if the migration is ever re-run, which the ledger normally prevents. A corrective
  `create table if not exists` + `create index if not exists` +
  `drop policy if exists … ; create policy …` companion would make it idempotent
  without touching history.
- **Simulated partial failure:** cut after statement 1 → 1 object left behind, retry
  blocked, state not complete.
- **Data-loss risk:** none directly. **Locking risk:** `create index` (not
  `concurrently`) takes a `SHARE` lock, blocking writes to the table for its
  duration — on an empty table this is instantaneous; on a populated one it is not.

### 2. `20261123010000_growthos_intelligence`

- **Statements that can leave partial state:** 3 × `create table`, 5 × `create
index`, 4 × `create policy`, 2 foreign keys.
- **Objects created:** 13 — the largest surface of the eight.
- **Dependencies:** inbound on `growth_prospects` (FK). Its FK constraints also need
  `growth_prospects_pkey`, so a partial apply can leave tables without referential
  integrity — tables that exist, accept rows, and enforce nothing.
- **Safe retry:** **no.** 31 of 32 boundaries block a retry.
- **Forward-only corrective preferable:** **yes** — highest value of the eight,
  because it creates the most objects and therefore has the most partial states.
- **Simulated partial failure:** worst case 13 objects left behind.
- **Data-loss risk:** none. **Locking risk:** the same non-concurrent index issue on
  `growth_evidence` and `growth_agent_runs`.

### 3. `20261123020000_growthos_csv_import`

- **Statements that can leave partial state:** one — `create function`.
- **Dependencies:** calls `public.growth_is_owner()`, which must exist. This is why
  the reserve-order matters; the function body is PL/pgSQL, so it is not validated at
  create time, meaning a missing `growth_is_owner` would NOT fail here and would
  instead fail at first call.
- **Safe retry:** **yes.** Re-running fails on
  `function "growth_import_prospects" already exists`, but the pre-state is
  identical to the post-state for every other object. Nothing is stuck.
- **Forward-only corrective preferable:** **no.** `create or replace function` in
  the original would have made it idempotent; a companion is not worth it.
- **Simulated partial failure:** 1 object left behind, retry converges.
- **Data-loss/locking risk:** none; no DDL on populated tables.

### 4. `20261123050000_growthos_delete_prospect`

- **Statements that can leave partial state:** `create table growth_deletion_audit`,
  `create policy`, `create function growth_delete_prospect`.
- **Dependencies:** `growth_is_owner()`, `growth_prospects`.
- **Safe retry:** **no.** 8 of 9 boundaries blocked.
- **Forward-only corrective preferable:** **yes** — and this one carries the sharpest
  consequence. `growth_delete_prospect` is a `SECURITY DEFINER` function that
  **deletes prospect rows**. A partial apply that creates the audit table but not the
  function leaves the delete path absent (safe), but one that creates the function
  without the audit table leaves a delete that cannot be audited. Order matters and
  the file's order is correct — but a failure between them is silent.
- **Simulated partial failure:** 3 objects left behind.
- **Data-loss risk:** **material** if re-applied in a way that recreates the function
  against a different table order; otherwise none, because the function deletes and
  audits in one transaction.

### 5. `20261128090000_growthos_campaigns`

- **Statements that can leave partial state:** `create table` (already
  `if not exists`), 2 × `create index if not exists`, 4 × `create policy`
  (**unguarded**).
- **Dependencies:** `growth_prospects`, `growth_is_owner()`.
- **Safe retry:** **no** — but only because of the policies. The table and indexes are
  already guarded; the four `create policy` statements are not. This is the
  narrowest defect of the set: **adding `drop policy if exists` before each
  `create policy` would make the whole file idempotent.**
- **Forward-only corrective preferable:** **yes**, and cheapest to fix — four lines.
- **Simulated partial failure:** 5 objects left behind; 4 boundaries blocked.
- **Data-loss/locking risk:** none.

### 6. `20261128164319_growthos_gmail_connection`

- **Statements that can leave partial state:** 2 × `create table`, plus grants and
  a `comment on`.
- **Objects created:** `growth_gmail_connection` (singleton credential store),
  `growth_gmail_connection_audit`, and 3 functions.
- **Dependencies:** `growth_is_owner()`.
- **Safe retry:** **no.** 12 of 13 boundaries blocked.
- **Forward-only corrective preferable:** **yes**, but note **this file holds the
  encrypted refresh token column**. A corrective migration must not touch that
  column's definition; only the `create table if not exists` guard should change.
- **Simulated partial failure:** 5 objects left behind.
- **Data-loss risk:** **the highest of the eight.** A "repair" that drops and recreates
  `growth_gmail_connection` would destroy the stored Gmail refresh token, and
  production currently holds **1 row**. Any repair must be `if not exists`, never
  drop-and-create. This is the migration to be most careful with.

### 7. `20261128182200_growthos_hunter_discovery_limiter`

- **Statements that can leave partial state:** `create table
growth_discovery_requests`, 1 index, 1 policy, 2 functions.
- **Dependencies:** `growth_is_owner()`.
- **Safe retry:** **no** — 9 of 10 boundaries blocked.
- **Forward-only corrective preferable:** **yes.**
- **Simulated partial failure:** 3 objects left behind.
- **Data-loss/locking risk:** none. The rate-limiter reads a table the app treats as
  append-only; a partial apply that creates the table without the function leaves the
  rate limit unenforced, so a repair should be followed by a check that the function
  exists.

### 8. `20261128184655_growthos_hunter_contacts`

- **Statements that can leave partial state:** 2 × `create table`, 2 × index,
  3 × policy, plus FK constraints.
- **Dependencies:** `growth_prospects` (FK), `growth_is_owner()`.
- **Safe retry:** **no** — 16 of 17 boundaries blocked.
- **Forward-only corrective preferable:** **yes.**
- **Simulated partial failure:** 6 objects left behind.
- **Data-loss/locking risk:** none.

---

## Recommendation

**Do not rewrite the eight.** They are applied in production, their ledger rows are
the record of what ran, and editing them makes the repository disagree with the
database in a way no test can settle. Three measures instead:

1. **Snapshot discipline (now).** The runbook requires a verified backup before any
   re-application of these eight. A partial apply is detectable by comparing the
   catalogue against the digest in deliverable 19 §3.1.

2. **Forward-only companions (only if a re-run is ever needed).** Each companion is
   `create … if not exists` / `drop policy if exists` + `create policy`, and must
   never drop-and-create a table. Table of guards needed:

   | Migration                | Guards required                                 |
   | ------------------------ | ----------------------------------------------- |
   | foundation               | 2 tables, 4 indexes, 2 policies                 |
   | intelligence             | 3 tables, 5 indexes, 4 policies                 |
   | csv_import               | `create or replace function`                    |
   | delete_prospect          | 1 table, 1 policy, `create or replace function` |
   | campaigns                | 4 policies                                      |
   | gmail_connection         | 2 tables (**never drop**)                       |
   | hunter_discovery_limiter | 1 table, 1 index, 1 policy                      |
   | hunter_contacts          | 2 tables, 2 indexes, 3 policies                 |

3. **Forward-only policy for new work (in force).** Every new migration uses
   `begin`/`commit` and guards object creation. Both December security migrations do,
   and the suite enforces the resulting state.

**Fresh-install vs upgrade consistency:** `npm run test:migrations` applies all 21
on a fresh database (35 tables, 0 failures) and the production-shaped run applies the
same set with Supabase's defaults (36 relations). Both paths converge, so a
corrective migration is not needed to keep them consistent — only to make a _re-run_
safe.
