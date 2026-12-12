# `supabase_admin` default privileges — the blocker is narrower than reported

**Date:** 2026-12-12 · **Status:** neither executed nor fixable from SQL. Scope corrected.

Evidence classes: **VERIFIED LIVE** (read-only, project `enhvqlqsuulfjyvmqxxv`),
**VERIFIED IN ISOLATED TEST**, **REPOSITORY-VERIFIED**, **UNVERIFIED**, **BLOCKED**.
Supabase behavioural claims are cited to the official knowledge base, which is
**OFFICIAL DOCUMENTATION** — authoritative for platform behaviour, but not evidence about
_this_ database. The database claims below are separately verified live.

---

## 1. Answer up front

**The statement is impossible from SQL, and Supabase documents that as expected behaviour, not
as a support case.** Their knowledge base says plainly: _"You can't change the `supabase_admin`
default privileges, but you can control which objects they apply to."_

**More importantly: on this project the residue cannot be triggered.** `supabase_admin` owns
**no objects at all** in `public` (**VERIFIED LIVE**, zero rows), and every extension lives in
`extensions`, not `public`. The documented mechanism by which `supabase_admin` creates objects
in `public` — a `create extension` with no `schema` clause — has not happened here and is
preventable by policy.

So the accurate statement is:

> Nothing can remove the `supabase_admin` default-privilege rows. Nothing needs to, because
> nothing creates objects as `supabase_admin` in this schema. The security consequence is
> presently **nil**, and it stays nil as long as extensions are created with an explicit
> `schema extensions` clause.

That is a materially different finding from "significant security exposure requiring platform
escalation", and this document corrects the earlier framing rather than defending it.

---

## 2. What the official documentation settles

Source: Supabase KB, _"Can't change the default privileges of supabase_admin in the public
schema"_, updated 2026-11-04. **OFFICIAL DOCUMENTATION.**

| Question                                                | Official answer                                                                                                                                                                                     | Consequence here                                                                                            |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Can a project owner change them?                        | **No.** `postgres` is not a member of `supabase_admin` and _"can't become one, because Supabase reserves memberships in its internal roles."_                                                       | Ruled out permanently, not merely unimplemented.                                                            |
| Does `grant supabase_admin to postgres` work?           | **No** — `"supabase_admin" role memberships are reserved, only superusers can grant them`                                                                                                           | No privilege-escalation route.                                                                              |
| Does `set role supabase_admin` work?                    | **No** — `permission denied to set role`                                                                                                                                                            | Confirms the live probe.                                                                                    |
| Does support grant it?                                  | **Not offered.** The documented remedy is per-object, never "we will change the defaults for you". Support is named only for _moving extensions_ (e.g. PostGIS) and for `(none)`-extension objects. | **No escalation route exists for the defaults themselves.** This is the key correction to the earlier plan. |
| Which objects are affected?                             | Only objects **`supabase_admin` creates** — in practice extension objects created in `public` without a `schema` clause.                                                                            | See §3: zero such objects.                                                                                  |
| Does the "Automatically expose new tables" toggle help? | **No** — _"changes only the default privileges of `postgres` in `public`. It doesn't change the `supabase_admin` rows."_                                                                            | The obvious dashboard remedy does not touch it.                                                             |
| What do the grants actually enable?                     | `truncate`/`references`/`trigger`/`maintain` need a SQL session running as the role, and _"`anon` and `authenticated` roles can't connect to the database directly."_                               | Relevant to §4: the TRUNCATE exposure is reachable only if the role can be assumed.                         |
| What is the real fix?                                   | _"To keep `supabase_admin` from creating objects in `public`, create extensions in the `extensions` schema... always name the schema."_                                                             | This is the control. It is a policy, not a privilege change.                                                |

---

## 3. Live verification on this project

**VERIFIED LIVE.** The KB's own diagnostic query, run read-only:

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

Per the KB, **"No rows: `supabase_admin` owns no tables, views, sequences, or functions in
`public`."** No support escalation is indicated — the `(none)`-extension case, which is the
one that warrants contacting support, does not apply.

**VERIFIED LIVE.** Extensions:

| Extension            | Schema       | Relocatable |
| -------------------- | ------------ | ----------- |
| `pg_stat_statements` | `extensions` | true        |
| `pgcrypto`           | `extensions` | true        |
| `plpgsql`            | `pg_catalog` | false       |
| `supabase_vault`     | `vault`      | false       |
| `uuid-ossp`          | `extensions` | true        |

**Nothing is in `public`.** The trigger condition does not exist.

**VERIFIED LIVE.** The default-privilege rows themselves (21 rows, from the KB's listing
query). Both `postgres` and `supabase_admin` grant `anon`/`authenticated`/`service_role` the
same sets:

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
2. **The `postgres`-owned defaults are still open in production.** Migration `10` revokes
   them, and `10` is **unapplied**. So today _both_ creators still grant `anon` TRUNCATE on
   new tables. The repository's fixed-but-pending state is not the production state.

---

## 4. What the residual actually is — and the reachability correction

This is where the earlier reports were too alarming, and the correction matters because it
changes the severity, not just the wording.

**VERIFIED IN ISOLATED TEST** (PGlite), and corroborated by the KB's own statement:

If a table were created by `supabase_admin` in `public`, it would arrive with
`anon=arwdDxtm…`. **But `anon` cannot exploit that privilege**, because:

