# Production security release package

**Status: NOT RELEASED.** No production change has been made. This document is the
complete instruction set for the owner to execute, and the record of what has and has
not been proven.

**Project:** `enhvqlqsuulfjyvmqxxv` — "Kerifem Enquiries", eu-west-1, PG 17.12
**Migrations:** `20261201000008_site_analytics_purge_hardening.sql`,
`20261201000009_anon_privilege_hardening.sql`
**Verification:** `test:migration-preflight` (21 checks), `test:permission-matrix`
(33 checks), `test:backup:scenarios` (12 checks), `test:backup:logical` (22 checks),
`test:fixture-parity` (20/20), `test:mutation-guards` (12/12) — all green in CI.

**Baseline:** `docs/qa-2026-12-06/evidence/production-baseline-2026-12-10.json`,
captured 2026-12-10T09:44:38Z, redacted, digest
`700898e2…` (`npm run test:inventory-digest`).

**Project identity**

| Field          | Value                                                         |
| -------------- | ------------------------------------------------------------- |
| Project ref    | `enhvqlqsuulfjyvmqxxv`                                        |
| Name           | Kerifem Enquiries                                             |
| Region         | eu-west-1                                                     |
| PostgreSQL     | 17.12                                                         |
| Roles (15)     | `postgres`, `anon`, `authenticated`, `service_role`, + others |
| Relations (35) | 28 tables, 1 view, 6 sequences                                |
| Ledger         | 17 applied migrations                                         |

**What requires owner access.** Everything in §5. Specifically: creating the disposable
restore project, running `pg_dump` against production, retrieving the backup encryption
key, applying any migration, and any Storage or credential change. None of it can be
done from this repository, and none of it has been done.

**Honest status.** Repository-ready. Not production-verified. Not deployed. The
December migrations are **unapplied in production**: `anon` still holds TRUNCATE on 15
tables, and `purge_site_analytics` is still callable by `anon` and `authenticated` with
`search_path=public`.

---

## 0. Current security inventory (as captured, before any change)

Everything below is from the redacted production capture of 2026-12-10T09:44:38Z, not
from memory. The full artifact and its digests are in
`docs/qa-2026-12-06/evidence/production-baseline-2026-12-10.json`; `npm run
test:inventory-digest` proves the file still hashes and that every security-bearing
section is present. No customer rows were read: `scripts/db/production-inventory.sql`
issues one read-only statement and selects from catalogs only.

| Fact                        | Value                                         |
| --------------------------- | --------------------------------------------- |
| Roles                       | 15                                            |
| Public relations            | 35 — 28 tables, 1 view, 6 sequences           |
| Policies                    | 15                                            |
| Triggers                    | 5                                             |
| RLS enabled                 | 28 of 28 tables                               |
| RLS **forced**              | **0** — the owner bypasses RLS on every table |
| Column-level grants         | 0                                             |
| Storage buckets / objects   | 0 / 0                                         |
| Migration ledger entries    | 17                                            |
| December migrations applied | **0**                                         |

**Default privileges** are the root cause of most of what follows. Under both `postgres`
and `supabase_admin`, in schema `public`:

- tables → `arwdDxtm` to `postgres`, `anon`, `authenticated`, `service_role`
- sequences → `rwU` to the same four
- functions → `X` (EXECUTE) to the same four

The consequence is that **every new public function is world-executable the moment it is
created**, and every new table arrives with `TRUNCATE` already granted to `anon`. A
migration that revokes from existing objects does not fix the next object; that is why
`09` also alters default privileges.

**Table privileges by role, current state:**

| Role            | TRUNCATE | Notes                                                      |
| --------------- | -------- | ---------------------------------------------------------- |
| `anon`          | **15**   | plus SELECT on 1 view                                      |
| `authenticated` | **15**   |                                                            |
| `service_role`  | 16       | revoked entirely on 12 GrowthOS tables by `20261123040000` |

**Sixteen relations are fully open to `anon`**: growth_campaign_attribution,
growth_communications, growth_contacts, growth_milestones, growth_notes,
growth_onboarding_checklist, growth_opportunities, growth_project_tasks, growth_projects,
growth_proposal_revisions, growth_proposals, growth_prospect_tags, growth_retention_reviews,
growth_tags, site_analytics_events, site_analytics_sessions.

Two annotations matter, and they cut in opposite directions:

- `growth_campaign_attribution` is a **`security_invoker=true` view**, so an `anon` grant
  on it fails closed with 42501 rather than returning rows. Listed as open, effectively
  not.
- `growth_prospects` is the one table whose `authenticated` grant set is already narrowed.

`service_role` is revoked on 12 GrowthOS tables — so the claim that "`service_role`
retains broad access to GrowthOS tables" was wrong and is retracted. GrowthOS runs on
confirmed owner sessions, not the server key.

**Function `search_path`:** all 15 public functions carry a setting. 14 pin
`search_path=""`; `purge_site_analytics` pins `search_path=public`, which is
schema-aware and therefore redirectable. `08` changes it to `""`.

---

## 1. Backup requirements — the gate

The release must not start until **all** of these are true:

1. A backup taken **after** the last write to production and **before** any
   migration runs. Record its identifier and the UTC time.
2. That backup is stored somewhere other than the machine it was taken from.
3. Its checksum is recorded independently of the file.
4. It has been **restored into a disposable project** and the restore was compared
   against the schema digests below — not merely "the restore command exited 0".
5. The encryption key is retrievable by someone who is not the person executing the
   migrations.

**Gate 4 has not been satisfied.** No disposable project has been used for a restore,
because database branching is not entitled on this project. This is the single
blocker that keeps the release unstarted.

## 2. Required backup contents

| Must contain                                           | Why                                                          |
| ------------------------------------------------------ | ------------------------------------------------------------ |
| `public` schema, all objects                           | the entire application surface                               |
| All rows of all 28 tables                              | 4 enquiries, 253 analytics events, 22 sessions are live data |
| Function definitions incl. `prosecdef` and `proconfig` | `search_path` pinning is the control being installed         |
| Policies and RLS flags                                 | the access model                                             |
| Grants                                                 | the thing this release changes; recovery needs the originals |
| Sequences with current values                          | otherwise restored IDs collide on first insert               |
| `supabase_migrations.schema_migrations`                | without it every applied migration looks unapplied           |
| View options (`security_invoker`)                      | not in `pg_get_viewdef`; lost silently by a naive restore    |
| Storage bucket configuration                           | currently 0 buckets; capture so a later restore is not blind |

Deliberately **out of scope**, and must be stated as such in the backup record:
`auth` schema (credentials), Storage object bytes (none exist), physical files, WAL,
cluster roles and passwords.

## 3. Exact migration sequence

```
20261201000008_site_analytics_purge_hardening
20261201000009_anon_privilege_hardening
```

That order is what was tested, but it is **not required**: `09` was applied to a
fresh database _without_ `08` and passed, so the two are genuinely independent. Do
not reorder into `09` then `08` without re-running the preflight in that order.

Both files are `begin … commit`, re-runnable, and abort on their own self-check
rather than half-applying.

## 4. Preconditions

- [ ] §1 backup gate satisfied, or the owner has explicitly accepted the risk in
      writing.
- [ ] Schema digests re-derived and still matching §6 of this document.
- [ ] No deployment in flight; DNS and Vercel stable.
- [ ] Service key available for the post-execution checks.
- [ ] A second person able to confirm the output of §7.

## 5. SQL execution plan

Execute each file as-is, one at a time, in the Supabase SQL editor, as the postgres
role. **Do not paste the two files into one editor run** — a failure in the second
would then be attributed to the first.

After each file:

1. Confirm the editor reports success.
2. Run the §7 queries.
3. If any query returns a value other than the expected one, **stop**. Do not run the
   next file. Fix forward or roll back per §9.

## 6. Expected privilege matrix

Digits in `anon` cells are the number of relations on which the role holds
`TRUNCATE`/`DELETE` before and after.

| Object / capability                              | anon before | anon after          | authenticated before | authenticated after | service_role before | service_role after |
| ------------------------------------------------ | ----------- | ------------------- | -------------------- | ------------------- | ------------------- | ------------------ |
| `purge_site_analytics(interval)` EXECUTE         | **yes**     | **no**              | **yes**              | **no**              | **no**              | **yes**            |
| `purge_site_analytics` `search_path`             | `public`    | `""`                | —                    | —                   | —                   | —                  |
| `purge_site_analytics` SECURITY DEFINER          | yes         | **yes** (preserved) | —                    | —                   | —                   | —                  |
| table grants (rows in catalog)                   | 14          | **0**               | 85                   | **71**              | —                   | —                  |
| relations where role holds TRUNCATE/DELETE       | **2**       | **0**               | —                    | —                   | —                   | —                  |
| `enquiries` SELECT                               | no          | no                  | no                   | no                  | yes                 | yes                |
| `growth_campaign_attribution` SELECT             | yes         | yes                 | yes                  | yes                 | yes                 | yes                |
| `growth_campaign_attribution` `security_invoker` | true        | **true**            | —                    | —                   | —                   | —                  |
| RETENTION: `purge` callable by the job           | —           | —                   | —                    | —                   | yes                 | yes                |

