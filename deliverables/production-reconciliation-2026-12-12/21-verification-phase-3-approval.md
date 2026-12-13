# Final approval recommendation — verification phase 3

> **SUPERSEDED DECISION REGISTER — historic record only.** This file's `D`-numbering (D1–D6) is scheme D.
> The canonical authorization register is **`25-canonical-authorization-register.md`**.
> D1–D5 match canonical; D6 (merge) also matches. The register in §here is the authority.
> Nothing in this document is current authorization. None of D1–D8 is approved.

**Date:** 2026-12-06 · **Branch:** `arena/cb1c55ce-kerifem-digital-ventures` · **HEAD reviewed:** `09bd937`
**PR #37: OPEN and DRAFT.** Nothing merged, deployed or applied to production.

No production DDL, DML, grant, revocation, migration, backup, data transfer or credential change
was performed. Production investigation was read-only `SELECT` against the catalogue.

---

## 0. What changed in this phase

Four things were found that the previous package did not contain, and one of them is serious:

| #   | Finding                                                                                                                                                                     | Severity                                                          |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| 1   | **The DR drill's exit code ignored its own completeness check.** Omitting an entire table from the export left `"completeness_ok": false` in the report and still exited 0. | High — it is the drill that was supposed to prevent exactly this  |
| 2   | C1's earlier reproduction **under-tested the defect** in three ways, two of which made it look smaller than it is                                                           | Medium — affects the accuracy of the recommendation, not the code |
| 3   | The recovery runbook described the `auth` dependency only as a COPY-phase problem                                                                                           | Medium — an operator could mis-sequence a real recovery           |
| 4   | Two rival restore implementations exist; the six commits under review mostly deepened the one that is **not** the production artifact                                       | Medium — review effort was partly aimed at the wrong path         |

All four are corrected or documented below. **Finding 1 is fixed with a mutation guard.**
**Finding 2 is fixed with a corrected harness.** **Finding 3 is fixed in the runbook.**
**Finding 4 is a scope fact the owner should know, not a code defect.**

---

## 1. The production trigger defect — confirmed scope

Verified read-only against project `enhvqlqsuulfjyvmqxxv` (PostgreSQL 17.12), and reproduced on
real PostgreSQL 16.2 locally. Provenance: **VERIFIED LIVE** + **VERIFIED IN ISOLATED TEST**.

### 1.1 Exact objects, from `pg_catalog` (not from documentation)

| Table              | Trigger                 | Timing / events        | Function                    | `tgenabled` | SECURITY DEFINER                        |
| ------------------ | ----------------------- | ---------------------- | --------------------------- | ----------- | --------------------------------------- |
| `growth_prospects` | `growth_prospect_audit` | AFTER INSERT OR UPDATE | `growth_log_prospect()`     | **O**       | yes, owner `postgres`, `search_path=''` |
| `growth_prospects` | `growth_prospect_touch` | BEFORE UPDATE          | `growth_touch_prospect()`   | **O**       | no                                      |
| `growth_evidence`  | `growth_evidence_audit` | AFTER INSERT           | `growth_log_intelligence()` | **O**       | yes                                     |
| `growth_tasks`     | `growth_tasks_audit`    | AFTER INSERT OR UPDATE | `growth_log_intelligence()` | **O**       | yes                                     |
| `growth_tasks`     | `growth_tasks_touch`    | BEFORE UPDATE          | `growth_touch_prospect()`   | **O**       | no                                      |

`auth.uid()` in production is `coalesce(nullif(current_setting('request.jwt.claim.sub',true),''),
(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid`. It reads a **session
GUC**, not the current role. That single fact decides everything below: `service_role` does not
imply a NULL actor, and `postgres` does not imply a non-NULL one.

All four tables have RLS enabled, **not forced**; `service_role` and `postgres` both have
`rolbypassrls = true`; `anon`/`authenticated` do not. Live data state: **0 rows** in all four
tables, 1 row in `auth.users`.

### 1.2 Grants — the premise most write-ups get wrong

| Table    | `postgres` | `authenticated`                              | **`service_role`** | `anon`  |
| -------- | ---------- | -------------------------------------------- | ------------------ | ------- |
| all four | full       | SELECT/INSERT (+UPDATE on prospects & tasks) | **nothing**        | nothing |

`service_role` holds **no privilege at all** on these tables — `20261123040000_growthos_restrict_service_role.sql`
revoked them deliberately, with a stated rationale. So a service-role write fails in the **ACL**,
one step before any trigger is reached. Any remediation that "fixes service_role" is aimed at a
path that cannot reach the defect.

### 1.3 The behaviour matrix — real PostgreSQL 16.2, `evidence/c1-verification-2026-12-06/`

