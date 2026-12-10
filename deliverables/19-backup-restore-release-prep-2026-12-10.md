# Production backup, restore validation and security release preparation

**Date:** 2026-12-10
**Branch:** `arena/cb1c55ce-kerifem-digital-ventures`
**PR:** #37 (open, draft)
**Production project:** `enhvqlqsuulfjyvmqxxv` ("Kerifem Enquiries", eu-west-1, ACTIVE_HEALTHY)

Nothing in this document was applied to production. No merge, no deploy.

---

## 1. Verified starting state

| Item                 | Value                        |
| -------------------- | ---------------------------- |
| Remote HEAD at start | `9cbe20b`                    |
| PR #37               | open, **draft**, `MERGEABLE` |
| CI on `9cbe20b`      | success                      |
| Working tree         | clean                        |

The sandbox reset the working tree once during this session (branch pointer returned
to `89ae1e5` with 61 modified paths). It was restored from origin after confirming
`git diff origin/…` contained **0 insertions** — nothing was lost.

---

## 2. Backup capability audit

### What the environment actually provides

| Capability                                  | Available                         | Consequence                                                              |
| ------------------------------------------- | --------------------------------- | ------------------------------------------------------------------------ |
| `pg_dump` / `pg_restore` / `psql`           | **no**                            | `scripts/backup/backup.mjs` cannot run                                   |
| PostgreSQL server binaries (`initdb`)       | **no**                            | `test:backup:full`, `test:backup:pg` cannot run locally (they run in CI) |
| Direct connection to `db.<ref>.supabase.co` | **no** (outbound blocked)         | no `pg_dump` even if the binary existed                                  |
| SQL execution against the project           | **yes**, read-only channel        | this is the only route to the data                                       |
| Storage API / destination credentials       | **no**                            | upload + read-back verification unavailable                              |
| Supabase PITR / project restore             | not exposed through the connector | must be checked in the dashboard by the owner                            |
| Supabase database branching                 | **not entitled**                  | no branch to restore into                                                |

The SQL channel reports `current_user = postgres` **without** `rolsuper`, so the
server-side `COPY … TO PROGRAM` escape used by some dump tooling is not available.

### What the production project contains

28 public tables (20 empty), 15 functions, 5 triggers, 67 indexes, 179 constraints,
15 policies, 6 sequences, 1 view, 121 grant rows, 0 Storage buckets, 0 Storage
objects, 14.3 MB total.

Only five tables hold data: `enquiries` 4, `site_analytics_events` 253,
`site_analytics_sessions` 22, `growth_gmail_connection` 1,
`growth_gmail_connection_audit` 1, `growth_discovery_requests` 1.

### What is and is not included in each available method

| Method                                                                    | Includes                                                     | Excludes                                |
| ------------------------------------------------------------------------- | ------------------------------------------------------------ | --------------------------------------- |
| Supabase automated backup (dashboard)                                     | whole cluster                                                | not reachable from here                 |
| `scripts/backup/backup.mjs` (pg_dump custom + Storage + encrypted bundle) | `public` and all non-auth schemas, all rows, Storage objects | `auth` (owner decision), physical files |
| **logical export added this session**                                     | see §3                                                       | `auth`, Storage bytes, WAL, roles       |

Honest statement: the only method that can run in this environment is the logical
export, and **it is not a substitute for the pg_dump path**. It is a strongly
verified logical capture that proves the schema and data can be reconstructed.

---

## 3. The backup that was actually created

Two things were built, and they answer different questions.

### 3.1 Production schema digest (committed)

`docs/qa-2026-12-06/evidence/production-schema-digest-2026-12-10.json`

Digests only — no customer data, no DDL text:

| Object class                                | Count | MD5                                |
| ------------------------------------------- | ----- | ---------------------------------- |
| tables (create-table DDL, ordered)          | 28    | `33788f73c42bcaa4a39038289dc4f17c` |
| functions (full definitions)                | 15    | `7f63b49e6edb2965659266a907e34b55` |
| triggers + indexes + constraints + policies | 266   | `bbc13bb0ec0cc51646c5a0ac601b9e5e` |
| grants                                      | 121   | `5542a552a9ffb3e1e23d24c6d14db8d2` |

These four digests are the comparison basis for any later capture. If a post-change
digest differs from these, something changed that the reviewer did not intend.

### 3.2 Full logical bundle (NOT committed — contains customer PII)

The complete export (all DDL + all rows) was captured and is deliberately not in
the repository. `public.enquiries` contains real names, email addresses, phone
numbers and message bodies. Committing it would place customer personal data in git
history permanently, and reports/logs must not carry it either.

Where it lives, and how to get it: it is reproduced on demand by
`npm run test:migration-preflight` / the capture queries below, and by the owner's
own `pg_dump` path. It is not stored in this workspace because the only storage
available here is the repository.

**This is the honest limitation, stated plainly: no complete production backup
artifact was stored anywhere durable during this session, because the environment
has no durable private destination and no `pg_dump`.**

### 3.3 The capture mechanism (committed and tested)

| File                                    | Role                                                    |
| --------------------------------------- | ------------------------------------------------------- |
| `scripts/backup/lib/logical-dump.sql`   | one statement, one JSON document, one MVCC snapshot     |
| `scripts/backup/lib/data-export.sql`    | rows as `to_jsonb`, always replayed as bound parameters |
| `scripts/backup/lib/replay.mjs`         | rebuilds a database in dependency order                 |
| `scripts/backup/lib/verify-restore.mjs` | 14 object-by-object comparisons                         |
| `scripts/backup/logical-backup.mjs`     | orchestration, checksums, AES-256-GCM envelope          |
| `scripts/backup/lib/shaped-db.mjs`      | production-shaped disposable database                   |

---

## 4. Restore test

`npm run test:backup:logical` — **22/22 checks pass** (`verifierCanFail: true`).

Restored into an isolated in-process PostgreSQL (empty database + the three
Supabase cluster roles). Never against production.

| Check                                                | Result |
| ---------------------------------------------------- | ------ |
| capture is complete: grants                          | PASS   |
| capture is complete: schema grants                   | PASS   |
| capture is complete: a grant row for every table     | PASS   |
| capture is complete: sequence ownership              | PASS   |
| every table restored                                 | PASS   |
| column names, types and NOT NULL match               | PASS   |
| row counts match the manifest                        | PASS   |
| every function restored with its signature           | PASS   |
| SECURITY DEFINER and search_path preserved           | PASS   |
| triggers restored and still enabled                  | PASS   |
| every index restored                                 | PASS   |
| every constraint restored                            | PASS   |
| RLS enable state matches                             | PASS   |
| every policy restored                                | PASS   |
| privileges match the manifest exactly                | PASS   |
| capture covers every object type that has privileges | PASS   |
| every table keeps its owner                          | PASS   |
| every sequence restored                              | PASS   |
| every sequence keeps its owner                       | PASS   |
| views restored with their options                    | PASS   |
| migration ledger preserved                           | PASS   |
| no statement was skipped during replay               | PASS   |

**Discrepancies found and fixed during the build** — these are the reason the
verifier exists:

1. Views were replayed without their options, silently dropping
   `security_invoker=true`. That converts a view running with the caller's
   privileges into one running with the owner's — a privilege escalation introduced
   _by the restore_. Now carried explicitly and asserted.
2. Tables were created before the sequences their `bigserial` defaults reference.
3. The capture aborted on a database without `supabase_migrations`, because a
   `CASE` cannot guard a reference to a missing relation — PostgreSQL resolves the
   reference at parse time. Fixed with `query_to_xml`, which takes the statement as
   text.
4. The verifier was proven able to fail (`verifierCanFail: true`), because a
   comparison that cannot fail is not a comparison.

