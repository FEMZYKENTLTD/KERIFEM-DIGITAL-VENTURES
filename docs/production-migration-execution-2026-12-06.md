# Production migration execution report — 2026-12-06

**Project:** `enhvqlqsuulfjyvmqxxv` (`Kerifem Enquiries`, `eu-west-1`)

> **Chronology caveat:** this report is dated 2026-12-06, but the sandbox clock and a read-only database `now()` query returned 2026-12-20 (UTC); the live ledger includes version strings beginning `20261220`, and repository evidence files include captures dated 2026-12-12. The Supabase migration table has no `applied_at` column, and list/health API responses did not provide capture timestamps. The application/incident chronology is therefore not established by this report. Treat the version strings and older dated artifacts as evidence requiring platform-side time/audit confirmation, not as proof that a specific migration ran on a particular date.

**Authorization record:** the owner instruction recorded on 2026-12-06 authorized D1 (C1) and D8 (migrations `20261201000001`–`20261201000010` in order) only; it left D2–D7 unauthorized. The instruction provides a date, not a time-of-day. For the PR #37 merge, the canonical D6 record is explicitly **NOT AUTHORIZED** as of 2026-12-06. A later merge result does not create or imply authorization.

**Execution record:** an earlier production report records the eleven successful `create_migration` operations and post-run catalog checks; those records support application. The current read-only migration list and SQL-table query show 28 ledger rows, including the eleven names. Migration creation/operation records, catalog evidence, ledger presence, and application timestamps are different evidence. The ledger exposes no `applied_at`, and the raw tool-call chronology is not independently timestamped here. Exact application chronology remains unverified; no new migration was executed during this read-only closeout.

## Repository merge status and authorization chronology

The following are GitHub REST API observations, not authorization records. `merged_at` values ending
in `Z` are UTC. The raw HTTP response files preserve the GitHub response headers (`Date` in GMT) and
bodies. The responses were captured at `2026-12-20 14:50:05 GMT` for PRs #37/#52, `14:51:00 GMT`
for #35, and `14:51:01 GMT` for #36. Those capture dates are later than this report/session date,
`2026-12-06`; both dates are preserved as returned. A response capture timestamp is not a PR merge
timestamp or a historical report cutoff.

| PR  | Historical status/authorization record                                                                                                              | GitHub API merge result                                                                         | Was authorization before merge established?                                                                                                                                                                                                                            |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #35 | The 2026-12-01 migration-review snapshot described PR #35 as open and said merge approval was separate. Its cutoff has no time-of-day.              | `merged=true`; `2026-12-01T23:16:45Z`; merge commit `4117046e52624c2abb4993548da0d6a54ddaca6e`. | **Unverified.** The same-date snapshot cannot be ordered against the merge from its date alone. The reviewed PR-review endpoint was empty and its issue-comment response was a Vercel deployment bot comment; this does not rule out authorization recorded elsewhere. |
| #36 | The 2026-12-02 owner-approval/release-protection snapshots marked decision H (merge timing) pending and PR #36 open.                                | `merged=true`; `2026-12-06T20:24:07Z`; merge commit `89ae1e5e9578f35aecaba11b8aafb7613e570764`. | **Unverified.** No later written approval was identified in the reviewed repository or PR-review/comment responses; this is not proof that no separate approval exists.                                                                                                |
| #37 | The canonical D6 decision record, dated 2026-12-06, says **NOT AUTHORIZED**; the 2026-12-06 remediation-report cutoff records PR #37 as open/draft. | `merged=true`; `2026-12-20T01:50:55Z`; merge commit `deb1d16fb2d9e7af367cd5662383e27dd4b8544c`. | **Unverified; no pre-merge D6 authorization is recorded in the reviewed repository.** The observed merge does not alter or retroactively satisfy the 2026-12-06 decision.                                                                                              |
| #52 | PR #52 is a separate PR whose head is `1bee3e49c6f63d9f67c5d42f388ea830f30b6b27`; it is not D6 in the canonical register.                           | `merged=true`; `2026-12-20T12:08:14Z`; merge commit `89f3ca2ff0984f61029b2fab432ebb14c3eacf48`. | No D1–D8 authorization conclusion is made for this distinct PR. A merge state is not itself an authorization record.                                                                                                                                                   |

The API state fields and exact headers/bodies are preserved in
`docs/production-migration-execution-2026-12-06/evidence/github-api/pull-{35,36,37,52}.http`.
For #35–#37, the raw review arrays are preserved in the adjacent `pull-*-reviews.json` files;
each is empty. Targeted issue-comment API queries returned one Vercel deployment-bot comment per
PR and no owner approval comment. This is limited to GitHub review/comment records; it cannot
establish whether a separate owner instruction exists outside the reviewed repository/API records.

The historical report dates remain cutoff dates, not merge times. The 2026-12-06 owner decision
record provides the only date identified here for D1–D8 authorization; it has no time-of-day. The
API reports later PR events on December 20. No dates were shifted to reconcile these records, and
no authorization was inferred from the GitHub merge actor or status.

## Migration evidence stages

| Stage                            | Evidence in the reviewed record                                                                                      | What it does not establish                                                                                                                         |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Authorization                    | Owner instruction recorded 2026-12-06: D1 and D8 authorized; D2–D7 not authorized.                                   | No time-of-day; not proof that a later action happened after authorization.                                                                        |
| Migration API operation/creation | Earlier report records successful `create_migration` calls; Supabase generated the ledger versions.                  | The repository record does not preserve an independently verified UTC operation timestamp or establish every subsequent execution stage by itself. |
| SQL application/result           | Earlier post-run catalog checks and current read-only catalog observations support the recorded application outcome. | No independently timestamped execution event; exact application time/order remains unverified.                                                     |
| Ledger recording                 | Current migration listing and SQL query return 28 rows, including the eleven mappings below.                         | The table has no `applied_at`; row presence and version strings do not prove execution time.                                                       |
| Execution chronology             | Database `now()` returned `2026-12-20 13:54:46.161446+00` (`TimeZone=UTC`); this report/session is dated 2026-12-06. | The available evidence cannot reconcile the clocks or assign an authoritative execution timestamp. Supabase audit evidence is required.            |

