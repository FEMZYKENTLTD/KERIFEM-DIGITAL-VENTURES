# `supabase_admin` default privileges — superseded historical review; current issue unresolved

> **Current-status correction (read-only recheck):** the prior conclusion that the security
> consequence is “nil,” that no escalation is indicated, or that the issue is resolved by an
> extension-schema lint is withdrawn. The current inventory contains 24 `pg_default_acl` rows
> across eight creator/schema pairs; the `supabase_admin/public` defaults still include `anon`
> and `authenticated` grants for future tables, sequences, and functions. No current public
> relation/function is owned by `supabase_admin`; that does not resolve the latent future-object
> risk. The connected `postgres` role cannot `SET ROLE supabase_admin`; no privilege escalation
> or ACL change was attempted.
>
> A separate current-object check found direct `anon` SELECT/UPDATE/USAGE ACLs on two existing
> public sequences (`growth_backup_runs_id_seq` and `growth_document_events_id_seq`) and no
> effective `anon` table/view privileges on the 35 public table/view objects checked. These
> sequence grants are not part of `pg_default_acl` and are not conflated with the future-default
> issue. The current full inventory/evidence is in
> `docs/production-migration-execution-2026-12-06.md` and
> `docs/production-migration-execution-2026-12-06/evidence/current-readonly-capture.json`.
>
> The old statements below are retained as a historical review only; several depend on an older
> snapshot and unverified assumptions. Do not use them to close, downgrade, or modify the current
> issue. No Supabase Support response or ticket has been received. The copy-ready escalation is
> `docs/supabase-support-escalation-2026-12-06.md`; submit only through the authenticated
> Dashboard or from the registered owner address `femzykentltd@gmail.com`. The connected Gmail
> draft remains preserved and must not be sent from `kerifemdigitalventures@gmail.com`.

**Historical artifact date:** 2026-12-12 (later than the 2026-12-06 report/session date; chronology unverified). **Current incident status:** unresolved latent future-object risk. No platform/default ACL change was made.

Evidence classes: **VERIFIED LIVE** (read-only, project `enhvqlqsuulfjyvmqxxv`),
**VERIFIED IN ISOLATED TEST**, **REPOSITORY-VERIFIED**, **UNVERIFIED**, **BLOCKED**.
Supabase behavioural claims are cited to the official knowledge base, which is
**OFFICIAL DOCUMENTATION** — authoritative for platform behaviour, but not evidence about
_this_ database. The database claims below are separately verified live.

---

## 1. Current answer (supersedes the historical conclusion below)

**Status: UNRESOLVED — latent future-object risk.** The current live `pg_default_acl` inventory
shows that future public objects created as `supabase_admin` would receive the listed defaults,
including anon/authenticated table, sequence, and function grants. No public relation/function
is currently owned by that role. This is evidence about present ownership, not proof that the
future creation path is impossible or that the risk is nil.

The connected `postgres` role is not a superuser or member of `supabase_admin`, cannot
`SET ROLE` to it, and `supabase_admin` has no members. No role escalation or default-ACL change
was attempted. The prior public-documentation summary in §2 may guide the question, but it is
not a Supabase Support response and does not replace project-specific confirmation about
creator paths, scope, or supported platform controls.

A support inquiry is prepared, not submitted. Ask Support whether a supported project-level or
platform-managed control exists; if not, request documented compensating controls and limits.
Do not treat “no current object owned by the role,” an extension-schema text guard, or healthy
services as closure evidence.

---

## 2. What the official documentation settles

Source: Supabase KB, _"Can't change the default privileges of supabase_admin in the public
schema"_, updated 2026-11-04. **OFFICIAL DOCUMENTATION.**

| Question                                                                   | Official answer                                                                                                                                                       | Consequence here                                                                                                                                                      |
| -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Can a project owner change them?                                           | **No.** `postgres` is not a member of `supabase_admin` and _"can't become one, because Supabase reserves memberships in its internal roles."_                         | Ruled out permanently, not merely unimplemented.                                                                                                                      |
| Does `grant supabase_admin to postgres` work?                              | **No** — `"supabase_admin" role memberships are reserved, only superusers can grant them`                                                                             | No privilege-escalation route.                                                                                                                                        |
| Does `set role supabase_admin` work?                                       | **No** — `permission denied to set role`                                                                                                                              | Confirms the live probe.                                                                                                                                              |
| Has Supabase Support confirmed a project-specific control or intervention? | **No.** This document's public-KB summary is not a Support response and cannot establish how Support will handle this project.                                        | Ask Support for a documented supported control/intervention or written confirmation that none exists; do not treat the issue as resolved or the request as submitted. |
| Which objects are affected?                                                | Only objects **`supabase_admin` creates** — in practice extension objects created in `public` without a `schema` clause.                                              | See §3: zero such objects.                                                                                                                                            |
| Does the "Automatically expose new tables" toggle help?                    | **No** — _"changes only the default privileges of `postgres` in `public`. It doesn't change the `supabase_admin` rows."_                                              | The obvious dashboard remedy does not touch it.                                                                                                                       |
| What do the grants actually enable?                                        | `truncate`/`references`/`trigger`/`maintain` need a SQL session running as the role, and _"`anon` and `authenticated` roles can't connect to the database directly."_ | Relevant to §4: the TRUNCATE exposure is reachable only if the role can be assumed.                                                                                   |
| What is the real fix?                                                      | _"To keep `supabase_admin` from creating objects in `public`, create extensions in the `extensions` schema... always name the schema."_                               | This is the control. It is a policy, not a privilege change.                                                                                                          |

