# C1 — architectural decision: how non-JWT writes get an attributable actor

**Design status:** Design B has been technically reviewed and is recommended by this record; a
separate owner design approval is not established here. **Authorization status:** the latest owner
instruction says D1–D8 remain unauthorized; any earlier repository statements to the contrary are
superseded. **Execution status:** D1 has been applied only to a disposable local Supabase-shaped
PostgreSQL 17 cluster for testing; it has not been applied to production. No production DDL, DML,
grant, revocation, migration, backup, data transfer, credential change, or deployment has been
performed. Every claim is labelled with how it was established.

Ground truth for the defect itself is `13-c1-verification.md` (live read-only inspection +
isolated reproduction). This document takes that defect as given and decides **how** to fix it.

---

## 1. The problem, stated precisely

Three table families refuse writes that arrive **without JWT claims in the session**:

| Layer            | Object                                                                                          | Why it fails without a JWT                                                                                                                             |
| ---------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Column default   | `growth_evidence.created_by`, `growth_tasks.created_by` (`uuid not null default auth.uid()`)    | `auth.uid()` returns NULL → NOT NULL violation, **before any trigger runs**                                                                            |
| Audit trigger    | `growth_prospect_audit`, `growth_evidence_audit`, `growth_tasks_audit` (all `SECURITY DEFINER`) | function inserts `auth.uid()` into `growth_activity.actor_id`, which is NOT NULL                                                                       |
| Assignment audit | `growth_task_assignment_audit` → `growth_audit_task_assignment()`                               | owner-only function requires JWT and inserts a user actor; D1 must preserve that human path while recording trusted maintenance assignment as `system` |
| Second-order FK  | `growth_activity.actor_id → auth.users(id)` (`condeferrable = false`)                           | even a _valid_ actor fails if the `auth.users` row does not yet exist at check time                                                                    |

The UI is **not** affected: `requireOwner()` uses the anon key plus the owner's cookies, so
`auth.uid()` is populated. What fails is every **machine** context — SQL scripts, `psql`,
`supabase db push`, and all restore tooling.

Two further facts constrain the answer, and neither is negotiable:

- **`service_role` holds no privileges on these tables.** `20261123040000_growthos_restrict_service_role.sql`
  deliberately revoked all of them, with a stated rationale: _"GrowthOS uses confirmed owner
  sessions, not the server service-role key."_ This was a security decision, not an oversight.
- **`auth.users` is excluded from the backup** by owner decision, yet nine NOT NULL foreign keys
  reference it. A restore therefore has no actor rows to point at.

---

## 2. The three options

### Option 1 — Preserve user-context execution only

Require every write to these tables to carry a real authenticated actor; machine contexts get an
actor by _simulating_ a session (setting `request.jwt.claim.sub` before the write).

| Criterion                        | Assessment                                                                                                                                                                                                                                                     |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Privilege requirements**       | None new. Writes continue as the owner identity, which already holds `select, insert, update` via `authenticated`.                                                                                                                                             |
| **RLS behaviour**                | Unchanged and fully exercised. `growth_is_owner()` still governs every row.                                                                                                                                                                                    |
| **`auth.uid()` behaviour**       | Populated, because the operator sets the GUC by hand. Works — but only because a human typed a UUID.                                                                                                                                                           |
| **Audit integrity**              | **The fatal weakness.** Every audit row attributes the write to the impersonated user. A script, migration or restore run by an operator is recorded as though the owner performed it by hand. The ledger cannot distinguish human action from machine action. |
| **`auth.users` FK requirements** | Unsolved. The GUC must name a user that already exists, so restore still needs the placeholder first.                                                                                                                                                          |
| **Application compatibility**    | Perfect — this is exactly how the UI works today.                                                                                                                                                                                                              |
| **Operational complexity**       | Low to build, **high to operate**: every script, migration and restore must remember to set the GUC before touching these tables, and a forgotten `set` produces the original NOT NULL failure.                                                                |
| **Security implications**        | No escalation, but it normalises impersonation as a routine operational practice. A forged `sub` is indistinguishable from the real user it names.                                                                                                             |

**Verdict: rejected as the primary mechanism.** It makes the audit ledger _actively misleading_ —
the one property an audit ledger exists to provide. Acceptable only as the fallback for genuinely
human, interactive work, which the UI already covers.

### Option 2 — Narrowly scoped administrative execution path

Grant `service_role` (or a purpose-named role) exactly the privileges needed on the three families,
and attribute admin writes to a fixed machine identity.