## Ledger crosswalk

Supabase's `create_migration` API generated the live ledger versions shown below; its API does not accept a caller-supplied version. The generated versions are strictly ordered after the existing 17 production entries. They are preserved as recorded—no direct edit, repair, renumber, or deletion of migration-ledger rows was performed.

| Repository migration                                   | Supabase ledger version | Supabase ledger name                            |
| ------------------------------------------------------ | ----------------------: | ----------------------------------------------- |
| `20261201000001_attribution_view_service_role.sql`     |        `20261220124909` | `20261201000001_attribution_view_service_role`  |
| `20261201000002_task_assignment_notifications.sql`     |        `20261220124951` | `task_assignment_notifications`                 |
| `20261201000003_document_management.sql`               |        `20261220125007` | `document_management`                           |
| `20261201000004_growthos_lifecycle_owner_policies.sql` |        `20261220125021` | `growthos_lifecycle_owner_policies`             |
| `20261201000005_backup_runs.sql`                       |        `20261220130215` | `20261201000005_backup_runs`                    |
| `20261201000006_document_event_identity.sql`           |        `20261220130230` | `20261201000006_document_event_identity`        |
| `20261201000007_audit_event_integrity.sql`             |        `20261220130253` | `20261201000007_audit_event_integrity`          |
| `20261201000008_site_analytics_purge_hardening.sql`    |        `20261220130311` | `20261201000008_site_analytics_purge_hardening` |
| `20261201000009_anon_privilege_hardening.sql`          |        `20261220130325` | `20261201000009_anon_privilege_hardening`       |
| `20261201000010_default_privilege_hardening.sql`       |        `20261220130352` | `20261201000010_default_privilege_hardening`    |
| `20261206000000_growthos_c1_actor_kind.sql` (C1)       |        `20261220130436` | `20261206000000_growthos_c1_actor_kind`         |

The current ledger listing contains 28 entries: the prior 17 plus these 11. The earlier report attributed generated version values to application time; however, no `applied_at` column is exposed, and the current database clock/version dates conflict with this report's 2026-12-06 date. Do not treat the version strings as independently verified execution timestamps. Existing snapshots stamped 2026-12-12 also postdate this report/session date and are not evidence of a 2026-12-06 capture; their chronology must be reconciled with Supabase.

## Repository source comments and execution evidence

The headers for `supabase/migrations/20261201000001`–`20261201000010` and C1 now state neutrally
that the SQL source is not execution-status metadata and point to the separate evidence record. These
are comment-only changes; no executable migration SQL was changed, no migration was re-run, and no
ledger row was edited or repaired. The production-stored statement comments for migrations 000001–
000009 still contain `PROPOSED — NOT APPLIED` (or equivalent). Those nine comments are preserved in
the read-only JSON capture. They are SQL comments, not execution metadata, and alone establish
neither application nor non-application. The prior successful `create_migration` records and
post-run catalog checks support the application record; the current 28-row ledger establishes row
presence but exposes no `applied_at`. Exact execution chronology requires Supabase audit evidence.
The canonical register and audit-contract notes now distinguish authorization, creation/API
records, catalog/application evidence, ledger presence, and execution time.

## Live verification

- The project and its `db`, `auth`, `rest`, and `storage` services reported healthy before and after the migration run.
- Migration 000001: `growth_campaign_attribution` is `security_invoker=on`; `anon` and `authenticated` have no view access; `service_role` has `SELECT` only.
- Migrations 000002–000003: assignment/notification and document tables exist with RLS and owner policies; the `growth-os-documents` bucket is private with a 10 MiB limit and the approved MIME allow-list. Notification, document, and backup-run ledgers have zero rows.
- Migration 000004: all 13 lifecycle tables have owner policies; `anon` has no privileges on them; `authenticated` has no `DELETE`, `TRUNCATE`, `REFERENCES`, or `TRIGGER` privileges there.
- Migration 000005: `growth_backup_runs` exists with RLS and owner-read policy; authenticated has `SELECT` only; service role can write. It contains zero rows.
- Migration 000006: document event writes are revoked from client/service roles; the authenticated owner authorization RPC exists; the document lifecycle trigger is installed. The readiness gate intentionally failed closed until 000007 installed the companion activity trigger.
- Migration 000007: lifecycle audit triggers and security-definer audit functions are present; direct client/service-role writes to `growth_activity` are revoked. No activity rows were added.
- Migration 000008: `purge_site_analytics(interval)` remains `SECURITY DEFINER`, but its `search_path` is empty; `anon` and `authenticated` cannot execute it; `service_role` can. The 611 analytics rows observed before the change remain present—no purge was run.
- Migration 000009: the current read-only check finds no effective `anon` table/view privileges on the 35 public table/view objects checked. It also finds no `anon` EXECUTE privilege on 22 public functions. **Two existing public sequences still have direct `anon` SELECT/UPDATE/USAGE ACLs** (`growth_backup_runs_id_seq` and `growth_document_events_id_seq`); those are not future defaults and were not changed. Do not describe this as zero anon ACL rows across all public relations. Authenticated lifecycle reads and service-role analytics writes were reported available in the earlier post-migration checks; those application paths were not retested here.
- Migration 000010: for future PostgreSQL-owned public objects, `anon` table/sequence/function defaults and `authenticated` table/function defaults are revoked; `authenticated` retains default sequence `USAGE`, `SELECT`, and `UPDATE`. Existing object ACLs were not changed. The separate `supabase_admin` defaults remain as recorded below.
- C1: `growth_activity.actor_kind` is `NOT NULL DEFAULT 'user'`; `actor_id` is nullable; actor-shape and actor-kind constraints are validated; the actor FK remains validated, initially deferred, and `ON DELETE NO ACTION`. `growth_maintenance` exists as non-superuser, `NOINHERIT`, `NOCREATEDB`, `NOCREATEROLE`, `NOBYPASSRLS`, and `NOLOGIN`. It has scoped role-based access and no direct audit-ledger or `auth` access. `service_role` has zero table/column privileges on the four C1 tables.
- Earlier final catalog record: zero anon table grants/destructive table privileges, zero long-running active transactions, and 611 analytics rows unchanged at that recorded check. In the current read-only recheck, all seven effective `anon` table/view privileges were false across 35 objects and no anon function EXECUTE was found across 22 functions, but two sequences retain explicit anon SELECT/UPDATE/USAGE. The 611-row count and active-transaction result were not rechecked in this continuation; they are not presented as current measurements.