**Correction to an earlier version of this table.** It said `service_role` could _not_
execute the purge before the release, and that `08` repaired the retention job. That was
wrong. Production's `proacl` already grants `service_role` EXECUTE on
`purge_site_analytics`; `08` does not change it. The claim came from the shaped fixture,
which listed only `postgres` in the function ACL, and was a statement about the model
rather than about production. `08` changes access for `anon` and `authenticated` only.

What _does_ need watching is narrower and still real: `08` must not revoke the
`service_role` grant while removing the client grants, because the retention job runs as
`service_role` and nothing else calls the function. The preflight asserts the grant
survives; a migration that revoked too broadly would break pruning silently.

## 7. Seven post-migration verification queries

```sql
-- 1. Client roles cannot reach the destructive function; the server can.
select 'anon'          as role, has_function_privilege('anon','public.purge_site_analytics(interval)','execute') as can_execute
union all select 'authenticated', has_function_privilege('authenticated','public.purge_site_analytics(interval)','execute')
union all select 'service_role',  has_function_privilege('service_role','public.purge_site_analytics(interval)','execute');
-- expect: false / false / true

-- 2. search_path pinned and SECURITY DEFINER preserved.
select prosecdef, coalesce(array_to_string(proconfig, ','), '(none)') as config
from pg_proc where proname = 'purge_site_analytics';
-- expect: true | search_path=""

-- 3. No relation is destructively reachable by a client role.
select c.relname,
       has_table_privilege('anon', c.oid, 'TRUNCATE') as anon_truncate,
       has_table_privilege('anon', c.oid, 'DELETE')   as anon_delete
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r'
  and (has_table_privilege('anon', c.oid, 'TRUNCATE')
    or has_table_privilege('anon', c.oid, 'DELETE'));
-- expect: zero rows

-- 4. anon holds no table grants at all.
select count(*) as anon_table_grants
from information_schema.role_table_grants
where table_schema = 'public' and grantee = 'anon';
-- expect: 0

-- 5. authenticated keeps legitimate access -- this must NOT be 0.
select grantee, count(*) as grant_rows
from information_schema.role_table_grants
where table_schema = 'public' and grantee in ('authenticated','service_role')
group by grantee;
-- expect: authenticated > 0

-- 6. The attribution view still runs with the caller's privileges.
select relname, reloptions from pg_class where relname = 'growth_campaign_attribution';
-- expect: {security_invoker=true}

-- 7. Nothing in public is reachable by a role that should not have it,
--    read as the catalogue rather than as the app.
select n.nspname as schema, c.relname, c.relkind,
       array_to_string(c.relacl, ' | ') as acl
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind in ('r','v')
  and c.relacl is not null
  and exists (select 1 from unnest(c.relacl) a where a::text like 'anon=%' and a::text <> 'anon=')
order by 1, 2;
-- expect: zero rows
```

## 7b. Application audit: what the permission changes can break

`test:permission-matrix` asserts 32 decisions across ten workflows and four role
contexts. The point is that a security fix must not break legitimate work, so each
workflow is asserted to _succeed_ for the role that legitimately performs it — not only
to fail for the roles that must not.

| Workflow                   | Owner | authenticated    | anon         | service_role | Asserts                                                                                     |
| -------------------------- | ----- | ---------------- | ------------ | ------------ | ------------------------------------------------------------------------------------------- |
| authentication / ownership | allow | deny (not owner) | deny         | n/a          | `growth_is_owner()` reachable only by owner and the server; not callable by `anon`          |
| CRM / enquiries            | allow | deny             | deny         | allow        | enquiry rows readable by owner and server only; no anon SELECT after `09`                   |
| documents                  | allow | 0 rows           | 0 rows       | n/a          | RLS returns **zero visible rows**, not merely "an error" — a privilege probe cannot see RLS |
| activity / audit           | allow | deny insert      | deny         | deny         | no client can write the audit table; `service_role` has no SELECT on `growth_activity`      |
| tasks / assignments        | allow | 0 rows           | 0 rows       | n/a          | same RLS discipline as documents                                                            |
| analytics                  | allow | deny purge       | deny         | allow purge  | after `08`, `anon`/`authenticated` cannot purge; the retention path still can               |
| attribution                | allow | —                | fails closed | n/a          | `security_invoker=true` view returns 42501 for `anon` rather than leaking rows              |
| notifications              | allow | 0 rows           | 0 rows       | n/a          | owner-only inbox                                                                            |
| storage                    | allow | scoped           | deny         | allow        | `usage` on the schema plus RLS; a grant alone is not access                                 |
| admin                      | allow | deny             | deny         | allow        | owner gating on the administrative surface                                                  |

