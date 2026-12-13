# C1 — audit-trigger defect: verified scope and execution contexts

**Date:** 2026-12-06 · **Method:** read-only live inspection + isolated reproduction (PGlite).
**Nothing was applied to production.** No DDL, DML, grant, repair or backup was performed.

Provenance: **VERIFIED LIVE** (project `enhvqlqsuulfjyvmqxxv`, read-only) ·
**VERIFIED IN ISOLATED TEST** (reproduction in `c1-repro.mjs`) · **REPOSITORY-VERIFIED**.

---

## 1. Correction to the previous report first

The §6 package said:

> "audit triggers make prospects, evidence and tasks impossible to create … **any insert into
> prospects, evidence or tasks fails** with `null value in column "actor_id"`."

**That was too broad, in both directions.** It is true for one execution context and false for
another, and it is not the only reason those writes fail. This document replaces that claim.

---

## 2. Exact objects, verified live

All five triggers exist, all **enabled** (`tgenabled = 'O'`), all `FOR EACH ROW`, none internal:

| Trigger                 | Table              | Timing / events        | Function                    |
| ----------------------- | ------------------ | ---------------------- | --------------------------- |
| `growth_prospect_audit` | `growth_prospects` | AFTER INSERT OR UPDATE | `growth_log_prospect()`     |
| `growth_prospect_touch` | `growth_prospects` | BEFORE UPDATE          | `growth_touch_prospect()`   |
| `growth_evidence_audit` | `growth_evidence`  | AFTER INSERT           | `growth_log_intelligence()` |
| `growth_tasks_audit`    | `growth_tasks`     | AFTER INSERT OR UPDATE | `growth_log_intelligence()` |
| `growth_tasks_touch`    | `growth_tasks`     | BEFORE UPDATE          | `growth_touch_prospect()`   |

Both audit functions are **SECURITY DEFINER**, owned by **`postgres`**, with
`SET search_path TO ''` — so they execute as the definer and cannot be skipped by the caller's
privileges. `growth_touch_prospect()` is _not_ definer and only sets `updated_at`.

The audit functions insert `auth.uid()` into `growth_activity.actor_id`, where:

- `actor_id` is **NOT NULL** (`attnotnull = true`);
- `actor_id` has a **foreign key to `auth.users(id)`** (`growth_activity_actor_id_fkey`),
  `condeferrable = **false**`;
- `auth.uid()` is `coalesce(nullif(current_setting('request.jwt.claim.sub'),''), …::jsonb->>'sub')::uuid`
  — a **session GUC**, independent of the current role.

Because `auth.uid()` reads a session GUC and not the role, **`service_role` does not imply a
NULL actor**, and `postgres` does not imply one either. The actor depends on whether the session
carries JWT claims — which is why the previous report's "service-role ⇒ NULL uid" framing was the
wrong axis.

---

## 3. Grants: the previous report's premise was wrong

| Table              | `postgres` | `authenticated`        | **`service_role`** | `anon` |
| ------------------ | ---------- | ---------------------- | ------------------ | ------ |
| `growth_prospects` | ALL        | SELECT, INSERT, UPDATE | **none**           | none   |
| `growth_evidence`  | ALL        | SELECT, INSERT         | **none**           | none   |
| `growth_tasks`     | ALL        | SELECT, INSERT, UPDATE | **none**           | none   |
| `growth_activity`  | ALL        | SELECT                 | **none**           | none   |

**`service_role` holds no privilege at all on these four tables.** A service-role connection does
not fail in the audit trigger; it fails in the ACL, one step earlier, with
`permission denied for table …`. The audit trigger is therefore **unreachable via service_role**
on these tables.

This also explains a real, previously unnoticed consequence: `growth_activity` grants only
`SELECT` to `authenticated`, so the application cannot write audit rows directly at all — every
row in that table can only come from a definer-context trigger.

---

## 4. Execution-context matrix — VERIFIED IN ISOLATED TEST

Schema built from the repository's own 23 migrations; JWT GUC and role varied independently;
`auth.users` populated with a real owner row. Full reproduction: `c1-repro.mjs`.