## Migration 000010 impact assessment

A fresh read-only production catalog query confirmed the actual post-migration ACLs:

- `authenticated` retains **71 direct ACL entries across 29 existing public relations**. Migration 000010 changed default privileges only; it did not revoke existing per-relation grants.
- No effective `anon` table privileges were found on the 35 checked public tables/views, and `has_table_privilege` finds **zero public tables/views with `DELETE`, `TRUNCATE`, `REFERENCES`, or `TRIGGER` for anon**. This check does not cover sequence ACLs: two existing public sequences retain direct `anon` `SELECT`/`UPDATE`/`USAGE` grants, as documented above.
- Future objects created by `postgres` no longer inherit table privileges for `authenticated`. The existing application relies on current explicit grants; future migrations that need authenticated access must add least-privilege table grants and RLS policies themselves. This is a compatibility/security-default change for future tables, not a revocation of current staff access.
- Future PostgreSQL-owned sequences still default to `USAGE`, `SELECT`, and `UPDATE` for `authenticated`; future PostgreSQL-owned functions do not default to `EXECUTE` for `authenticated`.
- The migration's earlier prose incorrectly said authenticated table defaults were untouched. That source comment has been corrected; executable migration SQL was not changed. No additional production migration or reapplication was performed to alter this behavior.

The impact found in the live catalog is therefore: **no existing authenticated grants were lost; future PostgreSQL-owned tables require explicit authenticated grants where needed.** Project service health is green, but this catalog check is not an end-to-end authenticated application smoke test.

## Tests run

- `npm run test:migrations`: all 24 repository migrations passed on a fresh database; security/RLS assertions passed.
- `npm run test:migration-atomicity`: 5/5 passed.
- `npm run test:migration-preflight`: passed; confirmed the purge hardening and anon grant-removal behavior on a production-shaped fixture.
- `npm run test:c1:applied-migration`: 40/40 passed against a temporary real PostgreSQL 17.12 server. Because the sandbox lacks PostgreSQL client executables, temporary `psql`/`createdb` wrappers used the Node `pg` wire client; the database server and migration execution were PostgreSQL 17.12. The temporary cluster was discarded, and the wrappers/package were kept outside the repository.
- Additional targeted checks passed: `verify:ledger-sql` (9/9), `test:ledger-integrity` (6/6), `test:default-privilege-owners` (4/4), `test:security-remediation` (15/15), `test:purge-hardening` (18/18), `test:anon-grant-guard` (11/11), `test:privilege-regression` (7/7), and `test:fixture-parity` (21/21 against its **2026-12-10 historical baseline**, not live production).
- Re-run after documentation/source-comment reconciliation: `test:migrations` (24/24), `test:authorization-register` (6/6), `test:default-privilege-owners` (4/4), `verify:extension-schema` (4/4), `test:fixture-parity` (21/21 against that archived baseline), `node --check scripts/db/fixture-parity.mjs`, and `git diff --check` all passed.

## Current incident investigation, ledger reconciliation, and support status

**All checks in this section were read-only. No production SQL, branch, ledger, schema, data, role,
or privilege change was attempted.** The exact branch failure remains unresolved; neither this
report nor the earlier root-cause assessment should describe it as cleared or definitively stale.

### 1. Verified platform facts versus diagnosis

A current `list_branches` and `get_branch_by_name` check return the default branch `main`, ID
`f4737ec7-8e51-473c-8774-30bc814038ae`, `is_default=true`, status `MIGRATIONS_FAILED`,
`created_at=updated_at=2026-11-23T19:20:55.619482+00:00`, `persistent=false`,
`with_data=false`, and `preview_project_status=ACTIVE_HEALTHY`. A current project-health check
reports the project and `auth`, `db`, `db_postgres_user`, `pooler`, `realtime`, `rest`,
`storage`, and `pg_bouncer` as `ACTIVE_HEALTHY`; the project is PostgreSQL 17.12. Realtime's
additional response fields say `db_connected=false`, `replication_connected=false`,
`connected_cluster=0`, and `region=us-east-1` although the project region is `eu-west-1`; those
fields have not been diagnosed and are reproduced in the support request.

A read-only `SELECT now()` returned `2026-12-20 13:54:46.161446+00` with `TimeZone=UTC`,
while this report/session date is 2026-12-06. The 11 newer ledger version strings begin
`20261220`. This chronology conflict is now explicit and must be reconciled by Supabase; the
connector did not timestamp the list/health responses, and `schema_migrations` has no
`applied_at` column.