**A vacuity found in this audit, and it was the worst kind.** Twelve of these assertions
read "returns no rows" for an `authenticated` non-owner. The fixture tables were **empty**:
every seed silently failed on a `NOT NULL` column whose default is `auth.uid()` (NULL
outside a request context), inside a transaction that swallowed errors. A table with zero
rows returns zero rows for any role, whatever the policy says. Widening the RLS policies to
`using (true)` left the matrix at **32/32 green**.

That is now fixed and the fix is itself asserted:

- seeds carry the columns that are mandatory, and are inserted **as the owner in a request
  context**, so the policies apply rather than being bypassed;
- each seed gets a savepoint, because one failure otherwise aborts the transaction and
  reports "aborted" for every seed after it — which is how five real failures were
  reported as one;
- a `fixture` setup row asserts every workflow table has at least one row **before** any
  visibility claim is made;
- `test:mutation-guards` now includes a mutant that widens three policies to
  `using (true)` and asserts the matrix fails. It does.

The matrix reports **33/33**, not 32/32, because the setup assertion is a real check now.

Two further assertions were **weakened into passing** at some point and have been
restored: the documents/tasks/notifications checks originally asserted that _a
statement errored_, which a correct RLS policy and a broken policy both satisfy; they
now assert a visible row count of zero. And the analytics-purge check originally asserted
only that `service_role` retained a privilege — true in production before the migration,
so the check was a statement about the model, not the fix.

There is one honest gap in this table: `authenticated` denial is asserted for the owner's
own workflows, but production has exactly one owner account in practice, so the
"authenticated but not owner" context is a constructed one. It is the right context to
test — it is what a leaked user session would be — but it is not a context the live
system exercises today.

---

## 8. Application regression plan

Run in this order; stop at the first failure.

| Step | Command / action                                                       | What a failure means                                                                   |
| ---- | ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| 1    | `npm run test:permission-matrix`                                       | the role model changed in a way the tests disagree with                                |
| 2    | `npm run test:admin-authorization`                                     | owner gating broke                                                                     |
| 3    | `npm run test:analytics`                                               | the analytics write path broke                                                         |
| 4    | `npm run test:growthos`                                                | a GrowthOS workflow broke                                                              |
| 5    | `npm run test:e2e`                                                     | a user journey broke                                                                   |
| 6    | Manually load `/admin` analytics, then the business-summary CSV export | the retention/admin path uses `service_role`; this is the live check for §6's last row |
| 7    | Submit one real enquiry through `/contact`                             | proves the contact path still writes                                                   |

## 9. Rollback and recovery

**Preferred: fix forward.** Both migrations only change privileges. Rolling back
means re-granting `anon` the ability to `TRUNCATE` fifteen tables and to execute a
`SECURITY DEFINER` delete — i.e. restoring the vulnerability. That is worse than a
broken admin page.

If a genuine defect requires reverting the purge function's privileges, the exact
statement is in the migration's own comment block. Record why, and treat the reverted
window as an incident.

**If the release is aborted before `commit`:** nothing changed. `20261201000009` ends
by raising inside its own transaction if `anon` can still `TRUNCATE` anything, so a
partial apply rolls back rather than half-succeeding.

**If the database is damaged:** restore from §1's backup. This is why gate 4 exists.

## 10. Stop conditions

Stop and do not proceed if any of these is true:

1. No verified restore exists (§1 gate 4).
2. Any schema digest differs from the recorded value — something changed that nobody
   intended.
3. `queries 1–7` return anything other than the expected value.
4. `service_role` cannot execute `purge_site_analytics` after `08`.
5. The admin analytics page errors after either migration.
6. `authenticated` grant count drops to zero — legitimate access was removed.
7. Anyone is unsure whether the backup is restorable. Uncertainty is a stop
   condition, not something to resolve during the release.