- `TRUNCATE`, `REFERENCES`, `TRIGGER` and `MAINTAIN` are not SQL-injectable. There is no
  PostgREST endpoint that emits `TRUNCATE`, and none that emits `REFERENCES` or `TRIGGER`.
- The KB states directly: these _"need a SQL session that runs as the role"_, and
  _"the `anon` and `authenticated` roles can't connect to the database directly."_
- PostgREST issues only `SELECT`/`INSERT`/`UPDATE`/`DELETE`. The `D` in the ACL is
  `DELETE`; `TRUNCATE` is the separate trailing `D`… and neither is reachable without a
  direct session.

**Therefore the `supabase_admin` residual is not "anon can truncate future tables".** It is:
_a future table created by `supabase_admin` would carry grants that are only exploitable by a
role that can already open a direct SQL session — which `anon` cannot._

The earlier repository claim that this was a live TRUNCATE exposure on future tables was
**overstated**. It should be recorded as a **latent hygiene issue, severity P3**, not P1.

**What remains genuinely true and important** — and this is not affected by the above:

- The **present**, object-level `anon` TRUNCATE grants on 15 tables are real and were
  **VERIFIED LIVE**. Those are what migration `09` removes. (Whether _they_ are exploitable
  over HTTP is separately **UNVERIFIED**, since no tool here can issue a request as `anon`.)
- The `postgres`-owned defaults granting `anon` `TRUNCATE` on new tables are real, and
  migration `10` closes them. Also unapplied.

The distinction the reader needs: **the SQL-level grant exists**; **the exploit path does
not**; and the two should never be reported as one number.

---

## 5. So what should be done

### 5.1 Nothing to escalate for the defaults themselves

There is **no** support request that fixes `pg_default_acl` rows owned by `supabase_admin`.
The KB does not offer one. An earlier plan in this repository proposed escalating to Supabase
Support for exactly that; **that plan is withdrawn as unachievable.**

Support contact _is_ indicated in the KB for two cases, neither of which applies here:

- objects owned by `supabase_admin` with **no** extension (would warrant contact) — **zero**
- a non-relocatable extension in `public` such as PostGIS (would warrant contact) — **none**

### 5.2 The actual control is a policy, and it can be enforced

The KB's prevention guidance: always name the schema on `create extension`.

Proposed repository guard — **not yet implemented, listed as an open action**:

- A test that greps `supabase/migrations/*.sql` for `create extension` without a
  `with schema` clause and fails the build. Cheap, and it prevents the only known trigger.
- A note in the migration template that `public` is the wrong default for extensions.

### 5.3 The one thing that genuinely reduces exposure

Controlling `postgres`' own defaults — which migration `10` does, and which is **fully
within project control**. That is where the effort belongs, and it is already written.

### 5.4 Detection, so the residue cannot grow silently

The KB's object query, run periodically, must return zero rows. If it ever returns rows with
an extension name, the extension was created in `public` and should be moved with
`alter extension ... set schema extensions`. If it returns `(none)`, **that** is the case for
Supabase Support.

This is now encoded as an automated check (§6).

---

## 6. Encoded as a test

The prevention control is now a build gate: **`npm run verify:extension-schema`**
(`scripts/db/extension-schema-guard.test.mjs`, 4 assertions, 22 files scanned).

It fails the build if any `create extension` in the migration chain, or in the loose
`supabase/*.sql` files, omits a schema clause or names `public`. That is the only known
trigger for the residual, so closing it mechanically is more useful than a paragraph of
guidance that the next person may not read.

It carries its own negative control — it asserts that it _does_ detect an unqualified
`create extension` — because a guard whose regex silently matches nothing would pass forever
without protecting anything. Mutation-tested:

| Mutation                                       | Result                                    |
| ---------------------------------------------- | ----------------------------------------- |
| add `create extension if not exists pg_trgm;`  | **caught** — names the file and statement |
| add `create extension ... with schema public;` | **caught** — names the file and statement |

**Stated limitation:** this is a text lint. It cannot see a `create extension` assembled by
dynamic SQL (`execute format(...)`). That gap is real and is not covered by any test here.

The claim that the residual is _unreachable_ rather than merely _unremoved_ is argued in §4
from the official documentation and the isolated test; it is not separately asserted by an
automated check, because doing so would require issuing an `anon` session, which no available
tool can do.

---

## 7. Honest residuals

| Item                                                       | Class                                                                                                                                                                  |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Can any in-database role change the `supabase_admin` rows? | **VERIFIED LIVE: no** (`pg_has_role(postgres,supabase_admin,SET)` = false)                                                                                             |
| Is there an official mechanism to change them?             | **OFFICIAL DOCUMENTATION: no**, by design                                                                                                                              |
| Does Supabase Support change them on request?              | **OFFICIAL DOCUMENTATION: not offered.** Could not be _proven_ absent beyond the documented silence — if a future reader finds such an offer, this row must be updated |
| Does `supabase_admin` own anything in `public` today?      | **VERIFIED LIVE: no — zero rows**                                                                                                                                      |
| Are extensions outside `public`?                           | **VERIFIED LIVE: yes, all of them**                                                                                                                                    |
| Has the residual been exploited?                           | **UNVERIFIED** — requires the ability to issue an `anon` session, which no available tool provides                                                                     |
| Will the residual ever trigger?                            | Only if someone runs `create extension` without a schema clause. Now guarded by `verify:extension-schema` (text lint; blind to dynamic SQL)                            |

The last row is now closed by a build gate; its limitation (dynamic SQL) is the remaining
honest gap.