These are **verified facts**, not a diagnosis. Healthy services do not clear or explain the
branch's separate `MIGRATIONS_FAILED` control-plane field. Equal creation/update timestamps do
not prove that the status is stale or tell us when/how the failed operation ran. The management
migration list and a separate read-only `SELECT` each return the same 28 version/name rows, but
neither exposes branch-build error detail. The available Supabase connector exposes branch
metadata, migration rows and health checks, but no branch replay/build log body or support-ticket
creation operation. Therefore the exact failed operation, migration, statement, error, and
whether this is stale versus active/recomputed remain **UNVERIFIED**. The newly verified SQL
body difference below is replay-fidelity evidence, not an established cause.

The 2026-12-12 document `deliverables/production-reconciliation-2026-12-12/07-migrations-failed-root-cause.md`
previously stated the replay-divergence explanation too strongly. Its “stale label” conclusion
is withdrawn as a diagnosis; it remains a historical assessment only. The branch logs or
Supabase Support must establish the cause.

### 2. Reconciliation of all 28 live ledger rows

The current API listing and a read-only query of `supabase_migrations.schema_migrations` each
return the same 28 version/name rows. Every row is mapped below. The five November Enquiries
entries are represented in the existing
`docs/production-reconciliation-2026-12-12/evidence/production-only-entries-2026-12-12.json`
artifact and have fresh raw SQL length/MD5 fingerprints in
`docs/production-migration-execution-2026-12-06/evidence/current-readonly-capture.json`; the
artifact's 2026-12-12 timestamp is later than this report's session date and is not used as a
current capture. The repository's `20261121000000_enquiries_baseline.sql` represents a net
schema for a fresh build, not those five historical ledger records and not a production repair
instruction.

The 12 pre-existing mapped rows have a fresh normalized hash comparison: 11 match repository
files, while `growthos_gmail_connection` differs by statement grouping (stored 2,791 chars,
repository 2,904 chars). A prior isolated catalog-equivalence test is recorded in the dated
archive, but was not repeated against production here. Of the 11 newer mapped rows, 10 match
and `20261220130230` differs by the missing `t.tgenabled IN ('O','A')` predicate documented in
the table. No migration was re-run for these comparisons. Fingerprints and method limitations
are preserved in the current read-only evidence JSON.