---

## 11. Known limitations

These are stated so they cannot be discovered later as surprises.

1. **No production backup has been created or restored.** The backup tooling is proven
   against PGlite, not against the hosted project, and no `pg_dump` has been run. A
   "backup" is not a backup until it has been restored into an isolated environment; that
   step has not happened. Everything in §1 is a requirement, not a record.
2. **The restore drill runs against PGlite, not a real PostgreSQL server.** Several
   behaviours cannot be reproduced there. The most consequential is the
   `information_schema.enabled_roles` limitation: in real PostgreSQL those views filter
   to privileges granted by or to the **current role**, which is exactly why a capture
   running as a non-owner returns nothing. PGlite's bootstrap role makes
   `enabled_roles` list **every** role, so the filter never applies and the precise
   regression cannot be reproduced in this fixture.

   This was found by trying to add the mutant and watching it _not_ fire. Rather than
   ship a guard that passes for the wrong reason, the mutation removes the
   sequence/function/schema capture branches directly and asserts the coverage predicate
   fires, and the limitation is stated in the test file itself. **Consequence:** the
   capture has been proven correct against a PGlite database, and its correctness against
   a database owned by a different role rests on the catalogue query being global
   (`aclexplode` over `pg_class.relacl` etc.), not on a test that exercises that exact
   condition.

3. **The fixture is not production.** It is built from the repository's migrations plus
   Supabase's defaults. Four differences are declared in "Fixture versus production"
   above. The ones that matter: `enquiry_metrics` is reconstructed, not reproduced, and
   the six functions defined by the unapplied December migrations exist only in the repo.
4. **`auth` schema, storage object bytes, WAL and cluster roles are not captured.** The
   logical backup is a `public`-schema backup. `auth.users` is out of scope by design
   (credentials), which means a full disaster recovery also needs Supabase's own backup
   or PITR — not this tool.
5. **`09` alters default privileges for schema `public` only.** Objects created in another
   schema, or by a role whose default privileges were set separately, are not covered.
6. **The migration ledger does not match the repository.** Nine migrations exist only in
   production, nine only in the repo, and nine share a name with a different version.
   `db push` must not be the release mechanism; the two security migrations are applied by
   hand. Reconciling the ledger is a separate workstream and is not part of this release.
7. **Seven of the eight non-transactional migrations require manual repair if they fail
   partway.** Their forward-only guards are specified in `deliverables/20` but are not
   applied. This release does not touch them.
8. **Forced RLS is zero.** The owner — which is the account the application actually uses
   — bypasses RLS on every table. The policies are real for `anon` and `authenticated`
   only. This is a modelled risk, not a defect, but it means the RLS assertions do not
   constrain the owner's own path.
9. **"`authenticated` but not owner" is a constructed context.** Production has one owner
   account. The denial assertions describe a leaked-session scenario, not a path the
   system exercises today.
10. **The website QA is repository-level.** 24 routes, 32 pages audited, accessibility and
    performance gates pass against a local production build. Nothing here proves the
    deployed site behaves identically, and no claim is made that it does.

---

## What has been proven, and where

| Claim                                                          | Evidence                                                        | Status                      |
| -------------------------------------------------------------- | --------------------------------------------------------------- | --------------------------- |
| `08` applies alone                                             | `test:migration-preflight`                                      | proven                      |
| `09` applies without `08`                                      | `test:migration-preflight`                                      | proven                      |
| Both re-runnable; re-run changes nothing                       | `test:migration-preflight`                                      | proven                      |
| The pre-fix state reproduces the live vulnerability            | `test:migration-preflight`                                      | proven                      |
| `anon` loses all destructive privilege                         | `test:migration-preflight`                                      | proven on a shaped database |
| `anon`/`authenticated` lose the purge; `service_role` keeps it | `test:migration-preflight`                                      | proven on a shaped database |
| The permission model holds across 10 workflows × 4 roles       | `test:permission-matrix` (33/33)                                | proven on a shaped database |
| A restore reproduces the schema and data                       | `test:backup:logical`, `test:backup:scenarios`                  | proven in-process           |
| A restore reproduces **privileges and ownership**              | `test:backup:logical` (22 checks), `test:backup:scenarios` (12) | proven in-process           |
| The restore verifier cannot pass on an empty capture           | `test:mutation-guards` (12/12)                                  | proven by mutation          |
| The fixture matches the recorded production inventory          | `test:fixture-parity` (20/20)                                   | proven on a shaped database |
| The access-control assertions can actually fail                | `test:mutation-guards` — RLS-widening mutant                    | proven by mutation          |
| The baseline inventory still hashes and is complete            | `test:inventory-digest`                                         | proven in CI                |
| A restore into a real disposable **project**                   | —                                                               | **NOT DONE**                |
| The migrations behave this way on **production**               | —                                                               | **NOT DONE**                |

