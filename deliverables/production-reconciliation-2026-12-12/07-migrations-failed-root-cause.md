# `MIGRATIONS_FAILED` — root cause and safe recovery

**Date:** 2026-12-12 · **Status:** explained. **Nothing was retried, repaired, marked applied,
or changed.** All inspection was read-only.

Evidence classes: **VERIFIED LIVE**, **VERIFIED IN ISOLATED TEST**, **REPOSITORY-VERIFIED**,
**OFFICIAL DOCUMENTATION**, **UNVERIFIED**, **BLOCKED**.

---

## 1. Root cause

**The status is a control-plane label, not a database state.** It records the outcome of the
last preview-branch build attempt, not whether the database is sound.

**VERIFIED LIVE** — the decisive evidence:

| Observation                | Value                              |
| -------------------------- | ---------------------------------- |
| Branch `main` `created_at` | `2026-11-23T19:20:55.619482+00:00` |
| Branch `main` `updated_at` | `2026-11-23T19:20:55.619482+00:00` |
| Branch `is_default`        | `true`                             |
| Branch project status      | `ACTIVE_HEALTHY`                   |
| Production Postgres        | **ACTIVE_HEALTHY**, PG 17.12       |

`created_at == updated_at`. The status string has **not been recomputed since the branch
record was first written**. Whatever produced `MIGRATIONS_FAILED` did so on or before
2026-11-23 and the platform has not revisited the record.

**OFFICIAL DOCUMENTATION.** Supabase's branching documentation states that a branch is built
by _replaying the migration history against a fresh database_, and that when that replay fails
the branch is left empty or partial with status `MIGRATIONS_FAILED`. It further states that
this _"almost always means the migration history on main is out of sync with its actual live
schema, commonly because a change was made directly in the SQL Editor... that was never
captured as a migration file."_

**REPOSITORY-VERIFIED — this is exactly the condition that exists here.**

Every migration in the ledger was applied through a mechanism that stored SQL in
`supabase_migrations.schema_migrations.statements`, and **all resulting objects are owned by
`postgres`** (`enquiries`, `enquiry_metrics()`, `growth_prospects`,
`site_analytics_events` — **VERIFIED LIVE**). The repository also carries five loose
`supabase/*.sql` files that correspond to production ledger entries:

| Production ledger entry (version · name)              | Repo file                                  | Relation                                                   |
| ----------------------------------------------------- | ------------------------------------------ | ---------------------------------------------------------- |
| `20261121150119` · `create_private_enquiries`         | `supabase/enquiries.sql`                   | repo file is **newer** (+404 chars): adds policies/columns |
| `20261121174336` · `enquiry_admin_and_metrics`        | `supabase/enquiry-admin.sql`               | repo file is a **fragment** (−1146)                        |
| `20261122135550` · `enquiry_notification_diagnostics` | `supabase/enquiry-notification-detail.sql` | **identical modulo letter case**                           |
| `20261123055948` · `enquiry_workflow_and_recycle_bin` | `supabase/enquiry-workflow.sql`            | repo file is a **fragment** (−1177)                        |
| `20261123060651` · `enquiry_metrics_orders_months`    | `supabase/enquiry-metrics.sql`             | **identical modulo letter case**                           |

So production contains work that was applied as migration history but whose repository
counterparts are incomplete or superseded. A branch replaying _this repository's_ history
would not reconstruct production — which is precisely the failure mode the documentation
describes.

**Conclusion:** `MIGRATIONS_FAILED` is a **stale label** recording a branch-replay divergence
that arose around 2026-11-23. It is a real signal about repository/production fidelity. It is
**not** evidence that production is broken.

---

## 2. The five questions, answered

### Q1 — What exact migration or operation caused the status?

**Not established with certainty — and cannot be from the available access.** The failure
detail lives in the branch **creation workflow logs**, which are not exposed by any available
tool (the Management API branch-list endpoint returns metadata only; there is no log-body
endpoint reachable here). To retrieve it, someone with dashboard access must open
**Branches → View logs** on `main`.