---

## 3. Historical pre-migration snapshot — superseded by the current read-only capture

> **Do not use this section as current state.** Its default-ACL table records a pre-000010
> snapshot and says 000010 was unapplied. The current ledger contains 000010; the current
> all-schema query returns 24 rows, not the 21 rows in this historical snapshot. The current
> 24-row inventory and all current direct ACL findings are in
> `docs/production-migration-execution-2026-12-06.md` and
> `docs/production-migration-execution-2026-12-06/evidence/current-readonly-capture.json`.
> The prior “no anon relation ACL rows” statement is also too broad: two existing public
> sequences have direct anon SELECT/UPDATE/USAGE ACLs. The `supabase_admin` future-default
> issue remains unresolved; no support answer or production ACL change exists.

**Historical evidence only:** the earlier query and source interpretations below were read-only
at that report's time; they are not a current risk disposition.

```sql
-- objects in public owned by supabase_admin, grouped by extension
with objects as (
  select 'pg_class'::regclass as classid, c.oid as objid,
    case c.relkind when 'S' then 'sequence' when 'v' then 'view'
                   when 'm' then 'materialized view' else 'table' end as kind
    from pg_class c
   where c.relnamespace = 'public'::regnamespace
     and c.relowner = 'supabase_admin'::regrole
     and c.relkind in ('r','p','v','m','f','S')
  union all
  select 'pg_proc'::regclass, p.oid, 'function'
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace
     and p.proowner = 'supabase_admin'::regrole
)
select coalesce(e.extname,'(none)') as extension, o.kind, count(*) as objects
  from objects o
  left join pg_depend d on d.classid=o.classid and d.objid=o.objid and d.deptype='e'
  left join pg_extension e on e.oid = d.refobjid
 group by 1,2 order by 1,2;
-- RESULT: zero rows
```

The no-row ownership result means that, in the captured present state, `supabase_admin` owns
no public tables, views, sequences, or functions. **It does not show that no Support escalation
is indicated.** The current default ACLs remain in place for future objects and the platform's
creation paths are not established by this ownership query. The prior conclusion that no
escalation was indicated is withdrawn; see the current support request and remediation plan.

**Historical live observation (snapshot date/chronology unverified):** extensions:

| Extension            | Schema       | Relocatable |
| -------------------- | ------------ | ----------- |
| `pg_stat_statements` | `extensions` | true        |
| `pgcrypto`           | `extensions` | true        |
| `plpgsql`            | `pg_catalog` | false       |
| `supabase_vault`     | `vault`      | false       |
| `uuid-ossp`          | `extensions` | true        |

This historical extension listing showed no installed extension in `public` at that capture.
That present-state observation does not establish which future platform operations can create
objects there as `supabase_admin`, so it does not close the current default-ACL issue.

**Historical live snapshot (superseded by the current 24-row inventory):** the prior
KB-shaped listing returned 21 rows. At that capture, both `postgres` and `supabase_admin`
granted `anon`/`authenticated`/`service_role` the sets below:

| Creator          | Object type | Grantees                                    | Privileges                                                                      |
| ---------------- | ----------- | ------------------------------------------- | ------------------------------------------------------------------------------- |
| `supabase_admin` | tables      | anon, authenticated, postgres, service_role | SELECT, INSERT, UPDATE, DELETE, **TRUNCATE**, REFERENCES, TRIGGER, **MAINTAIN** |
| `supabase_admin` | sequences   | anon, authenticated, postgres, service_role | USAGE, SELECT, UPDATE                                                           |
| `supabase_admin` | functions   | anon, authenticated, postgres, service_role | EXECUTE                                                                         |
| `postgres`       | tables      | anon, authenticated, service_role           | SELECT, INSERT, UPDATE, DELETE, **TRUNCATE**, REFERENCES, TRIGGER, **MAINTAIN** |
| `postgres`       | sequences   | anon, authenticated, service_role           | USAGE, SELECT, UPDATE                                                           |
| `postgres`       | functions   | anon, authenticated, service_role           | EXECUTE                                                                         |