`created_by` deliberately **not supplied**, so the column default is exercised:

| Context                     | prospects INSERT             | evidence INSERT                | tasks INSERT                   |
| --------------------------- | ---------------------------- | ------------------------------ | ------------------------------ |
| `postgres` + JWT            | ok                           | ok                             | ok                             |
| `postgres`, no JWT          | **FAIL** `actor_id` NOT NULL | **FAIL** `created_by` NOT NULL | **FAIL** `created_by` NOT NULL |
| `authenticated` owner + JWT | ok                           | ok                             | ok                             |
| `authenticated`, no JWT     | **FAIL** RLS                 | **FAIL** RLS                   | **FAIL** RLS                   |
| `service_role` ± JWT        | **FAIL** permission denied   | **FAIL** permission denied     | **FAIL** permission denied     |
| `anon` ± JWT                | **FAIL** permission denied   | **FAIL** permission denied     | **FAIL** permission denied     |

Updates, where the column default is **not** re-evaluated and therefore **only the trigger** can fail:

| Context                     | prospects UPDATE                             | tasks UPDATE                 |
| --------------------------- | -------------------------------------------- | ---------------------------- |
| `postgres`, no JWT          | **FAIL** `actor_id` NOT NULL                 | **FAIL** `actor_id` NOT NULL |
| `postgres` + JWT            | ok                                           | ok                           |
| `authenticated` owner + JWT | ok                                           | ok                           |
| `authenticated`, no JWT     | blocked — RLS hides the row, 0 rows affected | same                         |
| `service_role` / `anon`     | permission denied                            | permission denied            |

**So the defect affects both inserts and updates, and by two independent layers** — which is why
"it works from the UI" and "it fails in a script" are both true simultaneously.

### 1.4 Is a valid actor available? Per context

| Context                                                                   | Actor available?          | Defect fires?         |
| ------------------------------------------------------------------------- | ------------------------- | --------------------- |
| Authenticated owner through the UI (`requireOwner()`, anon key + cookies) | **yes**                   | **no**                |
| `postgres` running DDL/scripts/migrations with no JWT                     | **no**                    | **yes**               |
| `service_role`                                                            | n/a — no table privileges | fails earlier, on ACL |
| `authenticated` without JWT                                               | no                        | yes                   |
| **Restore / replay**                                                      | **no**                    | **yes**               |

### 1.5 Three isolated layers, each reproduced

1. **Column default** — `created_by uuid not null default auth.uid()` on `growth_evidence` and
   `growth_tasks`. Fails _before_ any trigger runs.
2. **Audit trigger** — `growth_log_prospect()` / `growth_log_intelligence()` insert `auth.uid()`
   into `growth_activity.actor_id`, which is NOT NULL. Reproduced with `created_by` supplied, so
   this layer is proven independent of layer 1.
3. **Non-deferrable FK** — `growth_activity.actor_id → auth.users(id)` with
   `condeferrable = false`. A _valid but not-yet-existing_ actor is rejected immediately.

### 1.6 Application and database paths

**Application (all user-context, all working):** `app/admin/growth-os/actions.ts`,
`intelligence-actions.ts`, `task-actions.ts`, `app/admin/enquiries/promote-actions.ts`, all via
`requireOwner()` → `@supabase/ssr` with the anon/publishable key plus the owner's cookies.
`app/admin/growth-os/settings/page.tsx` reads only. No application path writes these tables as
`service_role` — checked by mapping every `SUPABASE_SERVICE_ROLE_KEY` consumer to the tables it
touches; only `enquiries`, `site_analytics_events` and Storage are involved.

**Database (all broken without a JWT):** the three audit functions, `supabase db push` / SQL
editor / `psql`, and **every restore path** — both the logical replay and any `pg_restore` into a
database whose triggers are active.

**Minimal reproduction:** `evidence/c1-verification-2026-12-06/c1-correction.mjs` — 9 assertions,
exit 0, real PostgreSQL. Reproduce with:

```
PGBIN=/path/to/pg/bin node evidence/c1-verification-2026-12-06/c1-correction.mjs
```

---

## 2. Remediation designs, measured

`evidence/c1-verification-2026-12-06/c1-designs.mjs` applies each design to a real database built
from the repository's own migrations and re-runs the matrix. Results are appended to
`evidence/c1-verification-2026-12-06/RESULTS.txt`.

