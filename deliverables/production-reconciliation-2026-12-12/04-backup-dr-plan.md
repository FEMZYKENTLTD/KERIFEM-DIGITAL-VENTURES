# Production backup & DR plan — 2026-12-12

**Status: PLAN ONLY. No backup was taken or initiated. No production data was extracted.**
Producing this document read row counts and sizes from the catalog; it did not copy data.

Evidence classes: **VERIFIED LIVE** (read-only query, project `enhvqlqsuulfjyvmqxxv`,
2026-12-12), **REPOSITORY-VERIFIED**, **UNVERIFIED**, **BLOCKED**.

---

## 0. The finding that reprioritises everything

**VERIFIED LIVE.** The complete contents of the production database:

| Table                   | Rows    |
| ----------------------- | ------- |
| `enquiries`             | **4**   |
| `site_analytics_events` | **318** |
| `growth_prospects`      | 0       |
| `growth_tasks`          | 0       |
| `growth_activity`       | 0       |
| `growth_contacts`       | 0       |
| `growth_projects`       | 0       |
| all other tables        | 0       |

Total database size: **14 MB** — almost all of it PostgreSQL catalog and empty-table
overhead. The only irreplaceable data is **four customer enquiries**.

This matters because the prior reports describe backup/DR as "NOT production-ready, zero
off-site bytes, no verified restore" — all true, and all presented as a severe blocker. The
severity was never quantified against the actual data. Four rows is a _recoverable by hand_
dataset: `select * from enquiries` and a screenshot would preserve them.

So the honest framing is two-sided:

- **The control gap is real and must be fixed.** A backup regime that has never been proven
  to restore is not a backup regime, and it will not stay adequate once the business tables
  fill.
- **The current exposure is small and cheap to eliminate.** A complete logical dump of this
  database is a 14 MB operation taking seconds. The barrier to closing this finding is
  authorisation, not engineering effort, capacity, or cost.

Anyone reading "no verified restore" as a five-alarm fire should also read the row counts. And
anyone tempted to dismiss it because "it's only 4 rows" should note that the _first real
customer_ makes it real, and the regime will not have changed by then unless it is changed
now.

---

## 1. What exists, what works, what is unproven

| Capability                                                                                              | State                                                                                | Evidence                                                                                       |
| ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| AES-256-GCM encryption, SHA-256 sidecar, manifest provenance                                            | **Implemented + unit-tested**                                                        | **REPOSITORY-VERIFIED** — `scripts/backup/lib/{crypto,manifest,provenance}.mjs`, `test:backup` |
| Destination safety gate (fail-closed: repo alias, token shape, private check)                           | **Implemented + unit-tested**                                                        | **REPOSITORY-VERIFIED** — `assertBackupRepoSafe()`                                             |
| Retention (daily 7 / weekly 4 / monthly 12), refuses deletion with no verified backup                   | **Implemented + unit-tested**                                                        | **REPOSITORY-VERIFIED** — `test:backup`                                                        |
| `pg_dump` / `pg_restore` wrapper with tar-member confinement, `--no-same-owner`, `--single-transaction` | **Implemented, never run against production**                                        | **REPOSITORY-VERIFIED**                                                                        |
| Local PG16 end-to-end drill (34/34 tables, row counts, RLS non-owner returns 0 rows)                    | **Passed locally**                                                                   | **VERIFIED IN ISOLATED TEST** — `scripts/backup/test/local-pg-integration.sh`                  |
| **Any off-site backup of anywhere**                                                                     | **Zero bytes ever written**                                                          | **VERIFIED LIVE** (no destination configured; no release asset)                                |
| **Any restore from a real backup**                                                                      | **Never performed**                                                                  | **BLOCKED**                                                                                    |
| `growth_backup_runs` / `backup_runs` ledger table                                                       | **Absent from production**                                                           | **VERIFIED LIVE** — `to_regclass` returns null for both names                                  |
| Scheduled backup (cron)                                                                                 | **Suspended by owner decision 2026-12-01**                                           | **REPOSITORY-VERIFIED** — header of `.github/workflows/backup.yml`                             |
| Platform PITR                                                                                           | **UNVERIFIED** — no backup/PITR operation is exposed by any available connector tool | see §2.3                                                                                       |
| Plan tier (PITR is plan-gated)                                                                          | **UNVERIFIED** — no tool returns the plan                                            | see §2.3                                                                                       |

