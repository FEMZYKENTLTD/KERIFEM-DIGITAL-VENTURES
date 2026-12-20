# Production security remediation runbook

**This document has not been executed. No production object has been changed by it.**
It is the operator procedure for applying the security remediation package
(`02-security-remediation-matrix.md`) once the owner authorises it.

Read the whole file before running any step. Step 0 is a hard gate: if the backup and the
restore proof are not both done, **stop**. Steps 1–3 change privileges on live tables, and
the only way back from a mistake is a backup that has been proven restorable.

---

## Preconditions

| #   | Precondition                                                                 | How it is satisfied                              | State                    |
| --- | ---------------------------------------------------------------------------- | ------------------------------------------------ | ------------------------ |
| P1  | Owner authorises production mutation, in writing                             | explicit approval for this package               | **NOT MET**              |
| P2  | Production backup taken                                                      | requires P1                                      | **NOT MET**              |
| P3  | That backup restored and verified                                            | requires P2                                      | **NOT MET**              |
| P4  | Ledger decision recorded                                                     | see reconciliation report §"unrecorded versions" | **NOT MET**              |
| P5  | `supabase_admin` default-privilege route established or accepted as residual | see step 4                                       | **NOT MET — UNVERIFIED** |

P4 matters because migrations `08`–`10` are pending while production's migration ledger does
not record December versions. Applying them without a ledger decision means the next
`supabase db push`/`migrate` will try to replay migrations production has already absorbed
by other means. Resolve the ledger question first; it is not optional bookkeeping.

---

## Step 0 — Backup and restore proof (BLOCKED)

Nothing in this repository may initiate this. It requires explicit authorisation.

When authorised:

1. Take the backup by whatever mechanism the project uses (`docs/backup/` describes the
   shaped-backup tooling; it is for schema verification, **not** a substitute for the
   platform's PITR/physical backup).
2. Restore it to a scratch project.
3. Prove the restore: row counts on `enquiries` and the 15 GrowthOS tables match, and
   `select count(*) from pg_class ... relkind='r'` matches production's 28.
4. Record the restore timestamp and the check results in `evidence/`.

**Do not proceed on "the backup job reported success."** A backup that has never been
restored is a hypothesis.

---

## Step 1 — Pre-flight (read-only, safe to run any time)

Run against production **before** applying anything. All read-only.

```sql
-- 1a. The exposure is still what the package expects
select c.relname
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relkind in ('r','v')
   and has_table_privilege('anon', c.oid, 'TRUNCATE')
 order by 1;
-- EXPECTED (2026-12-12): 16 rows — 15 tables + growth_campaign_attribution (a view).
-- A different count means the environment moved; re-derive before applying.

-- 1b. The clean tables are still clean (these must keep zero anon grants)
select c.relname
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname='public' and c.relkind='r'
   and c.relname in ('enquiries','growth_prospects','growth_tasks','growth_activity',
                     'growth_campaigns','growth_evidence','growth_gmail_connection','growth_agent_runs')
   and has_table_privilege('anon', c.oid, 'SELECT');
-- EXPECTED: zero rows

-- 1c. The function is still in its pre-hardening state
select prosecdef, coalesce(array_to_string(proconfig,','),'(none)') as cfg,
       has_function_privilege('anon','public.purge_site_analytics(interval)','execute') as anon_can
  from pg_proc where proname='purge_site_analytics';
-- EXPECTED: true | search_path=public | true

-- 1d. Default privileges still carry both owners
select d.defaclrole::regrole as owner, d.defaclobjtype as t, d.defaclacl::text as acl
  from pg_default_acl d join pg_namespace n on n.oid = d.defaclnamespace
 where n.nspname='public' order by 1,2;
-- EXPECTED: 6 rows, 3 owned by postgres, 3 by supabase_admin

-- 1e. The migration ledger state
select version, name from supabase_migrations.schema_migrations order by version;
-- EXPECTED: 17 rows, none from December (this is precondition P4)
```

**Do not confuse two similarly named things.**

`scripts/backup/migration-preflight.mjs` is **not** a production preflight, despite the name.
It builds a _disposable_ production-shaped database from the repository's own migrations and
then **executes** `purge_site_analytics` against it — as `service_role`, as `anon`, and with a
simulated end-user JWT — to prove the refusal paths behave. That is deliberate and correct,
and it is exactly why it must never be pointed at production: it would run the purge.

Run it locally, before step 2, to confirm behaviour:

```bash
node scripts/backup/migration-preflight.mjs
```

The queries 1a–1e above are the production preflight. They are read-only and are what you run
against the real database.

**Gate:** if 1a, 1c or 1d differ from the expected values, stop. The package was written
against the 2026-12-12 state; a changed state means the SQL needs re-derivation, not
optimism.

---

## Step 2 — Apply migrations 08, 09, 10 in order

Order is not arbitrary. `09` makes the object-level revokes; `10` fixes the default
privileges that would recreate them; `08` hardens the function. Applying `10` before `09`
still works, but `09` before `10` is the safe direction because it removes the live exposure
first.

**Before touching production, prove the set in a disposable database:**

```bash
npm run test:security-remediation      # 15/15 — 08/09/10 against production-faithful state
npm run test:production-fidelity       # 6/6  — the fixture still reproduces production
```

If either fails, stop.

**Then, on production, one at a time, verifying between each:**

```sql
-- apply 09
\i supabase/migrations/20261201000009_anon_privilege_hardening.sql
-- its own self-check runs inside the transaction and aborts on any offender.
```

`09` failing means an exposed relation was not in its list. That is a finding about the
database, not a bug in the migration to work around: add the relation deliberately, or
investigate why it exists. **Do not weaken the self-check to make it pass.**

```sql
-- apply 10
\i supabase/migrations/20261201000010_default_privilege_hardening.sql
```

```sql
-- apply 08
\i supabase/migrations/20261201000008_site_analytics_purge_hardening.sql
```

**Locking note — UNVERIFIED, treat as a real risk.** `REVOKE` requires a lock on the object;
PostgreSQL acquires `ACCESS EXCLUSIVE` for privilege changes on tables. The claim that this is
"sub-second" is **not measured** — the tables may be small, but the lock is still an
`ACCESS EXCLUSIVE` one, and a single long-running transaction holding any of the 15 tables
will block `09` behind it, and `09` will in turn block everything queued behind it. **Check
`pg_stat_activity` for long transactions first, and run in a low-traffic window.** Do not
take a timing estimate from this document; measure it in the scratch restore from step 0.

---

## Step 3 — Post-verify

Run every query in `02-security-remediation-matrix.md` §3 (V1–V9). The pass conditions, in
one place:

| Check                                              | Must be                                                                    |
| -------------------------------------------------- | -------------------------------------------------------------------------- |
| V1 anon destructive privileges on any public table | **zero rows**                                                              |
| V2 anon table grants                               | **0**                                                                      |
| V3 authenticated table grants                      | **> 0** (a fix that locks out staff is wrong)                              |
| V4 service_role can execute purge                  | **true**                                                                   |
| V5 anon / authenticated can execute purge          | **false / false**                                                          |
| V6 search_path                                     | `""`, SECURITY DEFINER **true**                                            |
| V7 default privileges granting anon                | **zero rows**, or 3 rows all owned by `supabase_admin` (step 4 unresolved) |
| V8 attribution view                                | `security_invoker=true` still set                                          |
| V9 enquiries readable by anon / authenticated      | **false / false**                                                          |

**V3 and V4 are not optional.** Without them, V1 and V5 pass perfectly on a database where
the fix broke the application.

Capture the output to `evidence/post-remediation-<date>.json` and commit it.

---

## Step 4 — The `supabase_admin` default privileges (BLOCKED, UNVERIFIED mechanism)

Not a migration. Cannot be a migration. See `02-security-remediation-matrix.md` §2.4.

**The only thing to do here is establish which route exists.** The one-line discriminator,
run from whatever surface is being tried:

```sql
select current_user, pg_has_role(current_user,'supabase_admin','SET') as can_set;
```

- Returns `supabase_admin | true` → the surface can fix it. Run:
  ```sql
  alter default privileges for role supabase_admin in schema public revoke all on tables from anon;
  alter default privileges for role supabase_admin in schema public revoke all on sequences from anon;
  alter default privileges for role supabase_admin in schema public revoke execute on functions from anon;
  ```
  Then re-run V7 and require **zero rows**.
- Returns `postgres | false` → that surface cannot. Try the next (management API, support).

**Do not record this as fixed until V7 returns zero rows.** A migration that removed half the
hole is not a closed finding, and the residual — _new tables created by `supabase_admin`
arrive anon-truncatable_ — must stay listed as open until V7 is empty.

---

## Step 5 — Record

1. Ledger: record migrations `08`, `09`, `10` in `supabase_migrations.schema_migrations`
   with the versions they were applied as (this is precondition P4's resolution).
2. Evidence: `evidence/post-remediation-<date>.json` with V1–V9 output.
3. Update the gap register: the item-3 finding moves from OPEN to FIXED **only** when V1–V9
   pass, and the `supabase_admin` residual moves to FIXED only when V7 is empty.
4. Note the date and the operator in `02-security-remediation-matrix.md`.

---

## Rollback

Per-migration rollback statements are in each migration's header and in
`02-security-remediation-matrix.md` §2.

**The rollback that matters is "restore from the step-0 backup."** Re-granting privileges by
hand reproduces the defect; restoring from a proven backup returns to a known state. If `09`
must be undone, prefer restoring the whole database to the pre-step-2 snapshot over
hand-writing inverse grants, because a hand-written inverse will miss something and the
missed grant will be the dangerous one.

`10`'s rollback is a commented block in the file, deliberately inert. Reverting it re-opens
the recurrence: every new table becomes world-destructive again.

---

## What this runbook deliberately does not cover

- **Reachability over HTTP.** Whether an unauthenticated caller can reach `anon` depends on
  PostgREST exposure configuration. The grants are **VERIFIED LIVE**; the request path is
  **UNVERIFIED**. Closing the grants makes the question moot, which is why the remediation
  does not depend on answering it.
- **Credential rotation.** No credential is handled here. If a credential is found exposed
  elsewhere, its value must never be recorded — location and severity only.
- **The ledger reconciliation itself.** That is a separate decision with its own report;
  P4 is a gate on it, not a substitute for it.