|   # | Live ledger version | Live ledger name                                | Repository lineage / reconciliation                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| --: | ------------------- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
|   1 | `20261121150119`    | `create_private_enquiries`                      | Production-only historical entry; original SQL in the evidence file. Net result is represented by the repo-only baseline, not a corresponding live migration file.                                                                                                                                                                                                                                                                                                                                    |
|   2 | `20261121174336`    | `enquiry_admin_and_metrics`                     | Production-only historical entry; evidence file plus loose `supabase/enquiry-admin.sql` / `supabase/enquiry-metrics.sql` sources; not a migration-chain file.                                                                                                                                                                                                                                                                                                                                         |
|   3 | `20261122135550`    | `enquiry_notification_diagnostics`              | Production-only historical entry; evidence file plus loose `supabase/enquiry-notification-detail.sql`; not a migration-chain file.                                                                                                                                                                                                                                                                                                                                                                    |
|   4 | `20261123055948`    | `enquiry_workflow_and_recycle_bin`              | Production-only historical entry; evidence file plus loose `supabase/enquiry-workflow.sql`; not a migration-chain file.                                                                                                                                                                                                                                                                                                                                                                               |
|   5 | `20261123060651`    | `enquiry_metrics_orders_months`                 | Production-only historical entry; evidence file plus loose `supabase/enquiry-metrics.sql`; not a migration-chain file.                                                                                                                                                                                                                                                                                                                                                                                |
|   6 | `20261123185421`    | `growthos_foundation`                           | `supabase/migrations/20261123000000_growthos_foundation.sql`; normalized SQL match, authored/ledger version drift.                                                                                                                                                                                                                                                                                                                                                                                    |
|   7 | `20261123185452`    | `growthos_intelligence`                         | `supabase/migrations/20261123010000_growthos_intelligence.sql`; normalized SQL match, authored/ledger version drift.                                                                                                                                                                                                                                                                                                                                                                                  |
|   8 | `20261123185503`    | `growthos_csv_import`                           | `supabase/migrations/20261123020000_growthos_csv_import.sql`; normalized SQL match, authored/ledger version drift.                                                                                                                                                                                                                                                                                                                                                                                    |
|   9 | `20261123185719`    | `growthos_function_privileges`                  | `supabase/migrations/20261123030000_growthos_function_privileges.sql`; normalized SQL match, authored/ledger version drift.                                                                                                                                                                                                                                                                                                                                                                           |
|  10 | `20261123190625`    | `growthos_restrict_service_role`                | `supabase/migrations/20261123040000_growthos_restrict_service_role.sql`; normalized SQL match, authored/ledger version drift.                                                                                                                                                                                                                                                                                                                                                                         |
|  11 | `20261123222646`    | `growthos_delete_prospect`                      | `supabase/migrations/20261123050000_growthos_delete_prospect.sql`; normalized SQL match, authored/ledger version drift.                                                                                                                                                                                                                                                                                                                                                                               |
|  12 | `20261128164319`    | `growthos_gmail_connection`                     | `supabase/migrations/20261128164319_growthos_gmail_connection.sql`; exact numeric version; stored/repository SQL differs in statement grouping. An archived isolated catalog-equivalence check was not repeated against production here.                                                                                                                                                                                                                                                              |
|  13 | `20261128182200`    | `growthos_hunter_discovery_limiter`             | `supabase/migrations/20261128182200_growthos_hunter_discovery_limiter.sql`; version and normalized SQL match.                                                                                                                                                                                                                                                                                                                                                                                         |
|  14 | `20261128184655`    | `growthos_hunter_contacts`                      | `supabase/migrations/20261128184655_growthos_hunter_contacts.sql`; version and normalized SQL match.                                                                                                                                                                                                                                                                                                                                                                                                  |
|  15 | `20261128194439`    | `growthos_campaigns`                            | `supabase/migrations/20261128090000_growthos_campaigns.sql`; normalized SQL match, authored/ledger version drift.                                                                                                                                                                                                                                                                                                                                                                                     |
|  16 | `20261130173227`    | `site_analytics`                                | `supabase/migrations/20261130000000_site_analytics.sql`; normalized SQL match, authored/ledger version drift.                                                                                                                                                                                                                                                                                                                                                                                         |
|  17 | `20261130173246`    | `growthos_lifecycle`                            | `supabase/migrations/20261130000001_growthos_lifecycle.sql`; normalized SQL match, authored/ledger version drift.                                                                                                                                                                                                                                                                                                                                                                                     |
|  18 | `20261220124909`    | `20261201000001_attribution_view_service_role`  | `supabase/migrations/20261201000001_attribution_view_service_role.sql`; current stored SQL matches after comment/transaction-wrapper normalization.                                                                                                                                                                                                                                                                                                                                                   |
|  19 | `20261220124951`    | `task_assignment_notifications`                 | `supabase/migrations/20261201000002_task_assignment_notifications.sql`; current stored SQL matches after normalization.                                                                                                                                                                                                                                                                                                                                                                               |
|  20 | `20261220125007`    | `document_management`                           | `supabase/migrations/20261201000003_document_management.sql`; current stored SQL matches after normalization.                                                                                                                                                                                                                                                                                                                                                                                         |
|  21 | `20261220125021`    | `growthos_lifecycle_owner_policies`             | `supabase/migrations/20261201000004_growthos_lifecycle_owner_policies.sql`; current stored SQL matches after normalization.                                                                                                                                                                                                                                                                                                                                                                           |
|  22 | `20261220130215`    | `20261201000005_backup_runs`                    | `supabase/migrations/20261201000005_backup_runs.sql`; current stored SQL matches after normalization.                                                                                                                                                                                                                                                                                                                                                                                                 |
|  23 | `20261220130230`    | `20261201000006_document_event_identity`        | `supabase/migrations/20261201000006_document_event_identity.sql`; **stored SQL differs** after normalization (5,646 chars / MD5 `e40639060e585baad2e3c886ede43946`; repository 5,676 chars / MD5 `cbdbe987a5f07568b37bff20f5473088`). The repository and intended live function include `t.tgenabled IN ('O','A')` in the second activity-trigger check; the stored SQL and current `pg_get_functiondef` omit it. Both triggers are currently enabled (`O`). Not established as branch-failure cause. |
|  24 | `20261220130253`    | `20261201000007_audit_event_integrity`          | `supabase/migrations/20261201000007_audit_event_integrity.sql`; current stored SQL matches after normalization.                                                                                                                                                                                                                                                                                                                                                                                       |
|  25 | `20261220130311`    | `20261201000008_site_analytics_purge_hardening` | `supabase/migrations/20261201000008_site_analytics_purge_hardening.sql`; current stored SQL matches after normalization.                                                                                                                                                                                                                                                                                                                                                                              |
|  26 | `20261220130325`    | `20261201000009_anon_privilege_hardening`       | `supabase/migrations/20261201000009_anon_privilege_hardening.sql`; current stored SQL matches after normalization.                                                                                                                                                                                                                                                                                                                                                                                    |
|  27 | `20261220130352`    | `20261201000010_default_privilege_hardening`    | `supabase/migrations/20261201000010_default_privilege_hardening.sql`; current stored SQL matches after normalization.                                                                                                                                                                                                                                                                                                                                                                                 |
|  28 | `20261220130436`    | `20261206000000_growthos_c1_actor_kind`         | `supabase/migrations/20261206000000_growthos_c1_actor_kind.sql`; current stored SQL matches after normalization.                                                                                                                                                                                                                                                                                                                                                                                      |

**Reconciliation result:** 28/28 live version/name rows are accounted for; 23 have repository
migration lineage and five are production-only historical Enquiries entries. This is a
lineage mapping, not a claim that all 23 stored SQL bodies are identical: the fresh comparison
finds 21 normalized text matches, one known Gmail statement-grouping difference, and one
`20261220130230` predicate difference. The current repository contains 24 SQL migration files:
those 23 mapped files plus the Enquiries baseline. The five old entries' original SQL is
preserved in the dated evidence artifact, and their current raw fingerprints are captured in
the current evidence JSON; the four loose source files are not safe to replay as migrations.
The baseline is a net-state build file, not a ledger reconciliation. Version drift or SQL
fingerprint differences are evidence to assess, not proof of the branch failure.

### 2.1 Stored SQL comment findings

A separate read-only query inspected comment lines in each stored `statements` array. It found
nine proposal/not-applied status comments in the stored SQL for migrations 000001–000009. The
repository source headers are now neutral provenance notes; an earlier working-copy draft had
added `Production status: APPLIED` headers, but those were removed because source comments are not
execution metadata. The stored markers were returned for ledger versions `20261220124909`,
`20261220124951`, `20261220125007`, `20261220125021`, `20261220130215`, `20261220130230`,
`20261220130253`, `20261220130311`, and `20261220130325`; exact comment text is preserved in the
current evidence JSON and in
`deliverables/production-reconciliation-2026-12-12/07-migrations-failed-root-cause.md`.