Everything above was measured against a database built from this repository's
migrations plus Supabase's default privileges. It is a faithful model of the
mechanism, not of the hosted instance. The difference is exactly why §1 gate 4 exists.

### Fixture versus production: every difference, declared

The fixture is the thing the preflight and permission matrix are measured against, so a
fixture that differs from production in a _convenient_ direction would make those suites
prove nothing. `test:fixture-parity` compares the shaped fixture to the redacted
production inventory and currently reports **20/20**. Four differences are declared, not
suppressed:

1. **Repository-only functions.** Nine December migrations are unapplied, so the repo
   defines six functions production does not have (`growth_audit_lifecycle`,
   `growth_audit_task_assignment`, `growth_authorize_document_access`,
   `growth_document_audit_change`, `growth_document_audit_ready`,
   `growth_lifecycle_audit_ready`). The fixture has them because it applies the repo;
   production does not. Expected, and it is the reason the migrations are pending.
2. **Repo migrations tighten grants production still has wide.** The fixture enforces the
   repository's narrowed ACLs; production still carries the wide Supabase defaults. This
   is the vulnerability the release exists to close, so the fixture is _supposed_ to be
   ahead here. Recorded as a divergence rather than a parity failure.
3. **`enquiry_metrics` is reconstructed, not reproduced.** Production's function body is
   not in the repository verbatim; the fixture builds an equivalent. Behaviour that
   depends on the exact body is therefore not proven.
4. **Production-only enquiry helpers** are reconstructed from their signatures.

Everything else matches: role attributes (including `postgres` BYPASSRLS), ownership
(`postgres`), default privileges for tables, sequences and functions, RLS posture (28/28
enabled, 0 FORCE), per-relation ACLs, and the `purge_site_analytics` vulnerability the
release fixes.

Two parity checks were **broken before they were trusted**, and both are worth knowing
about because each made a green result that meant nothing:

- The comparison target was `shapedScaffold()`, which applies **zero migrations**. It was
  comparing production against an empty database and reporting agreement. Now
  `productionShaped({applySecurity:false})`, plus an assertion that the fixture actually
  contains the expected object set.
- A `search_path` predicate used `LIKE '%search_path=\"\"%'` inside a JS template
  literal and matched nothing, so the check could never fail. Now
  `unnest(proconfig) … like 'search_path=%'`.

Production's `search_path` posture, corrected: all **15** public functions carry a
setting; **14 pin `search_path=""`**; `purge_site_analytics` pins `search_path=public`,
which is the schema-aware case and part of what `08` addresses. An earlier claim that
"14 of 15 functions pin search_path" was wrong and is retracted.

---

### Four defects found in the restore path, and fixed

The restore was described as working. Exercising it against the production-shaped
inventory found four cases where it silently produced a _different_ database rather
than failing:

1. **A capture that captured nothing verified as correct.** The verifier compared the
   dump to a re-capture of the restored database. If the capture contained no grants,
   both sides were equally empty and "privileges match" passed. Found by mutation: the
   suite stayed green after the capture was reverted to `information_schema`. Fixed by
   reading `relacl`/`proacl`/`nspacl` through `aclexplode()`, and by adding coverage
   predicates over the dump itself so the verifier never relies on the re-capture alone.
2. **Table ownership was recorded and never applied.** A restored table belonged to the
   restoring role. The owner carries the full implicit privilege set, so the restored
   ACL was a superset of the backup's while every explicit grant matched.
3. **Sequence ownership had the same defect**, previously fixed the same way.
4. **A sequence grant used the table privilege syntax**, applying DELETE/TRUNCATE to a
   sequence. `acldefault('r', …)` also fabricated privileges that cannot be granted.

Each of the four is now covered by a test that fails when the fix is removed. That is
the point of `test:mutation-guards`: it removes one guarantee at a time and asserts the
suite notices.