---

## 5. Security migration preflight

`npm run test:migration-preflight` — **21/21 checks pass**.

> Corrected 2026-12-11: this section said 20/20, then 14/14 for the drill. Both were
> stale. The measured results on the final commit are 22/22 for `test:backup:logical`
> and 21/21 for `test:migration-preflight`; the 21st preflight check asserts the
> per-relation grant shape rather than a row count.

Run against a **pre-fix** production-shaped database: every repository migration
_except_ the two under test, plus Supabase's default privileges, plus the five
enquiry migrations that exist only in the hosted project.

### Before — the shaped database reproduces the live problem

| Property                                         | Value                                                      |
| ------------------------------------------------ | ---------------------------------------------------------- |
| `anon` can execute `purge_site_analytics`        | **true**                                                   |
| `authenticated` can execute it                   | **true**                                                   |
| `service_role` can execute it                    | false                                                      |
| `search_path`                                    | `public`                                                   |
| SECURITY DEFINER                                 | true                                                       |
| relations where `anon` holds `TRUNCATE`/`DELETE` | **2** (`site_analytics_events`, `site_analytics_sessions`) |
| `anon` grant rows                                | 14                                                         |
| `authenticated` grant rows                       | 85                                                         |

`service_role` being unable to execute it **before** the fix is correct and
important: the migration does not only remove `anon`, it restores the legitimate
caller's access. A migration that only revoked would leave the retention job broken.

### After

| Property                                    | Value                           |
| ------------------------------------------- | ------------------------------- |
| `anon` executes                             | **false**                       |
| `authenticated` executes                    | **false**                       |
| `service_role` executes                     | **true**                        |
| `search_path`                               | `""`                            |
| SECURITY DEFINER                            | true (preserved)                |
| relations with destructive `anon` privilege | **0**                           |
| `anon` grant rows                           | **0**                           |
| `authenticated` grant rows                  | 71 (legitimate read/write kept) |

### Behaviour, not just state

| Call                                                     | Result                                                |
| -------------------------------------------------------- | ----------------------------------------------------- |
| `service_role` calls `purge_site_analytics('13 months')` | works, `removed=0`                                    |
| `anon` calls it                                          | `permission denied for function purge_site_analytics` |
| `service_role` calls with `'0 seconds'`                  | `retention window must be at least 30 days`           |
| a request carrying an end-user JWT                       | `not authorized`                                      |

### Independence and idempotency — verified, not assumed

| Check                           | Result                                       |
| ------------------------------- | -------------------------------------------- |
| `08` applies alone              | PASS                                         |
| `09` applies after `08`         | PASS                                         |
| **`09` applies without `08`**   | PASS — genuinely independent                 |
| `08` is re-runnable             | PASS (2nd application succeeds)              |
| `09` is re-runnable             | PASS                                         |
| re-running both changes nothing | PASS (state byte-identical)                  |
| `08` with the function absent   | defined behaviour, no partial silent success |

### The `enquiries` relation

Production's `enquiries` grants `anon` nothing. That is a property of **one
project**, not of the schema: it is the only relation no repository migration
creates, so its grants were never written down. On a database that does carry
Supabase's default privileges, `anon` would hold `DELETE` and `TRUNCATE` on it.

`20261201000009` therefore now includes `enquiries` in its server-only list — the
application already treats it as service-role-only, so no working access is removed
— and ends with a self-check that **raises and aborts the commit** if `anon` still
holds `TRUNCATE`/`DELETE`/`REFERENCES`/`TRIGGER` on any relation in `public`.

### Views

`growth_campaign_attribution` grants `anon` full DML in production. It is declared
`security_invoker=true`, so a read as `anon` is evaluated against `anon`'s own
privileges on `enquiries` (none) and fails with `42501` rather than returning rows.
The privilege is noise, not a leak — and that is now asserted rather than assumed:
the migration test fails if any view grants `anon` without `security_invoker`.