| Criterion                        | Assessment                                                                                                                                                                                                               |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Privilege requirements**       | **In direct conflict with an existing deliberate decision.** It requires re-granting what `20261123040000` revoked, and `service_role` bypasses RLS entirely (`BYPASSRLS`), so the narrow grant is not narrow in effect. |
| **RLS behaviour**                | **Bypassed.** Every policy on these tables becomes decorative for this role. That is a genuine weakening of the security posture, which the standing constraint forbids.                                                 |
| **`auth.uid()` behaviour**       | Still NULL — `auth.uid()` reads a session GUC, not the role. So this path needs the actor fixed _anyway_; the grant solves nothing on its own.                                                                           |
| **Audit integrity**              | Poor unless a fixed identity is written explicitly. Attribution becomes "the service account did it", losing the human even when one is present.                                                                         |
| **`auth.users` FK requirements** | Can be satisfied by a permanent machine user row, which changes the excluded-`auth.users` contract.                                                                                                                      |
| **Application compatibility**    | No benefit — the app already works via user context. It adds a second write path to reason about.                                                                                                                        |
| **Operational complexity**       | Moderate: a new role, new grants, new key handling.                                                                                                                                                                      |
| **Security implications**        | Worst of the three. It restores the blast radius the previous migration deliberately removed, and a leaked key becomes write access to the audit ledger.                                                                 |

**Verdict: rejected.** It undoes a security decision that was made on purpose, and it does not
solve the `auth.uid()` problem it appears to solve.

### Option 3 — Dedicated database maintenance role with restricted privileges + explicit actor attribution

A purpose-built role (e.g. `growth_maintenance`) that is **not** `service_role`, holds
`NOBYPASSRLS`, and gets `INSERT`/`UPDATE` on exactly the three table families. Writes carry an
**explicit actor**, and the schema records _what kind_ of actor it was.

Schema change (migration, not applied):

```sql
-- 1) Make "who did this" a two-part fact instead of a nullable guess.
alter table public.growth_activity
  add column actor_kind text not null default 'user'
  check (actor_kind in ('user','system'));

alter table public.growth_activity
  alter column actor_id drop not null;

-- Attribution is required for a human, forbidden to dangle for a machine.
alter table public.growth_activity
  add constraint growth_activity_actor_shape
  check ((actor_kind = 'user') = (actor_id is not null));

-- 2) Defer the FK so restore can create real-user placeholders in the same
-- transaction. NO ACTION preserves human attribution on user deletion; SET NULL
-- would violate the actor-shape constraint.
alter table public.growth_activity
  drop constraint growth_activity_actor_id_fkey,
  add constraint growth_activity_actor_id_fkey
    foreign key (actor_id) references auth.users(id)
    on delete no action deferrable initially deferred;

-- 3) Column defaults stop hard-failing the machine path.
alter table public.growth_evidence alter column created_by drop not null;
alter table public.growth_tasks    alter column created_by drop not null;
```

The C1 prospect/evidence/task audit functions and the separate task-assignment trigger derive both
components from the trusted execution context. A direct `growth_maintenance` login is always a
system actor, even if a caller sets an `auth.uid()` claim; the human-owner assignment path remains
user-attributed and owner-checked. Other sessions use `auth.uid()` when present:

```sql
-- Inside each SECURITY DEFINER trigger function:
if session_user = 'growth_maintenance'
   or current_setting('role', true) = 'growth_maintenance' then
  actor_id := null;
  actor_kind := 'system';
else
  actor_id := auth.uid();
  actor_kind := case when actor_id is null then 'system' else 'user' end;
end if;
```

`growth_maintenance` is created as `NOLOGIN`, `NOINHERIT`, `NOSUPERUSER`, `NOCREATEDB`,
`NOCREATEROLE`, `NOBYPASSRLS`; D2 later provisions a login only through secure secret handling.
Its grants are limited to `USAGE` on `public`, `EXECUTE` on the SECURITY DEFINER actor helper,
`INSERT` plus column-scoped `UPDATE` on prospects (excluding `id`), and `INSERT` plus column-scoped
`UPDATE` on evidence/tasks (excluding `id` and `created_by`). Only the `id` columns are readable for
row targeting. New machine evidence
and task rows must have `created_by IS NULL`; existing creator values cannot be rewritten by this
role. The maintenance role receives no direct access to `growth_activity`, its sequence, trigger
functions, or the protected `auth` schema. Explicit RLS policies admit only the role-specific
ID-read and write paths. Trigger functions write ledger rows under their definer; the migration
keeps `service_role` grantless on all four tables.

This is a restricted runtime writer, not a full-history restore principal. Since it cannot access the
audit ledger or set historical creator fields, a history-preserving restore must use the separately
reviewed owner-controlled restore path, with the existing auth-placeholder procedure. The deferred
actor FK supports that restore path; it does not grant the maintenance role broader rights.