The distinction that matters: the _tooling_ is largely built and unit-tested. The _operation_
has never happened. Tooling that has never run against the real target is a hypothesis, and
this document treats it as one.

---

## 2. Backup strategy

### 2.1 Two layers, not one

| Layer                | Mechanism                                                                | Protects against                                                                                                          | Status                                         |
| -------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| **L1 — platform**    | Supabase automated backups / PITR                                        | Dropped table, bad migration, ransomware, region failure                                                                  | **UNVERIFIED** — cannot be inspected from here |
| **L2 — independent** | This repo's `scripts/backup` → encrypted artefact → off-site destination | Loss of the Supabase account/project; provider error; the case where the platform's own backups are the thing that failed | **Implemented, never executed**                |

L2 is not redundant with L1, and the reason is worth stating plainly: a backup that lives
only inside the system being protected fails exactly when that system fails. The independent
off-site copy is the one that survives a billing lapse, an account compromise, or a project
deletion. That is why the repository built L2, and why "Supabase has backups" is not an
answer to this finding.

**Verify L1 before relying on it.** The owner must confirm, in the Supabase dashboard, whether
the project has daily backups and point-in-time recovery enabled, and the retention window.
PITR is a paid-tier feature; the plan is **UNVERIFIED** from here and cannot be inferred.
Record the answer; an assumed PITR that turns out to be a daily backup changes the RPO from
minutes to 24 hours.

### 2.2 Targets

| Objective                 | Target                                                     | Basis                                                                                                                                                                                                                                 |
| ------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **RPO** (max data loss)   | ≤ 24 h until PITR is confirmed; ≤ 5 min once it is         | With 4 enquiries/day-scale volume, 24 h loss risk is a handful of rows. Still: state it, don't leave it implied.                                                                                                                      |
| **RTO** (time to restore) | ≤ 4 h for a scratch-project restore of this 14 MB database | The dump is seconds; the 4 h is the human process — find credentials, provision, restore, verify, repoint. That is the real cost, and it is why the runbook must be rehearsed rather than read for the first time during an incident. |
| **Retention**             | daily 7 / weekly 4 / monthly 12                            | Already implemented in `retention.mjs`                                                                                                                                                                                                |
| **Verification cadence**  | every restore drill; monthly for a scheduled backup        | A backup is unverified until restored                                                                                                                                                                                                 |

The RTO figure is an **estimate, not a measurement** — no restore has been timed. The first
drill replaces it with a measured number, and that measurement is itself a deliverable.

### 2.3 The platform layer is unverifiable from this environment

**VERIFIED (negative result):** the available Supabase connector exposes project, branch,
migration, key, secret, edge-function, auth-config, and health operations. It exposes **no
backup, PITR, or restore operation**. There is a `restore_project` tool, but it restores a
_paused project_ to running state — it is not a data restore, and conflating the two would be
a serious error in an incident.

Therefore: whether L1 exists, its retention, and whether PITR is on, are **UNVERIFIED** and
must be established in the dashboard. This is not a gap in the analysis; it is the shape of
the access available, and it is recorded so the next reader does not assume the absence of a
tool means the absence of the feature.

---

## 3. Restore procedure (rehearsal script — not yet run)

### 3.1 Before an incident

1. Confirm L1 settings in the dashboard and record them in `evidence/`.
2. Run the first drill (§3.3) and record the measured RTO.
3. Ensure `BACKUP_ENCRYPTION_KEY` is in the owner's password manager **and** somewhere that
   survives the owner being unavailable. A backup encrypted with a key only in one person's
   head is not a backup. **UNVERIFIED** that this is done.
4. Confirm the destination is private and the token is scoped.

### 3.2 During an incident

1. **Stop writes.** Pause the app or revoke the service key. Restoring under live traffic
   produces a database that is immediately inconsistent again.
2. **Decide the recovery point.** If PITR is confirmed, that is the fast path and it should
   be used first. If not, use L2.
3. **Restore to a scratch project, never in place.** `restore.mjs` refuses a production ref
   and a non-empty target by design — do not work around those guards; they exist to stop
   exactly the mistake being made in a hurry.
4. **Verify before repointing** (§3.4).
5. **Repoint, then confirm** the app reads real data.

### 3.3 Rehearsal (the step that has never happened)

**BLOCKED — requires owner authorisation**, because it needs a backup to exist and a scratch
project to restore into.