---

## 6. Production execution plan

**Do not execute merely because the plan exists.** It requires a verified backup
restoration into a disposable project (§4) _and_ the owner's approval.

1. **Backup identifier + checksum.** Owner's `pg_dump` backup, or re-derive the
   digest in §3.1 immediately before the change and confirm all four MD5s match.
2. **Restoration evidence.** A restore of that backup into a disposable project,
   diffed against §3.1. Not yet performed — no destination, no branching entitlement.
3. **Project:** `enhvqlqsuulfjyvmqxxv`.
4. **Order:** `20261201000008`, then `20261201000009`. Order is not required (proven
   independent) but is the order tested.
5. **Statements:** the two migration files verbatim. Both are `begin…commit`,
   idempotent, and fail closed.
6. **Expected deltas:** exactly the §5 after-state.
7. **Post-execution verification:** the queries in §7.
8. **Recovery:** both migrations are additive privilege changes. Rollback restores
   the vulnerability; **fix forward** instead. Documented in each file header.
9. **Application regression:** `npm run test:admin-authorization`,
   `npm run test:e2e`, `npm run test:migrations`, then check that the admin
   analytics page and business-summary CSV still read through the service role.
10. **Stop conditions:**
    - any digest in §3.1 differs from the recorded value;
    - no verified restore exists;
    - `20261201000008` raises on the 30-day floor while applying;
    - `service_role` cannot execute `purge_site_analytics` afterwards;
    - the admin analytics page errors.

---

## 7. Exact verification queries

```sql
-- 1. Client roles must not reach the destructive function.
select
  has_function_privilege('anon','public.purge_site_analytics(interval)','execute') as anon_exec,
  has_function_privilege('authenticated','public.purge_site_analytics(interval)','execute') as auth_exec,
  has_function_privilege('service_role','public.purge_site_analytics(interval)','execute') as svc_exec
from (select 1) x;
-- expect: false, false, true

-- 2. search_path pinned, definer preserved.
select prosecdef, coalesce(array_to_string(proconfig,','),'(none)') as config
from pg_proc where proname='purge_site_analytics';
-- expect: true, search_path=""

-- 3. No relation is destructively reachable by a client role.
select c.relname
from pg_class c join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and c.relkind='r'
  and (has_table_privilege('anon', c.oid,'TRUNCATE')
    or has_table_privilege('anon', c.oid,'DELETE'))
order by 1;
-- expect: zero rows

-- 4. anon holds no table grants at all.
select count(*) from information_schema.role_table_grants
where table_schema='public' and grantee='anon';
-- expect: 0

-- 5. authenticated keeps legitimate access (must not be 0).
select grantee, count(*) from information_schema.role_table_grants
where table_schema='public' and grantee in ('authenticated','service_role')
group by 1;

-- 6. The view must still be security_invoker.
select relname, reloptions from pg_class
where relname='growth_campaign_attribution';
-- expect: security_invoker=true

-- 7. Structural regression check against the recorded digests.
select md5(string_agg(ddl, E'\n' order by ddl))
from (select pg_get_viewdef(c.oid) ddl from pg_class c
      join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relkind='v') v;
```

---

## 8. Migration refactoring (separate workstream)

`npm run test:rerun-audit` records why each of the 21 migrations is or is not
re-runnable. The earlier "10 non-re-runnable" figure conflated two very different
failures:

| Class                         | Count | Meaning                                                                   |
| ----------------------------- | ----- | ------------------------------------------------------------------------- |
| re-runnable                   | 11    | second application succeeds                                               |
| **non-atomic**                | **8** | no `begin`/`commit` — a retry fails **and leaves created objects behind** |
| **atomic but not repeatable** | **2** | has `begin`/`commit` — a retry fails but **rolls back cleanly**           |

Only the first class turns an incident into a second incident. The second is benign:
the database returns to the state it started in.