| Context                      | prospects INSERT             | evidence INSERT                | tasks INSERT                   | prospects UPDATE             | activity INSERT (direct)     |
| ---------------------------- | ---------------------------- | ------------------------------ | ------------------------------ | ---------------------------- | ---------------------------- |
| `postgres`, **no JWT**       | **FAIL** `actor_id` NOT NULL | **FAIL** `created_by` NOT NULL | **FAIL** `created_by` NOT NULL | **FAIL** `actor_id` NOT NULL | **FAIL** `actor_id` NOT NULL |
| `postgres`, **JWT sub set**  | **ok**                       | ok (with actor)                | **ok**                         | **ok**                       | **ok**                       |
| `service_role`, no JWT       | FAIL `permission denied`     | FAIL `permission denied`       | FAIL `permission denied`       | FAIL `permission denied`     | FAIL `permission denied`     |
| `service_role`, JWT sub set  | FAIL `permission denied`     | FAIL `permission denied`       | FAIL `permission denied`       | FAIL `permission denied`     | FAIL `permission denied`     |
| `authenticated`, JWT sub set | ok _if_ `growth_is_owner()`  | ok _if_ owner                  | ok _if_ owner                  | ok _if_ owner                | FAIL (no INSERT grant)       |
| `authenticated`, no JWT      | **FAIL** RLS                 | FAIL `created_by` NOT NULL     | FAIL `created_by` NOT NULL     | FAIL RLS                     | FAIL RLS                     |

### The answer to "is a valid actor available?"

| Context                                            | Actor available?              | Defect fires?            |
| -------------------------------------------------- | ----------------------------- | ------------------------ |
| Auth'd **owner** through the UI (`requireOwner()`) | **yes**                       | **no** — this path works |
| `postgres` running DDL/scripts with **no JWT**     | **no**                        | **yes** — hard failure   |
| `service_role`                                     | n/a — **no table privileges** | fails earlier, on ACL    |
| `authenticated` without JWT                        | no                            | yes                      |
| Restore / `pg_restore` / `supabase db push`        | **no**                        | **yes**                  |

### Inserts vs updates

- **Prospect INSERT**: fails without JWT (trigger).
- **Prospect UPDATE**: fails without JWT (trigger fires on UPDATE too).
- **Evidence INSERT**: fails without JWT — but at `created_by` (column default), **before** the
  trigger.
- **Task INSERT**: same as evidence — `created_by` default fails first.
- **Task UPDATE**: trigger fires; `created_by` is not re-evaluated.

**So the failure has two independent layers**: a NOT NULL column default (`created_by`) on two
tables, and the audit trigger on all three.

---

## 5. The second, worse finding: the audit trigger's FK cannot be satisfied in-statement

Even with a **valid, non-NULL actor** supplied, a ledger insert fails when the referenced
`auth.users` row does not yet exist:

```
insert or update on table "growth_activity" violates foreign key constraint
  "growth_activity_actor_id_fkey"
```

The FK is checked **immediately** (`condeferrable = false`) and cannot see a row inserted later
in the same transaction. Consequences:

1. **A logical restore cannot re-create audit history whose actor no longer exists.** Deleting a
   user from `auth.users` is not possible while their activity rows exist (the FK blocks it), so
   in practice this is a _restore-ordering_ problem rather than a data-loss problem — but it is
   fatal to the restore path, which is where it was found.
2. **`growth_activity` rows restore last, and only after `auth`.** Confirmed in `c2-authfk.mjs`:
   with the `auth.users` row present the replay succeeds; without it, it fails **after already
   having inserted the prospect row** (see the atomicity finding).

---

## 6. Application write paths, enumerated

All admin surfaces use `requireOwner()` from `lib/admin-auth.ts`, which returns a
**`@supabase/ssr` server client built on the anon key plus the user's cookies** — a
**user-context** connection, not service-role. It resolves the owner by
`user.email === OWNER_EMAIL` and `email_confirmed_at` set.