What _is_ established: the record was written at 2026-11-23T19:20:55Z and never updated. The
most likely trigger, per the documented failure mode, is the replay divergence in §1. That is
a **supported inference**, not a proven specific statement.

**Status: UNVERIFIED (specific statement) / VERIFIED LIVE (timing and metadata).**

### Q2 — Historical or still active?

**Historical, with a caveat.** `updated_at` is 2026-11-23; nothing has touched the record
since. Production has since received migrations (`site_analytics` and `growthos_lifecycle` on
2026-11-30) that are newer than the failure timestamp, and those applied cleanly. A currently
_failing_ migration pipeline would not have accepted two more migrations four days later.

The caveat: a status that is never recomputed is also not _re-verified_. The system is not
re-checking. It is stale, not resolved.

**Status: VERIFIED LIVE.**

### Q3 — Does the Supabase migration system consider the database inconsistent?

**On the evidence available: no.** Every consistency probe returns clean
(**VERIFIED LIVE**, 2026-12-12):

| Probe                                                   | Result                                                                                          |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Tables with zero columns (mid-`create table` signature) | **0**                                                                                           |
| Invalid indexes in `public`                             | **0**                                                                                           |
| Unvalidated constraints in `public`                     | **0**                                                                                           |
| Orphaned (non-internal) triggers                        | **0**                                                                                           |
| Tables with no owner                                    | **0**                                                                                           |
| `FORCE ROW LEVEL SECURITY` on 28 RLS tables             | 0 — **by design**, not a defect                                                                 |
| Relations                                               | 28 tables + 1 view + 6 sequences                                                                |
| RLS                                                     | 28 of 28 tables enabled                                                                         |
| Triggers                                                | 5                                                                                               |
| Unvalidated constraints anywhere                        | **1** — `realtime.messages.messages_payload_exclusive`, a **platform-managed** schema, not ours |

The one unvalidated constraint deserves its sentence: it is in `realtime`, created by the
platform, and `NOT VALID` there is a platform implementation detail. It is **not** a signature
of a failed application migration.

**Status: VERIFIED LIVE** for the probes; the platform's internal opinion is **UNVERIFIED**
because no tool exposes it.

### Q4 — Related to the 9 version mismatches, production-only entries, or something else?

**Related to the production-only entries, and _not_ to the version mismatches — which turn out
to be far less serious than previously reported.**

This required re-deriving, and the earlier framing was wrong:

- **Version mismatch is bookkeeping.** Production records _application_ timestamps
  (`20261123185421`); the repository uses _authored_ timestamps (`20261123000000`). Comparing
  the SQL production actually stored against the repository files: **11 of 12 are
  byte-identical** after removing the `begin;`/`commit;` wrapper the CLI strips, and the 12th
  (gmail) is proven equivalent by executing both variants and diffing catalog state.
  See `evidence/production-ledger-sql-2026-12-12.json` and `npm run verify:ledger-sql`.
  **A branch cannot fail on version numbers.** It fails on _statements_.
- **Production-only entries are the real gap.** Those five have no complete repository
  migration, so a replay cannot reproduce them. Two are identical modulo letter case; two are
  fragments; one is superseded by a newer file.

**Status: VERIFIED IN ISOLATED TEST / REPOSITORY-VERIFIED.**

### Q5 — Is any migration partially applied?

**No.** The ten unapplied migrations have left **no trace** — the objects only they create are
absent (**VERIFIED LIVE**):

| Object                                        | Expected from    | Present    |
| --------------------------------------------- | ---------------- | ---------- |
| `growth_documents`                            | `20261201000003` | **absent** |
| `growth_document_events`                      | `20261201000003` | **absent** |
| `backup_runs`                                 | `20261201000005` | **absent** |
| `growth_backup_runs`                          | `20261201000005` | **absent** |
| `growth_task_assignments`                     | `20261201000002` | **absent** |
| `growth_authorize_document_access(uuid,uuid)` | `20261201000003` | **absent** |

Partial application would show some of these present. None are. The unapplied set is
**unstarted**, which is the safe state.

