# `MIGRATIONS_FAILED` — archived hypothesis; current diagnosis unresolved

> **Current status:** Supabase still reports default branch `main`, UUID
> `f4737ec7-8e51-473c-8774-30bc814038ae`, as `MIGRATIONS_FAILED`. The cause and whether the
> status is stale or active/reproducible remain **UNVERIFIED**. Healthy project/service results
> do not clear this branch status. Available management tools do not expose the replay/build-log
> body. Do not use this historical file as a diagnosis, recovery procedure, or authorization.
>
> **Chronology:** this archived artifact is stored under a `2026-12-12` path while the current
> report/session is dated `2026-12-06`; a read-only database clock query returned
> `2026-12-20 13:54:46.161446+00` (UTC). The chronology is unresolved. Current evidence and the
> copy-ready support request are in `docs/production-migration-execution-2026-12-06.md` and
> `docs/supabase-support-escalation-2026-12-06.md`; the conditional plan is
> `docs/supabase-post-support-remediation-plan-2026-12-06.md`.

**No production reset, migration replay/push/repair, ledger edit, DDL/DML, ACL change, or other
production change was performed in the read-only continuation.** No Support case is claimed open.

## Current evidence, not diagnosis

- The branch API returns `main` as the default branch, `MIGRATIONS_FAILED`, with
  `created_at=updated_at=2026-11-23T19:20:55.619482+00:00`; equal timestamps do **not** establish
  when the failure occurred or whether it remains active.
- Project and listed services report `ACTIVE_HEALTHY`. Those statuses do not explain or resolve
  the branch result. Realtime's auxiliary connection/region fields remain unverified.
- The migration-list endpoint and read-only `supabase_migrations.schema_migrations` query each
  return 28 rows. The current read-only reconciliation maps five historical Enquiries rows and
  23 repository-mapped rows. Of those 23 stored bodies, 21 normalized text comparisons match,
  one Gmail body differs by statement grouping (the earlier catalog-equivalence claim was not
  repeated against production), and `20261220130230` differs by the missing trigger-enabled
  predicate documented in the current report. These differences are replay-fidelity evidence,
  **not a proven branch-failure cause**.
- No available connector result exposed the failing replay statement, SQLSTATE/error, job ID,
  or branch audit history. The exact failed operation and stale-versus-active state therefore
  remain unknown. No root-cause ranking is supported by the available evidence.
- Database version strings and timestamps need provider-side chronology confirmation. The
  migration table has no `applied_at` column; do not infer execution time from generated version
  strings, branch timestamps, repository headers, or archived report dates.

## Stored SQL status comments and repository-source provenance

A fresh read-only query inspected comment lines inside the stored `statements` arrays. It
returned nine stored SQL comments that say “PROPOSED — NOT APPLIED” or “Proposed for owner
review only.” The earlier draft of this repository reconciliation had added comment-only
`Production status: APPLIED` headers; those status claims have been replaced with neutral source-
provenance notes because SQL comments do not establish execution state. C1's source header is also
neutral. The exact stored comments remain evidence of what was captured, not proof of application
or non-application:

| Stored ledger version | Repository migration                                   | Stored statement comment                                                          |
| --------------------- | ------------------------------------------------------ | --------------------------------------------------------------------------------- |
| `20261220124909`      | `20261201000001_attribution_view_service_role.sql`     | `PROPOSED — NOT APPLIED. Owner approval required (PR #35 review).`                |
| `20261220124951`      | `20261201000002_task_assignment_notifications.sql`     | `PROPOSED — NOT APPLIED. Owner approval required (PR #35 review).`                |
| `20261220125007`      | `20261201000003_document_management.sql`               | `PROPOSED — NOT APPLIED. Owner approval required (PR #35 review).`                |
| `20261220125021`      | `20261201000004_growthos_lifecycle_owner_policies.sql` | `PROPOSED — NOT APPLIED. Owner approval required (PR #35 review).`                |
| `20261220130215`      | `20261201000005_backup_runs.sql`                       | `2026-12-01 (PROPOSED — NOT APPLIED. Apply only after owner approval.)`           |
| `20261220130230`      | `20261201000006_document_event_identity.sql`           | `Proposed for owner review only. Requires 000003; do not apply to production`     |
| `20261220130253`      | `20261201000007_audit_event_integrity.sql`             | `PROPOSED — NOT APPLIED. Owner approval required. Requires 20261201000002/03/04.` |
| `20261220130311`      | `20261201000008_site_analytics_purge_hardening.sql`    | `PROPOSED — NOT APPLIED. Owner approval required before production execution.`    |
| `20261220130325`      | `20261201000009_anon_privilege_hardening.sql`          | `PROPOSED — NOT APPLIED. Owner approval required before production execution.`    |

Two nearby comments are not application-status evidence: the stored `20261220130352`
(`20261201000010_default_privilege_hardening`) statement has a rollback-section comment
“not applied; copy into a new migration if a revert is ever required,” which describes the
rollback SQL, not the migration's status; the stored C1 statement had no matching proposal/not-
applied comment in this scan.

**Resolution of the apparent conflict:** SQL comments are not execution metadata. They neither
prove that a migration was applied nor prove that it was not. Prior authorized Supabase
`create_migration` invocations are recorded as successful, and the earlier execution report
records post-run live catalog checks; the present ledger and catalog evidence corroborate the
recorded application state. The current 28 ledger rows alone establish ledger presence, not an
independently timestamped execution event. Supabase must reconcile the stored comments with its
migration/run audit and authoritative timestamps. The text normalizer used for the 21 SQL
matches strips line comments, so those normalized matches do **not** resolve this provenance
conflict. No stored comment was edited, and no ledger row was changed or repaired.

## Historical conclusions explicitly withdrawn

The earlier version of this report advanced a stale-label/replay-divergence explanation as
root cause. That diagnosis is withdrawn. In particular, do not rely on its statements that:

- unchanged branch timestamps prove the status was not recomputed or prove it is stale;
- repository/production divergence or the five historical Enquiries rows caused this branch
  status;
- later migration entries establish the branch pipeline is no longer failing;
- ten migrations remain unapplied, their objects are absent, or partial application did not
  occur; those were older 17-row-snapshot claims and are superseded by the current 28-row ledger
  and live relation checks;
- the previous recovery table's suggested branch recreation, migration repair, or migration
  reconciliation is a current or approved procedure.

The older report's 17-row ledger, ten-unapplied count, “no trace” object table, and related
2026-12-12 probe claims are historical artifacts, not current evidence. For current counts,
row-level fingerprints, normalization method, ACL inventory, and limitations, use the current
read-only capture JSON referenced above.

## Required next evidence and guardrails

Ask the registered organization owner to submit the prepared escalation through the
authenticated Supabase Dashboard. Request the replay/build job ID, exact failing step and SQL
error, branch-status audit history, the provider's migration execution/audit events (including
how the stored proposal comments were retained), authoritative UTC timestamps, and a supported
non-destructive status diagnosis. Preserve the existing unsent Gmail draft; submit only from the
registered account as instructed in the escalation document.

Keep production frozen. No reset/recreation, migration push/replay/repair, ledger manipulation,
DDL/DML, ACL change, role escalation, speculative repair, or other production write is
authorized by this historical report. Any proposed production action requires Supabase-supported
guidance, verified backup/restore prerequisites where applicable, independent post-change
verification, and separate explicit owner approval for the exact action.