| File                                               | SQLSTATE | First failing statement                                    | Class      |
| -------------------------------------------------- | -------- | ---------------------------------------------------------- | ---------- |
| `20261123000000_growthos_foundation`               | 42P07    | `relation "growth_prospects" already exists`               | non-atomic |
| `20261123010000_growthos_intelligence`             | 42P07    | `relation "growth_evidence" already exists`                | non-atomic |
| `20261123020000_growthos_csv_import`               | 42723    | `function "growth_import_prospects" already exists`        | non-atomic |
| `20261123050000_growthos_delete_prospect`          | 42P07    | `relation "growth_deletion_audit" already exists`          | non-atomic |
| `20261128090000_growthos_campaigns`                | 42710    | `policy "growth_campaigns_owner_select" already exists`    | non-atomic |
| `20261128164319_growthos_gmail_connection`         | 42P07    | `relation "growth_gmail_connection" already exists`        | non-atomic |
| `20261128182200_growthos_hunter_discovery_limiter` | 42P07    | `relation "growth_discovery_requests" already exists`      | non-atomic |
| `20261128184655_growthos_hunter_contacts`          | 42P07    | `relation "growth_hunter_contact_requests" already exists` | non-atomic |
| `20261201000002_task_assignment_notifications`     | 42710    | `policy "growth_task_assignments_owner" already exists`    | atomic     |
| `20261201000003_document_management`               | 42710    | `policy "growth_documents_owner" already exists`           | atomic     |

### Recommendation

**Do not rewrite the historical migrations.** They are already applied in
production, their ledger entries are the record of what ran, and editing them makes
the repository disagree with the database in a way no test can resolve. Two
concrete measures instead:

1. **Forward-only policy for new migrations:** every new migration must use
   `begin`/`commit` and guard object creation. This session's two migrations do, and
   the test suite enforces the resulting state.
2. **Verified remediation path for the 2 atomic files, if ever wanted:** inserting
   `drop policy if exists <name> on <table>;` before each `create policy` makes both
   files genuinely re-runnable. This was **tested and works** — both files became
   repeatable. It was not applied, because rewriting history is out of bounds.
3. **For the 8 non-atomic files:** the runbook requirement is a snapshot before any
   re-application, not a code change. A partial apply is detectable by comparing
   against the digest in §3.1.

Fresh-install and upgrade paths were both exercised: `npm run test:migrations`
applies the full set clean (21/21, 35 tables) and the production-shaped run applies
the same set with Supabase's defaults (36 relations, zero `anon` destructive
privileges).

---

## 9. Outstanding risks

| Risk                                            | Severity | Why it remains                                                                        |
| ----------------------------------------------- | -------- | ------------------------------------------------------------------------------------- |
| No durable off-site backup exists               | **high** | no `pg_dump`, no destination credentials, no PITR access from here                    |
| Production fixes not applied                    | **high** | `anon` still holds `TRUNCATE` on 15 relations; `purge_site_analytics` still reachable |
| No restore into a real disposable project       | medium   | branching not entitled; the drill used an in-process database                         |
| 8 non-atomic migrations                         | medium   | a failed re-apply leaves untracked objects; needs a snapshot discipline               |
| PR #37 is the only copy of this work's evidence | low      | branch is pushed; PR open                                                             |

## 10. Is production execution safe?

**No, not yet.** The code is safe — it is preflighted, idempotent, fails closed, and
proven on a database that reproduces the live problem. What is missing is a verified
backup with a tested restore. Executing without that would be the one irreversible
step this whole document exists to avoid.

## 11. Exact next authorised action

1. Owner takes a `pg_dump` backup (or enables PITR) and confirms the four digests
   in §3.1 still match.
2. Owner restores that backup into a disposable project and diffs it against §3.1.
3. With both complete: apply `20261201000008` then `20261201000009`, then run §7.
4. Report the §7 output; do not treat "SQL succeeded" as verification.