Two corrections to what the repository previously recorded:

1. **`MAINTAIN` appears in the production ACLs.** The earlier reports listed
   `anon=arwdDxtm` — seven privileges — and omitted `MAINTAIN`. Project PostgreSQL is
   **17.12**, and `MAINTAIN` is a PG17 privilege. The live ACL is
   `anon=arwdDxtm*` where `m` is `MAINTAIN`. Marginal security impact, but the recorded
   fingerprint was wrong and is corrected here.
2. **This is a superseded pre-migration statement.** It said migration `10` was unapplied
   and that both creators still granted `anon` future table privileges. The current ledger
   contains the migration `20261201000010` row, and the current 24-row inventory shows that
   `postgres/public` defaults do not include `anon`; the separate `supabase_admin/public`
   defaults remain. Neither the old sentence nor the current ledger row alone is the complete
   execution audit; see the current report's provenance and chronology qualifications.

---

## 4. Withdrawn historical reachability/severity argument

An older version of this review argued that particular privileges were not reachable through
PostgREST and treated the residual risk as low or effectively harmless. That project-specific
reachability conclusion is **withdrawn**: the current investigation has not established every
platform object-creation path, API path, RLS interaction, or future-object exposure. Do not use
the old argument to assign a lower severity, call the defaults harmless, or close this issue.

Current read-only evidence is narrower and explicit:

- `supabase_admin/public` still has future-object defaults granting `anon` and
  `authenticated` table, sequence, and function privileges.
- `postgres` cannot `SET ROLE supabase_admin`; the role is a platform-managed superuser with
  zero members. No current public relation, sequence, or function is owned by `supabase_admin`.
- No effective `anon` table/view privileges were found on the 35 checked public table/view
  objects; a separate check found no column-level `anon` SELECT/INSERT/UPDATE/REFERENCES on
  those objects and no `anon` function EXECUTE on 22 checked public functions.
- Two existing public sequences do have direct `anon` SELECT/UPDATE/USAGE grants. These are
  separate from the future defaults and remain unchanged.

These observations do not establish whether any future platform actor can create an exposed
object, whether the defaults are exploitable in a particular API context, or whether no misuse
has ever occurred. **Current status remains unresolved latent future-object risk.** Severity,
creator paths, and supported mitigations require Supabase confirmation.

---

## 5. Current support and conditional handling

No Supabase Support response or ticket/reference has been received. The public knowledge-base
summary in §2 may describe documented role-membership limits; it is not a project-specific
Support answer and does not establish that intervention is unavailable. The current copy-ready
escalation is `docs/supabase-support-escalation-2026-12-06.md`; submit it through the
authenticated Dashboard as `femzykentltd@gmail.com`, or use the official email fallback only
from that registered account. Preserve the existing draft; do not send it from
`kerifemdigitalventures@gmail.com`.

Use `docs/supabase-post-support-remediation-plan-2026-12-06.md` for the conditional evidence,
supported-option, precondition/rollback, independent-verification, and separate-approval gates.
Do not attempt role escalation or a guessed `ALTER DEFAULT PRIVILEGES` command. No production
ACL/default change is authorized by this historical review.

---

## 6. Scope and limitation of the repository extension-schema guard

The repository contains `npm run verify:extension-schema` (`scripts/db/extension-schema-guard.test.mjs`),
a text check for unqualified or `public`-schema extension declarations in reviewed repository
SQL. It can reduce one repository-controlled path; it cannot establish which platform-owned
jobs or other creator paths can use `supabase_admin`, and it does not alter platform-managed
default ACLs. Dynamic SQL and non-repository platform work are outside its scope. Do not treat
the guard or an extension listing without `public` entries as closure evidence.

No test or production action is performed by this document. The earlier historical snapshot,
its exact 21-row inventory, and prior risk conclusions are retained above only for context and
must not override the current 24-row inventory in
`docs/production-migration-execution-2026-12-06.md` or its row-level JSON evidence.

---

## 7. Current incident status

- **INC-DB-ACL — `supabase_admin` defaults:** unresolved latent future-object risk; Support
  intervention and project-specific creator paths unverified.
- **Current existing-sequence ACLs:** `anon` retains SELECT/UPDATE/USAGE on
  `growth_backup_runs_id_seq` and `growth_document_events_id_seq`; no grant was changed.
- **Support submission:** prepared only; no ticket/reference received. Submit via the registered
  organization account.
- **Production:** no role escalation, default-ACL change, grant/revocation, DDL/DML, migration
  replay, or other production write was performed during this investigation.