```bash
# 1. Take a backup (authorised, once)
BACKUP_ENVIRONMENT=production \
BACKUP_PROJECT_REF=enhvqlqsuulfjyvmqxxv \
BACKUP_DATABASE_URL=... \
BACKUP_ENCRYPTION_KEY=... \
node scripts/backup/backup.mjs --destination <adapter>

# 2. Restore it into a scratch project
node scripts/backup/restore.mjs --backup <artefact> --target <scratch-ref>

# 3. Time it. That number is the RTO.
```

The first drill is expected to surface problems — that is its purpose. A drill that passes on
the first attempt without any surprise should be treated with mild suspicion.

### 3.4 Restore verification (do not skip)

A restore that reports success has proven that bytes moved, not that the data is intact.
Require all of:

```sql
-- counts match the pre-incident snapshot
select 'enquiries' t, count(*) from public.enquiries
union all select 'site_analytics_events', count(*) from public.site_analytics_events;

-- the schema came back whole: 28 tables, 15 policies, 15 functions
select (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace
         where n.nspname='public' and c.relkind='r')  as tables,
       (select count(*) from pg_policies where schemaname='public') as policies,
       (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
         where n.nspname='public') as functions;

-- CRITICAL: privileges come back too, including the ones this project is trying to REMOVE
select count(*) from information_schema.role_table_grants
 where table_schema='public' and grantee='anon';
```

**That last query is the one people forget.** A restore reproduces the privilege state of the
moment the dump was taken. If the dump was taken _before_ the security remediation, the
restore **re-introduces the anon TRUNCATE exposure**. Re-run the remediation verification
(`02-security-remediation-matrix.md` §3) after every restore, and treat a restore as an event
that can undo hardening.

Verification passes only when counts match **and** the schema object count matches **and** the
privilege state is the intended one. A restore that returns 4 enquiries but silently restores
anon TRUNCATE is a failed restore.

---

## 4. Why "zero off-site bytes" is not fixed by writing this document

The gap is an unexecuted operation, and no amount of documentation closes it. Specifically,
these remain open and are **not** satisfied by this plan:

| Open item                         | Class           | Blocked on                                        |
| --------------------------------- | --------------- | ------------------------------------------------- |
| An off-site backup exists         | **BLOCKED**     | owner authorisation + destination credentials     |
| A restore has been proven         | **BLOCKED**     | the above + a scratch project                     |
| RTO is measured, not estimated    | **BLOCKED**     | the first drill                                   |
| L1 (platform) settings known      | **UNVERIFIED**  | dashboard access — not available to any tool here |
| Encryption key custody is durable | **UNVERIFIED**  | owner action                                      |
| Retention/token scope confirmed   | **UNVERIFIED**  | owner action                                      |
| Backup ledger table present       | **NOT APPLIED** | migration for it is unapplied in production       |

The last row deserves a note: `growth_backup_runs` and `backup_runs` are both **absent from
production** (**VERIFIED LIVE**). The `/admin/backup` dashboard was built to degrade honestly
when the ledger is missing, which it does — but that means the dashboard currently reports
"unknown" for every backup, and "unknown" is the correct answer, not a bug.

---

## 5. Sequencing against the security remediation

The security remediation's step 0 requires a proven backup before privileges are changed. The
order is therefore:

1. **Authorise** a backup (the gate).
2. **Take it**, verify the restore in a scratch project, **measure the RTO**. 14 MB — this is
   minutes, not days.
3. **Only then** apply migrations 08/09/10.
4. **Re-verify privileges after any future restore**, because a restore from a pre-remediation
   dump undoes the hardening.

Step 2 is cheap precisely because the database is nearly empty. That is an argument for doing
it _now_, while the cost of a mistake is four rows rather than four thousand.

---

## 6. Summary

- The backup **tooling** is built and unit-tested; the backup **operation** has never run. That
  distinction is the whole finding.
- The dataset is **four enquiries and 318 analytics events**, 14 MB. The exposure is small; the
  control gap is real; closing it is cheap and blocked on authorisation, not effort.
- The platform layer (PITR/automated backups) is **UNVERIFIED** and cannot be inspected with
  the access available. No connector tool performs a data restore; `restore_project` restores
  a _paused project_, not data.
- RTO of 4 h is an **estimate**; the first drill replaces it with a measured value.
- **A restore re-introduces whatever privilege state the dump carried.** Any restore from a
  pre-remediation dump undoes the security work, and must be followed by the remediation
  verification.

Nothing in this document initiated a backup, extracted data, or changed production.