|                                  | **Design A — minimal**                                                                   | **Design B — actor kind (recommended)**                              |
| -------------------------------- | ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| `actor_id`                       | nullable                                                                                 | nullable                                                             |
| FK `auth.users`                  | `on delete set null deferrable initially deferred`                                       | same                                                                 |
| New column                       | none                                                                                     | `actor_kind text not null default 'user' check in ('user','system')` |
| Invariant                        | none — actor may be the sentinel                                                         | `check ((actor_kind='user') = (actor_id is not null))`               |
| `created_by`                     | nullable + default `coalesce(auth.uid(), '<system-uuid>')`                               | nullable, no sentinel                                                |
| Machine path unblocked           | **yes**                                                                                  | **yes**                                                              |
| Audit row for a machine write    | `00000000-…-0001` — looks like a user                                                    | `system:null` — explicitly not a user                                |
| Requires a fake `auth.users` row | **yes** (FK target for the sentinel)                                                     | no                                                                   |
| Security                         | no escalation; `search_path` stays `''`                                                  | no escalation; RLS intact                                            |
| Audit integrity                  | **weakest point:** an unattributed machine write is indistinguishable from a real user's | an unattributed write is a first-class, queryable fact               |

Both designs also **still refuse `service_role`**, which is correct — the earlier restrictive
migration stays intact and no new `service_role` grant is added.

**Recommendation: Design B.** Design A is acceptable but it creates a synthetic "user" so that
machine work can be recorded as human work; the ledger then answers "who did this?" with a
confident lie. Design B costs one column and makes the distinction permanent.

**Alternatives considered and rejected:** user-context-only (scripts must impersonate the owner by
setting the JWT GUC — makes the ledger actively misleading, and every script must remember it);
narrow service-role path (**reverses a deliberate security decision** and `BYPASSRLS` would make
every policy on those tables decorative — and it does not fix `auth.uid()` anyway, which reads a
GUC, not a role).

---

## 3. Backup recovery limitations — especially excluded authentication

- **`auth.users` is excluded from the backup by owner decision, and cannot be recovered from it.**
  Credentials, sessions, MFA factors and `auth.identities` are not in the artifact. Nothing in this
  work recovers authentication.
- **The `auth` surface is a two-phase dependency.** Column defaults and function bodies call
  `auth.uid()`, so `pg_restore` aborts in its **pre-data** phase on `schema "auth" does not exist`
  before copying a single row — not, as previously documented, only in the COPY phase. Nine NOT
  NULL foreign keys into `auth.users` are the _second_ half of the dependency. Both are now
  stated in `docs/backup-recovery-runbook-2026-12-01.md`; the placeholder-first step is mandatory
  for rows that name a human.
- **A failed restore can leave a half-written database.** `restore.mjs` issues more than one
  `pg_restore` call, so `--single-transaction` protects one call, not the sequence. Measured: an
  injected failure after the first call left **35 committed tables**. The tool now prints an
  `INCOMPLETE:` line; the target must be recreated before retrying.
- **The logical replay's answer to this is trigger suspension**, and it is a correctness
  requirement rather than an optimisation: replaying one prospect with the audit trigger active
  aborts on `null value in column "actor_id"` — C1 again. It captures each trigger's four-state
  `tgenabled` and restores that state exactly, and only touches user triggers, never internal FK
  triggers (or the restore would accept orphans).
- **RPO and whether a production backup exists at all are not addressed** by any restore evidence.

---

## 4. Verified restore guarantees, and what remains assumed

**Verified**, real PostgreSQL 16.2, disposable clusters, through the repository's own code:

| Area                                                                                                | Evidence                                                                                        |
| --------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `pg_dump` → `.kern` → `pg_restore` round trip                                                       | Gate A, **57/57**, independent `psql` verification                                              |
| Tables / per-table rows / indexes / constraints / FKs / policies / functions / triggers / ownership | Gate A — 35 tables, 83 indexes, 209 constraints, 37 FKs, 34 policies, 22 functions, 19 triggers |
| `tgenabled` O/D/R/A preserved                                                                       | Gate A compares `name:tgenabled` and asserts non-empty                                          |
| Identity semantics (`ALWAYS` and `BY DEFAULT`)                                                      | Gate A: explicit value rejected for `ALWAYS`, accepted for `BY DEFAULT`; 10 identity columns    |
| Sequence continuity, real inserts after restore                                                     | Gate A: new ids exceed the pre-existing max; sequence advances                                  |
| FK enforcement after restore                                                                        | Gate A: orphan rejected                                                                         |
| Missing binaries                                                                                    | **exit 42**, converted to a CI job failure                                                      |
| Incomplete restore never reported as success                                                        | Gate A check 10 + `INCOMPLETE:` reporting                                                       |
| Logical export completeness vs an independent catalog manifest                                      | DR drill, now **wired into the exit code**                                                      |
| Exclusion of `auth` from the artifact                                                               | Gate A: absent from `pg_restore --list`; no surviving constraint references it                  |

**Still assumed / not established:**