**Status: VERIFIED LIVE.** Encoded as a probe with a negative control in
`scripts/db/migrations-failed-probe.mjs` — injecting `growth_documents` flips the verdict to
`FAIL (partial application)`.

---

## 3. Does a supported recovery mechanism exist?

**Yes, but none of it should be used yet, and one documented step must not be followed
blindly.**

**OFFICIAL DOCUMENTATION** — the documented recovery is:

1. Branch → **View logs** to find the failing step.
2. Postgres logs: entries beginning `execute <unnamed>:` are replayed statements; the one
   marked error is the cause.
3. `supabase migration fetch` to compare recorded migrations against the live schema.
4. Correct the migration file, then `supabase migration repair <timestamp> --status applied`.
5. Recreate or rebase the branch.

**The hazard.** Step 4 — `migration repair --status applied` — **writes to the migration
ledger.** It is precisely the kind of production mutation the standing constraints prohibit
without explicit approval. Worse, applied here on a wrong guess it would permanently record
that work happened, destroying the evidence needed to fix it properly. It also may not even be
needed: the ledger already agrees with production's schema (17 rows, matching objects).

**Branches cannot be reset or deleted here either**: `reset_branch` and `delete_branch` both
refuse the default branch, by design.

**What is therefore recommended:**

- **Do not repair the ledger.** Nothing is broken in it, and repair would overwrite the only
  record of what was actually applied.
- **The status does not block production work.** It is a stale label; migrations can still be
  applied by the mechanism that has been applying them.
- **Retrieve the branch log** (human, dashboard) to confirm or replace the inference in §2 Q1.
  That is the one piece of evidence still missing, and it is unavailable to any tool here.
- **Then, if a clean branch is ever wanted**, the documented path is: make the repository
  history reproduce production, recreate the branch, and let the status recompute on its own.
  That is a repository-side fix, not a production mutation — which makes it the only route
  that respects the constraints.

---

## 4. Safe recovery proposal

Ordered, with authorisation boundaries marked.

| #   | Action                                                                                  | Requires approval?                                            | Risk                                  |
| --- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------- | ------------------------------------- |
| R1  | Open **Branches → View logs** on `main`; read the failing step                          | **No** — read-only, human, dashboard                          | none                                  |
| R2  | Capture the Postgres log entries beginning `execute <unnamed>:`                         | **No** — read-only                                            | none                                  |
| R3  | Record findings in this document; update §2 Q1 from inference to fact                   | No                                                            | none                                  |
| R4  | Decide the reconciliation strategy for the 5 production-only entries (priority 3 work)  | No                                                            | none                                  |
| R5  | Make repo history reproduce production; prove with `test:migrations` on a disposable DB | No                                                            | none                                  |
| R6  | Recreate/rebase the branch so the status recomputes                                     | **YES** — creates a Supabase project resource, may incur cost | low, reversible                       |
| R7  | Only if R1/R2 prove a genuine ledger fault: `supabase migration repair`                 | **YES** — writes the migration ledger                         | **high — destroys evidence if wrong** |

**R1–R5 are all repository/dashboard read work and can proceed without production mutation.**
R6 costs money and creates infrastructure. R7 is the only step that writes to production
metadata, and the recommendation is **not to do it** unless R1/R2 prove it necessary.

---

## 5. What this changes

- `MIGRATIONS_FAILED` should **stop being described as a release blocker on the database**. It
  is a stale control-plane label about _branch replay fidelity_, and production is healthy and
  internally consistent.
- It should **remain a flag on repository fidelity** — which is the same thing priority 3
  (migration reconciliation) exists to fix.
- The severity of "9 version mismatches" drops substantially: they are filing conventions, and
  11 of 12 stored SQL bodies are byte-identical to the repository.
- The genuine remaining gap is the **5 production-only entries**, and that is now priority 3's
  problem rather than an unexplained platform failure.

One residual honesty note: **the specific failing statement is still unknown.** The branch
workflow log is not reachable from here, and this report does not pretend the inference in §1
is a measurement. R1 closes that, and it needs a human with dashboard access.