The stored `20261220130352` (000010) body did not have a leading proposed/not-applied status
marker in that query; it does contain a rollback-section comment saying “not applied; copy into
a new migration if a revert is ever required,” which describes the rollback SQL, not migration
status. The stored C1 body had no matching proposal/not-applied comment. These are comments,
not execution metadata. The successful authorized `create_migration` invocation records and
post-run catalog checks in the prior execution report support the applied state; current ledger
rows corroborate ledger presence, but do not provide independent `applied_at` timestamps.
Supabase should reconcile why the proposal comments remain in stored statements and confirm the
execution/audit timeline. The normalization used for the 21 SQL matches strips line comments,
so those text matches cannot resolve this provenance conflict. No stored comment or ledger row
was changed. Row-level findings and the read-only query result are recorded in
`docs/production-migration-execution-2026-12-06/evidence/current-readonly-capture.json`.

### 3. Complete read-only default-ACL inventory

A fresh query read **all 24 `pg_default_acl` rows across all schemas and creators**. The rows
cover eight creator/schema pairs—`postgres` in `public` and `storage`; `supabase_admin` in
`extensions`, `graphql`, `graphql_public`, `public`, and `realtime`; and `supabase_auth_admin`
in `auth`—with one row each for tables, sequences, and functions (24 total). There are no
explicit default-ACL rows for types or schemas. Non-public schema defaults were inspected but
not modified; in particular, the `storage` defaults are schema-scoped and are not described as
`public` defaults.

The complete inventory below has **24 rows**, one per creator/schema/object-class entry, returned by a fresh read-only query. The full row-level capture is preserved in `docs/production-migration-execution-2026-12-06/evidence/current-readonly-capture.json`.

|   # | Creator               | Schema           | Object class | Default ACL (`defaclacl`)                                                                                                                    |
| --: | --------------------- | ---------------- | ------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
|   1 | `postgres`            | `public`         | sequences    | `{postgres=rwU/postgres,authenticated=rwU/postgres,service_role=rwU/postgres}`                                                               |
|   2 | `postgres`            | `public`         | functions    | `{postgres=X/postgres,service_role=X/postgres}`                                                                                              |
|   3 | `postgres`            | `public`         | tables       | `{postgres=arwdDxtm/postgres,service_role=arwdDxtm/postgres}`                                                                                |
|   4 | `postgres`            | `storage`        | sequences    | `{postgres=rwU/postgres,anon=rwU/postgres,authenticated=rwU/postgres,service_role=rwU/postgres}`                                             |
|   5 | `postgres`            | `storage`        | functions    | `{postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}`                                                     |
|   6 | `postgres`            | `storage`        | tables       | `{postgres=arwdDxtm/postgres,anon=arwdDxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres}`                         |
|   7 | `supabase_admin`      | `extensions`     | sequences    | `{postgres=r*w*U*/supabase_admin}`                                                                                                           |
|   8 | `supabase_admin`      | `extensions`     | functions    | `{postgres=X*/supabase_admin}`                                                                                                               |
|   9 | `supabase_admin`      | `extensions`     | tables       | `{postgres=a*r*w*d*D*x*t*m*/supabase_admin}`                                                                                                 |
|  10 | `supabase_admin`      | `graphql`        | sequences    | `{postgres=rwU/supabase_admin,anon=rwU/supabase_admin,authenticated=rwU/supabase_admin,service_role=rwU/supabase_admin}`                     |
|  11 | `supabase_admin`      | `graphql`        | functions    | `{postgres=X/supabase_admin,anon=X/supabase_admin,authenticated=X/supabase_admin,service_role=X/supabase_admin}`                             |
|  12 | `supabase_admin`      | `graphql`        | tables       | `{postgres=arwdDxtm/supabase_admin,anon=arwdDxtm/supabase_admin,authenticated=arwdDxtm/supabase_admin,service_role=arwdDxtm/supabase_admin}` |
|  13 | `supabase_admin`      | `graphql_public` | sequences    | `{postgres=rwU/supabase_admin,anon=rwU/supabase_admin,authenticated=rwU/supabase_admin,service_role=rwU/supabase_admin}`                     |
|  14 | `supabase_admin`      | `graphql_public` | functions    | `{postgres=X/supabase_admin,anon=X/supabase_admin,authenticated=X/supabase_admin,service_role=X/supabase_admin}`                             |
|  15 | `supabase_admin`      | `graphql_public` | tables       | `{postgres=arwdDxtm/supabase_admin,anon=arwdDxtm/supabase_admin,authenticated=arwdDxtm/supabase_admin,service_role=arwdDxtm/supabase_admin}` |
|  16 | `supabase_admin`      | `public`         | sequences    | `{postgres=rwU/supabase_admin,anon=rwU/supabase_admin,authenticated=rwU/supabase_admin,service_role=rwU/supabase_admin}`                     |
|  17 | `supabase_admin`      | `public`         | functions    | `{postgres=X/supabase_admin,anon=X/supabase_admin,authenticated=X/supabase_admin,service_role=X/supabase_admin}`                             |
|  18 | `supabase_admin`      | `public`         | tables       | `{postgres=arwdDxtm/supabase_admin,anon=arwdDxtm/supabase_admin,authenticated=arwdDxtm/supabase_admin,service_role=arwdDxtm/supabase_admin}` |
|  19 | `supabase_admin`      | `realtime`       | sequences    | `{postgres=rwU/supabase_admin,dashboard_user=rwU/supabase_admin}`                                                                            |
|  20 | `supabase_admin`      | `realtime`       | functions    | `{postgres=X/supabase_admin,dashboard_user=X/supabase_admin}`                                                                                |
|  21 | `supabase_admin`      | `realtime`       | tables       | `{postgres=a*r*wdDxtm/supabase_admin,dashboard_user=arwdDxtm/supabase_admin}`                                                                |
|  22 | `supabase_auth_admin` | `auth`           | sequences    | `{postgres=rwU/supabase_auth_admin,dashboard_user=rwU/supabase_auth_admin}`                                                                  |
|  23 | `supabase_auth_admin` | `auth`           | functions    | `{postgres=X/supabase_auth_admin,dashboard_user=X/supabase_auth_admin}`                                                                      |
|  24 | `supabase_auth_admin` | `auth`           | tables       | `{postgres=arwdDxtm/supabase_auth_admin,dashboard_user=arwdDxtm/supabase_auth_admin}`                                                        |