| Path                                          | Client                          | Writes                  |
| --------------------------------------------- | ------------------------------- | ----------------------- |
| `app/admin/growth-os/actions.ts`              | `requireOwner()` (user context) | prospects INSERT/UPDATE |
| `app/admin/growth-os/intelligence-actions.ts` | `requireOwner()`                | evidence INSERT         |
| `app/admin/growth-os/task-actions.ts`         | `requireOwner()`                | tasks INSERT/UPDATE     |
| `app/admin/enquiries/promote-actions.ts`      | `requireOwner()`                | prospects INSERT        |
| `lib/growth-notifications.ts`                 | reads tasks                     | —                       |

**Therefore the UI is not broken.** The user is authenticated as the owner, so `auth.uid()` is
populated and `created_by` defaults correctly. `growth_prospects`, `growth_tasks` and
`growth_activity` are all **empty in production**, which is consistent with the feature never
having been exercised rather than with it being impossible.

**What is genuinely broken** is every **non-JWT** path: SQL scripts, `supabase db push`
migrations that touch these tables, the SQL editor, `psql`, and **all restore tooling**.

---

## 7. Recommended remediation (two viable designs)

### Design A — make the actor explicit and the FK deferrable (recommended)

1. `alter table public.growth_activity alter column actor_id drop not null;` **and** replace the
   hard FK with one that tolerates a missing identity:
   `alter table … drop constraint growth_activity_actor_id_fkey, add constraint … foreign key
(actor_id) references auth.users(id) on delete set null deferrable initially deferred;`
2. Same for `growth_evidence.created_by` / `growth_tasks.created_by` **defaults**: keep NOT NULL
   but default to `coalesce(auth.uid(), '<system-uuid>')`, or make them nullable and record the
   origin in `detail`.
3. Audit functions: `insert … values (new.id, coalesce(auth.uid(),'00000000-…-syst'), …)`.

- **Security:** no privilege escalation. `search_path` stays pinned to `''`. The actor is still
  forced to a real identity where one exists; an explicit sentinel is used only when none is
  present, which is _more_ honest than crashing.
- **Audit integrity:** preserves attribution where available and makes the absence explicit
  rather than implicit. Trade-off: an audit row can now exist with no attributable human, so
  downstream reports must handle that.

### Design B — separate machine activity from human activity (**cleanest semantics**)

1. Add `growth_activity.actor_kind text not null default 'system'` with
   `check (actor_kind in ('user','system'))`.
2. Make `actor_id` nullable **and** constrain: `check ((actor_kind='user') = (actor_id is not
null))`, with the FK `on delete set null deferrable initially deferred`.
3. Audit functions set `actor_kind = case when auth.uid() is null then 'system' else 'user' end`.

- **Security:** strongest of the two — makes "machine did this" a first-class, queryable fact
  rather than a NULL to be explained in prose.
- **Audit integrity:** best. It becomes impossible to confuse an unattributed system write with a
  lost attribution.
- **Cost:** a new column and a policy/report change; slightly larger blast radius.

### Design C (rejected) — have the application pass the actor

Rejected: the whole point of the trigger is that it cannot be forgotten by callers, and
`growth_activity` has no INSERT grant to `authenticated`, so the application _cannot_ write it
even if it wanted to.

---

## 8. Scope statement, precise

| Claim                                                                           | Verdict                                                |
| ------------------------------------------------------------------------------- | ------------------------------------------------------ |
| Prospects/evidence/tasks **cannot be created by any path**                      | **FALSE** — the authenticated owner UI path works      |
| They cannot be created by any **non-JWT** path (scripts, migrations, restore)   | **TRUE**                                               |
| `service_role` is blocked by the audit trigger                                  | **FALSE** — blocked earlier by missing table grants    |
| The audit trigger's FK is unsatisfiable without a pre-existing `auth.users` row | **TRUE**, and it is non-deferrable                     |
| `service_role` cannot manage these tables at all                                | **TRUE** — no grants; this is a separate, real finding |
| All four tables are empty in production                                         | **TRUE**                                               |