- No restore has ever been performed into production, or from a production backup.
- Restore timing comes from an isolated environment and **is not a production RTO**.
- Provisioning, credential retrieval and client repointing — the dominant real-world cost — are
  not measured.
- The `growth_maintenance` role does not exist yet.
- C1 remains un-remediated, so a restore today still depends on trigger suspension.

---

## 5. Migration and security execution sequence

If D1 is authorised, in this order — each step independently verifiable, none reversible without a
further migration:

1. **Capture the pre-change state** of the five triggers, the three constraints, and the four
   tables' grants, so the change can be audited against reality rather than against intent.
2. **One transactional migration** applying Design B: add `actor_kind` + shape check, drop
   `NOT NULL` on `actor_id`, replace the FK as `deferrable initially deferred`, drop `NOT NULL` on
   the two `created_by` columns, update both audit functions. In a single transaction so a
   partially-patched trigger set is impossible.
3. **Provision `growth_maintenance`** — `NOBYPASSRLS`, table-scoped `INSERT/UPDATE`, sequence
   `USAGE/SELECT`, `EXECUTE` on the three trigger functions. **No `service_role` grant.**
4. **Policy adjustment** letting the machine path through RLS explicitly, rather than by bypassing it.
5. **Re-run the isolation matrix** against a real database and require the same results as §1.3
   with the machine context now succeeding.
6. **Only then** attempt a restore drill without trigger suspension, to confirm the dependency is gone.

---

## 6. Merge blockers versus production blockers

**Merge blockers (repository only):**

| Blocker                                                   | State                                                                 |
| --------------------------------------------------------- | --------------------------------------------------------------------- |
| DR drill exits 0 while reporting `completeness_ok: false` | **FIXED** in this phase, with a mutation guard                        |
| Gate A must run and pass in CI                            | **PASSING** — run `49080068307`, both jobs green, 0 failed, 0 skipped |
| All 21 suites                                             | **21/21 exit 0** from this checkout, with real assertion counts       |
| Mutation guards                                           | **14/14**                                                             |
| Formatting / lint                                         | clean                                                                 |

**Production blockers (need the owner, not the repository):**

1. **C1 is un-remediated.** Machine writes to prospects/evidence/tasks still fail. The UI works.
2. **No production restore has ever been proven.** Gate A proves the mechanism, not the outcome.
3. **`auth.users` cannot be recovered** from these backups; a real recovery needs the Supabase
   Auth path plus the placeholder-first procedure.
4. **RPO is undefined** because the backup schedule is not verified, and it is unknown whether a
   production backup exists.

**Therefore: the repository is mergeable on its own evidence. The system is not production-ready,
and a green suite is not a substitute for a restore into production.** I am not labelling it
production-ready.

---

## 7. Decisions requiring your authorisation

| ID     | Decision                                   | Why it cannot be done unilaterally                        |
| ------ | ------------------------------------------ | --------------------------------------------------------- |
| **D1** | Apply the C1 migration (Design B)          | Production DDL; changes runtime behaviour                 |
| **D2** | Provision `growth_maintenance` credentials | Credential change                                         |
| **D3** | Supabase disposable-project restore drill  | Creates and destroys a project; needs credentials         |
| **D4** | Rotate the legacy service-role key         | Credential change                                         |
| **D5** | First off-site production backup           | Production read + write to a destination                  |
| **D6** | **Merge PR #37**                           | Merge is your decision; this document is a recommendation |

**My recommendation on merge:** approve merging the repository changes. They fix a real drill
defect, they are covered by tests that have been shown to fail when the fix is removed, and CI is
green end to end with nothing skipped. **Merge does not imply production readiness** — D1 through
D5 remain open and C1 remains a live HIGH defect.

---

## 8. Verification log

| Command                                                        | Result                                                   |
| -------------------------------------------------------------- | -------------------------------------------------------- |
| `node evidence/c1-verification-2026-12-06/c1-correction.mjs`   | 9 passed, 0 failed, exit 0 (PostgreSQL 16.2)             |
| `node evidence/c1-verification-2026-12-06/c1-designs.mjs`      | both designs measured, exit 0                            |
| `bash evidence/final-verification-2026-12-06/run-21-suites.sh` | **21/21 exit 0**, counts in `/tmp/suites/summary.txt`    |
| `npm run test:mutation-guards`                                 | **14/14**, including the new DR-drill completeness guard |
| `npm run test:backup:gate`                                     | **57 passed, 0 failed**                                  |
| `npm run test:backup:pg` / `:full`                             | exit 0 / exit 0                                          |
| `npm run format:check` / `npm run lint`                        | clean                                                    |
| CI run `49080068307` on `09bd937`                              | success — `quality` and `gate-a`, 0 failed, 0 skipped    |