On PostgreSQL 17, `arwdDxtm` includes `MAINTAIN` (`m`) as well as table DML, `TRUNCATE`,
`REFERENCES`, and `TRIGGER`; `rwU` means sequence `SELECT`, `UPDATE`, and `USAGE`; `X` is
function `EXECUTE`. An asterisk in the ACL grants the corresponding grant option. The
connected role is `postgres` (`NOSUPERUSER`, `CREATEROLE`, `BYPASSRLS=true`), it cannot
`SET ROLE supabase_admin` and is not a member of it; `supabase_admin` is a platform-managed
superuser with zero members. A fresh owner query found zero public relations and zero public
functions owned by `supabase_admin`.

The prior statement that there are no current `anon` ACL rows on any public relation was too
broad. The current recheck finds all seven effective `anon` table/view privileges false across
35 public table/view objects, and no `anon` EXECUTE on 22 public functions. A separate
column-level privilege check found zero of those relation objects with effective `anon`
`SELECT`, `INSERT`, `UPDATE`, or `REFERENCES`. **But two existing public sequences**
(`growth_backup_runs_id_seq` and `growth_document_events_id_seq`) have direct `anon`
SELECT/UPDATE/USAGE ACLs. Those direct sequence grants are separate from the `pg_default_acl`
rows and were not changed. Thus the `supabase_admin` condition in `public` remains an unresolved
**future-object default**, not a current grant on an object owned by `supabase_admin`; do not
conflate that latent risk with the two existing sequence grants. Migration 000010 hardened the
`postgres` defaults in `public`; it did not change the internal `supabase_admin` defaults. No
role escalation, ACL modification, grant, or revocation was attempted.

### 4. Official support channel and send status