| Criterion                        | Assessment                                                                                                                                                                                                                                                                                                                             |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Privilege requirements**       | One new non-bypassing role with table-scoped grants. Does not touch `service_role`, so `20261123040000` stands intact.                                                                                                                                                                                                                 |
| **RLS behaviour**                | **Preserved.** The role is subject to RLS. Role-specific policies admit only `growth_maintenance`; it reads only `id` columns, inserts prospects/evidence/tasks, updates prospects and non-identity evidence/task columns, and cannot access the audit ledger. No general `auth.uid() IS NULL` bypass is added.                        |
| **`auth.uid()` behaviour**       | Explicitly modelled: a direct `growth_maintenance` login is `actor_kind = 'system'` even if it sets a JWT claim; other sessions use `auth.uid()` when present. The ambiguity that caused C1 becomes a documented value.                                                                                                                |
| **Audit integrity**              | **Strongest available.** A system write can never be mistaken for a lost user attribution, and a user write can never silently lose its actor (the check constraint forbids it). The ledger keeps one meaning per row.                                                                                                                 |
| **`auth.users` FK requirements** | Addressed: deferrable FK plus nullable actor for system rows means restore no longer needs a fabricated human. The placeholder-first step remains for rows that genuinely name a human.                                                                                                                                                |
| **Application compatibility**    | No change. The UI keeps writing as the owner and produces `actor_kind = 'user'` exactly as today. Existing rows default to `'user'`, which is true of all of them (all four tables are empty in production).                                                                                                                           |
| **Operational complexity**       | One runtime role to provision, one secret to store, one migration. Routine machine writes use the maintenance role and get correct attribution by construction, with no GUC to remember. Full-history restore remains a separate owner-controlled path because the runtime role cannot write the ledger or historical creator columns. |
| **Security implications**        | Contained: table-scoped, non-bypassing, `search_path` stays pinned to `''` in the definer functions, and the role cannot read `growth_prospects` beyond what it needs. A leaked key is bounded to these tables instead of the database.                                                                                                |

**Verdict: recommended.**

---

## 3. Recommendation

**Adopt Option 3.** It is the only option that satisfies all three requirements simultaneously:
the machine path can write, RLS remains in force, and every audit row carries an unambiguous,
machine-readable statement of who acted. Options 1 and 2 each sacrifice one of those.

The decisive argument against Option 2 is not theoretical: this repository **already** decided that
`service_role` should not reach these tables, and recorded why. Re-granting it to fix a bug would
trade a security property for convenience in exactly the way the original migration was written to
prevent. Option 3 gets the same capability without reversing that decision.

The decisive argument against Option 1 is that it "works" by attributing machine work to a human —
a ledger that answers the wrong question confidently.

---

## 4. Authorization and execution boundary

- **Design review, D1–D8 authorization, and execution are distinct.** This document recommends
  Design B; it does not grant permission to apply it. The latest owner instruction says D1–D8 are
  not authorized, superseding earlier repository statements that said otherwise. The canonical
  register is `25-canonical-authorization-register.md`.
- **Local verification is complete; production execution is not authorized or performed.** The
  draft D1 migration applied and passed 40 assertions in a disposable local Supabase-shaped
  PostgreSQL 17.12 cluster. Details are in
  `evidence/c1-verification-2026-12-06/c1-applied-migration-results.md`. This is not a hosted
  Supabase drill and did not change production. D3's real Supabase backup/restore drill and D5's
  verified off-site production backup are also unperformed and unauthorized.
- **The backup format is unchanged.** The backup still excludes `auth.users`; the runbook's
  placeholder-first step stays. The deferred FK permits placeholders and related rows in one
  transaction; it does not remove the requirement.
- **It does not grant `service_role` anything.** No existing grant is widened and no constraint is
  weakened or dropped.
- **It does not fix Gate A.** The archive path is separately verified; see `20-final-approval-package.md`.

## 5. Migration required — summary

The draft migration adds the `actor_kind`/actor-shape invariant, permits nullable machine actors,
sets a deferred `NO ACTION` FK, and makes evidence/task `created_by` nullable. It updates the
prospect, evidence/task, and task-assignment audit trigger paths to record user/system attribution;
creates the restricted maintenance role and ID-only RLS path; keeps `created_by` immutable to that
runtime role; and revokes all direct `service_role` access to the four C1 tables. The production
migration remains unapplied.

Ordering matters: the function updates must precede any use of the new column, and the migration
must run in a single transaction so a partially-patched trigger set is impossible.