The recipient `support@supabase.com` was verified in Supabase's official Dashboard support UI
source (`SupportFormDirectEmailInfo.tsx`) and official support policy (`support-policy/v1.mdx`):
[UI source](https://github.com/supabase/supabase/blob/0ceff90b31ed9aef92933a91308e8b682d2a36f9/apps/studio/components/interfaces/Support/SupportFormDirectEmailInfo.tsx),
[policy source](https://github.com/supabase/supabase/blob/0ceff90b31ed9aef92933a91308e8b682d2a36f9/apps/www/data/legal/support-policy/v1.mdx).
The policy says email is an official fallback when the dashboard/ticket form cannot be used and
must originate from a registered Supabase account email. It also limits technical support to
paid projects; this project's plan is not exposed in the connected project-details result, so
that eligibility is **not asserted**.

The earlier continuation updated the existing draft `r-100420450054183252` and scanned its
body for credentials; this continuation **only read its metadata**. The current Gmail metadata
still labels it `DRAFT`, addressed only to `support@supabase.com`, from
`kerifemdigitalventures@gmail.com`. It was not edited, deleted, or sent during this turn. The
current Supabase organization-member listing returns owner `femzykentltd@gmail.com`.

**Do not send the existing draft from the connected mailbox.** Supabase's official support
policy requires a registered-account sender for direct email, and the connected sender does not
match the registered owner. The current Supabase tool list has no support-ticket creation
operation. No ticket or delivery is claimed. A corrected, copy-ready escalation including the
current 28-row/24-row evidence and exact questions is in
`docs/supabase-support-escalation-2026-12-06.md`; submit it through the authenticated Dashboard
as the registered owner, or use the official email fallback only from `femzykentltd@gmail.com`.
Keep the existing draft preserved.

### 5. Data-preserving recovery plan and authorization boundaries

1. **Keep the current state frozen.** Do not reset/delete/recreate default `main`, push/replay
   migrations, run `migration repair`, modify the ledger, alter schema/data, change grants/RLS,
   or attempt role escalation. No such operation is authorized or needed to collect evidence.
2. **Obtain the missing evidence read-only.** A registered project owner should open the
   default branch's Supabase Dashboard **Branches → View logs** and capture the failed replay
   step and associated PostgreSQL error/log context. The control-plane timestamps alone cannot
   substitute for these logs.
3. **Ask Supabase Support to diagnose the status and supported procedure.** Require a specific
   answer about whether the status is stale versus still failing, what operation caused it,
   whether there is a supported control-plane re-evaluation/acknowledgement that preserves the
   default branch and production data, and whether Supabase must intervene. Separately ask
   whether any supported project-level/platform control exists for the `supabase_admin`
   defaults. No change to those internal defaults is to be attempted from SQL.
4. **Validate any proposed repository remedy away from production.** Preserve the 28-row
   ledger as observed; build the current migration set in a disposable local database and
   compare its schema/ACL result with the independently captured production catalog. Do not
   replay the five historical Enquiries bodies or apply the repo-only baseline to production.
   The existing `npm run test:migrations` and historical ledger tests are local/historical
   evidence, not proof of live branch recovery.
5. **Gate any production write separately.** If Support recommends a database or branch
   operation, obtain explicit owner authorization for that exact action, confirm an
   independently verified backup/restore path before any destructive or irreversible step,
   review it against the constraints above, and test the supported procedure on a disposable
   environment first. Backup creation, branch reset/recreation, ledger repair, and production
   migration push/execution remain blocked unless separately authorized.
6. **Verify independently after any authorized fix.** Re-read the branch status and branch
   logs, project and all four service health results, the full migration ledger, the relevant
   ACL/ownership inventory, and application/data invariants. Do not mark either issue resolved
   until the platform state and database state independently support that conclusion.

### 6. Local validation during this investigation

- `npm run test:migrations`: all 24 repository migrations applied in a fresh isolated database; 24/24 passed.
- `npm run test:default-privilege-owners`: 4/4 passed.
- `npm run verify:extension-schema`: 4/4 passed across 24 migration files.
- `npm run test:authorization-register`: 6/6 passed.
- `npm run verify:ledger-sql`: previously passed 9/9 against the repository's captured 12-row SQL artifact; it has no live-production access. That artifact is stamped 2026-12-12, after the 2026-12-06 report/session date, so the result is a static artifact/repository check, not date-validated production evidence. The archived Gmail catalog-equivalence test was not repeated against production.
- A separate current read-only `SELECT` fingerprint comparison covered the 12 earlier mapped ledger rows and 11 newer rows: 21 normalized SQL matches, one Gmail statement-grouping difference, and one `20261220130230` difference in the `t.tgenabled IN ('O','A')` check. The latter is confirmed in the current live function definition; exact fingerprints and caveats are in the evidence JSON.
- `npm run test:fixture-parity`: a previously recorded 21/21 result references `production-baseline-2026-12-10.json`; it is an isolated archived-fixture check, not a live-production comparison, and its date is later than this report/session date.
- **Final closeout rerun:** `node --check scripts/db/fixture-parity.mjs`, `git diff --check`, JSON/table reconciliation assertions (28 ledger rows, 24 ACL rows, nine stored status comments, two direct anon sequence grants, draft `DRAFT`/no ticket), all seven preserved GitHub-evidence hashes, and the recovery-snapshot hashes passed. The migration diff audit found changes in 11 files, all SQL comments; no executable SQL changed.
- **Build/test results on the closeout worktree:** `test:migrations` 24/24; `test:fixture-parity` 21/21 against the historical 2026-12-10 baseline; `verify:ledger-sql` 9/9 (static artifact check); `test:authorization-register` 6/6; `test:default-privilege-owners` 4/4; `verify:extension-schema` 4/4; `typecheck` and `build` passed. `lint` exited 0 with one existing unused-eslint-disable warning.
- `npm run format:check` exited 1 with formatting warnings for four historical Markdown files and three raw GitHub review-array JSON files. The new closeout report/support documents and capture JSON pass; the raw arrays retain the exact checksummed response bytes. No broad reformat was applied solely to clear these warnings.

These are repository/isolated-test results only; they do not re-evaluate the Supabase branch status or constitute a production database verification.

### 7. Other still-blocked work

At this report's stated 2026-12-06 cutoff, enabling the `growth_maintenance` login or creating its
credential, provisioning a hosted disposable project, taking an off-site backup, rotating keys,
merging/releasing/deploying PR #37, and running `supabase/staged/manager_access.sql` remained
unapproved/out of scope; no such operation was performed during that cutoff investigation. The
separately captured GitHub REST responses carry 2026-12-20 Date headers and report PR #37 and PR #52
as merged with the exact UTC timestamps in the preceding section. Those later-dated API observations
conflict with the report/session date and do not establish owner authorization. No production action
was performed in this repository closeout.

### 8. Current-session closeout and independent incident status

- **INC-DB-BRANCH — `main` / `MIGRATIONS_FAILED`: UNRESOLVED.** Exact failure and stale-versus-active state remain unverified because replay logs are unavailable. No health result clears this status.
- **INC-DB-ACL — `supabase_admin` defaults: UNRESOLVED.** Public defaults still include anon/authenticated grants for future admin-created objects. No current public object is owned by `supabase_admin`; that narrows the present evidence but does not resolve the latent future-object risk.
- **Related replay-fidelity finding, not a root-cause claim:** live stored SQL version `20261220130230` and `pg_get_functiondef` omit one `tgenabled` predicate present in the repository source. Both triggers currently report enabled. This is not established as the branch failure cause; any production forward correction needs separate owner approval.
- **Additional current ACL fact:** anon retains direct SELECT/UPDATE/USAGE on two existing public sequences. This is separate from the 24 future defaults; no ACL changed.
- **Chronology inconsistency:** session/report date 2026-12-06 conflicts with sandbox/database clock 2026-12-20 and date-coded ledger entries. Supabase must confirm the authoritative timeline before the report's earlier dated records are treated as contemporaneous.
- Current complete evidence is in `docs/production-migration-execution-2026-12-06/evidence/current-readonly-capture.json`. The corrected copy-ready support request is `docs/supabase-support-escalation-2026-12-06.md`; the conditional post-support plan is `docs/supabase-post-support-remediation-plan-2026-12-06.md`.
- The existing Gmail draft remains DRAFT and was not edited/deleted/sent in this continuation. No support case/reference was received. Use the registered owner account for submission; do not send from `kerifemdigitalventures@gmail.com`.
- No production change was made. All available safe checks performed in this continuation were branch/project/service metadata reads or `SELECT` catalog/ledger/function queries. The exact failed-branch logs and any platform-side control remain outside the available access and require Supabase or the registered owner.
