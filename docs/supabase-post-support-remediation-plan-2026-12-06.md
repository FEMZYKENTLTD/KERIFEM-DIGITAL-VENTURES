# Supabase post-support remediation plan — production investigation

**Status:** planning only. The registered Owner submitted a request through the Supabase Dashboard, and Supabase acknowledged it as ticket **SU-608022**. The acknowledgment says Free-plan support has no guaranteed response time; it is a receipt only, not a technical diagnosis or remediation recommendation. No substantive response has arrived, and no production recovery has been approved or executed. Keep the two core incidents independent:

- **INC-DB-BRANCH:** default branch `main` remains `MIGRATIONS_FAILED`. Owner-supplied Dashboard logs from the two latest runs end with `Remote migration versions not found in local migrations directory.` The failure is active at the migration-history validation stage, not merely a status label; no SQL statement/SQLSTATE appears in the supplied excerpt. A read-only comparison finds 25 of 28 remote ledger version IDs absent as exact filename prefixes in the `origin/main` snapshot `2a02b41fb539ea7428c62b94de69b8a145896637` (the run log does not include the resolved commit SHA). Root cause is strongly indicated as migration-history/version divergence; exact run SHA, remote missing-version set, and Supabase-supported reconciliation remain to be confirmed. No production write has been made.
- **INC-DB-ACL:** `supabase_admin` future-object defaults remain present; unresolved latent future-object risk.

Related evidence is tracked separately so it is not misrepresented as either root cause: (a) a stored SQL/live-function discrepancy for migration `20261220130230`; (b) proposal-stage comments embedded in nine stored migration statements, which are not execution metadata (repository source comments are now neutral); (c) current `anon` grants on two existing public sequences; and (d) a system/database clock chronology discrepancy.

**Standing guardrail:** no reset/recreate/delete of default `main`; no migration push/replay/repair; no ledger edit; no DDL/DML/ACL change; no role escalation; no production probe that creates objects; no platform change. Any such action requires the owner's separate, explicit approval for the exact action after Support supplies a supported procedure.

## 1. INC-DB-BRANCH — `main` / `MIGRATIONS_FAILED`

### Evidence Supabase must provide

- The resolved Git commit SHA, job/run ID, trigger, UTC start/end timestamps, and branch-status audit events for the Owner-supplied failed runs. The displayed log names `git_ref=main` but does not include the resolved SHA.
- The exact remote migration versions the runner could not find locally, whether the check is a strict 14-digit version-prefix comparison, and whether it uses any supported alias/name mapping. A read-only comparison against `origin/main` at `2a02b41fb539ea7428c62b94de69b8a145896637` found 25/28 version IDs absent as exact filename prefixes; verify against the actual cloned commit.
- The complete log for each run and confirmation that the error `Remote migration versions not found in local migrations directory` occurs before applying any migration SQL; state whether these failed attempts changed production schema, data, or ledger rows.
- Confirmation that the failures refer to default branch UUID `f4737ec7-8e51-473c-8774-30bc814038ae`, and the service-side reason for listing one skipped and two pending steps.
- Provider-side application/creation timestamps and authoritative clock basis. The DB query returned `2026-12-20 13:54:46 UTC`, while this incident report is dated `2026-12-06`; the version strings for 11 rows begin `20261220`. Do not infer event timing from these values without Supabase confirmation.
- Explicit statement of any data, schema, branch-resource, or ledger effects of each proposed recovery action. In particular, whether `with_data=false` has any bearing on the production database contents (we do not assume that it means production has no data).

### Exact diagnosis required

The supplied latest logs already identify a reproducible migration-history validation failure: `Remote migration versions not found in local migrations directory`. The version comparison is consistent with that message: 25 of 28 remote version IDs have no exact matching local filename prefix in the current `origin/main` snapshot. Confirm the exact missing set against the resolved commit actually cloned by Supabase and identify the creation path for each mismatch (five historical Enquiries rows, local/remote version mismatches, and generated `create_migration` versions). The log shows no failing SQL statement or PostgreSQL SQLSTATE. Healthy service statuses and unchanged branch metadata do not clear the failure. The prior migration `20261220130230` stored/live-function discrepancy may be a separate replay-fidelity issue; do not attribute it as the cause unless the full run log establishes that connection.

### Supported remediation options

1. **If Supabase confirms stale metadata:** use a documented provider-side status refresh/reconciliation that preserves the existing default branch UUID, production schema/data, and all 28 ledger rows. If no such operation exists, leave the status open; do not substitute a reset, branch recreation, or ledger repair.
2. **For the logged migration-history mismatch:** request Supabase's supported way to reconcile repository history with the existing 28-row production ledger. Do not add empty placeholder migrations, blindly copy/rename source files, replay existing SQL, or edit/repair the production ledger to silence the check. If Support recommends a repository-only history correction, first reconstruct and verify each exact executed body from provider records, map it to the recorded version, and prove on a disposable branch that existing migrations are not re-executed and new pending migrations still run correctly. Preserve the production branch UUID, schema/data, and all ledger rows.
3. **If Support proposes any production replay, ledger edit, reset/recreate, push, or data/schema operation:** stop and return the proposal for separate owner approval. This plan does not authorize it.

### Preconditions and rollback requirements

- Preserve and export the support-provided logs, the 28-row ledger manifest, branch metadata, and current schema/ACL evidence before any permitted change.
- Require Support to name a supported rollback/reversal path and to state whether the operation can touch production data or ledger metadata.
- For any operation that could affect database content or metadata, require an independently verified backup and tested restore path for PostgreSQL 17 before approval. A branch/status-only metadata action still requires Support to confirm it cannot change the default database or ledger.
- Require a disposable-environment reproduction of any SQL replay or repository correction. No speculative repair is acceptable.

### Post-remediation verification criteria

- Re-read branch `main` and confirm the same UUID remains the default. If status is corrected, it is no longer `MIGRATIONS_FAILED`; obtain the provider event/log proving how it changed.
- Confirm project and service health; explicitly review Realtime's `db_connected`, `replication_connected`, cluster, and region fields rather than relying only on the top-level `ACTIVE_HEALTHY` label.
- Re-read the ledger and confirm all 28 pre-existing version/name/body fingerprints remain unchanged unless an exactly approved forward migration adds a new row.
- Re-check agreed schema, object ownership, ACLs, and application/data invariants. Keep the incident open until the platform cause and post-state are independently evidenced.

### Requires separate owner approval

Any production migration, replay, push, `migration repair`, ledger edit, default-branch reset/recreation/deletion, project/branch resource creation, data movement, DDL/DML/ACL change, backup operation that writes to a destination, or platform action whose effects are not metadata-only.

## 2. INC-DB-ACL — `supabase_admin` future-object defaults

### Evidence Supabase must provide

- Written confirmation of the meaning and intended scope of each `supabase_admin` default ACL row in the 24-row inventory, including why `anon` and `authenticated` are grantees for future objects in `public`, `graphql`, and `graphql_public`.
- Which Supabase control-plane operations, extension processes, or platform jobs can create public-schema tables, sequences, or functions as `supabase_admin`; whether application-owned objects can be created under that owner in this project.
- Whether the role/defaults are platform-mandated, whether a supported per-project or provider-managed restriction exists, and whether Support can perform it. If no supported mechanism exists, state that explicitly and provide the documented compensating controls and limitations.
- Whether changing defaults would affect future objects only or also existing objects; list any platform services/extensions that depend on the current values.
- Separate confirmation about the two current existing-sequence grants to `anon`, since those are not default ACL rows.

### Exact diagnosis required

Confirm that the currently captured `supabase_admin/public` grants are future-object defaults, identify the actor paths that could exercise them, and state the actual object/API access implications (including RLS and role-access boundaries) without treating the absence of current `supabase_admin`-owned public objects as resolution. The current connected role is `postgres`, not superuser, and cannot `SET ROLE supabase_admin`; no member of `supabase_admin` was found. Do not recommend role escalation or a guessed `ALTER DEFAULT PRIVILEGES` command.

### Supported remediation options

1. **If Supabase offers a supported platform/project control:** provide the exact scope and a vendor-backed procedure to restrict future `anon`/`authenticated` defaults for the affected object classes/schemas while retaining required platform/service access. The procedure must preserve required owners, service roles, and non-public extension behavior.
2. **If only object-creation policy is supported:** document which platform-created objects may target `public`, how to ensure extensions use an explicit supported schema, and what controls prevent application objects from being owned by `supabase_admin`. Do not claim this eliminates risk until the creator paths are confirmed.
3. **If no supported change exists:** record the residual as unresolved latent future-object risk, document compensating controls and an owner-approved acceptance decision if desired. Do not claim the risk is nil or that the defaults are resolved.

### Preconditions and rollback requirements

- Preserve the exact 24-row `pg_default_acl` snapshot, role membership/capability results, current object ownership, current public table/function/sequence ACL findings, and affected application paths.
- Test any proposed default-ACL adjustment on a disposable PostgreSQL 17/Supabase-compatible environment that can accurately model the platform-managed creator role. If that role cannot be modeled, require Support's own controlled test and evidence.
- Before a production default change, require the provider to identify whether it affects future objects only, any existing-object side effects, the exact previous ACL values, and an explicit supported rollback to those values. If existing object ACLs or data could be affected, require an independently verified backup/restore path and schema/ACL snapshot.
- No production test object or role escalation is permitted under this plan.

### Post-remediation verification criteria

- Query all of `pg_default_acl` again and reconcile the same 24 scopes; confirm the approved future ACLs, creator roles, grant options, and unchanged platform-required rows.
- In a disposable test, create representative table/sequence/function objects as the relevant supported owner and verify effective ACLs and API/RLS behavior. Do not create production test objects without separate approval.
- Confirm existing public object ACLs/ownership are unchanged unless a separate approved action says otherwise; run agreed application checks and re-read service health.
- Mark resolved only after the vendor procedure is completed and a fresh independent catalog query proves the intended defaults. If Support confirms no supported alteration, keep INC-DB-ACL unresolved or record a separate owner risk-acceptance decision; do not call it fixed.

### Requires separate owner approval

Any provider-side change to platform defaults, any SQL/ACL change, any migration to alter grants, any production-created test object, any role/membership change, or explicit acceptance of residual risk.

## 3. Related evidence — stored SQL comments and repository-source provenance

This is a migration-provenance conflict, **not proof that the migrations were or were not applied**.

### Evidence Supabase must provide

- The create/execute event IDs, UTC timestamps, migration name/version, executed SQL/checksum, transaction outcome, and ledger-write event for the authorized `create_migration` calls covering 000001–000009.
- An explanation for why the stored statement arrays retain “PROPOSED — NOT APPLIED” / “Proposed for owner review only” comments, and confirmation that these comments are not execution metadata. Repository source comments are now neutral; authorization records, catalog checks, and ledger rows are separate evidence.
- Confirmation that the `20261220130352` comment “not applied; copy into a new migration if a revert is ever required” is inside the rollback section and refers to rollback SQL, and that the C1 statement contains no proposal-only status marker.
- Provider-side audit timestamps consistent with the current database clock and the incident/session date; `schema_migrations` exposes no `applied_at` field.

### Diagnosis and safe interpretation

The stored `statements` comments are SQL comments, not status columns or execution audit events. The current 28-row ledger establishes that those rows are recorded, while the prior successful authorized `create_migration` invocations and post-run catalog checks support the applied-state record. The present read-only catalog shows the expected objects/ACL outcomes. The nine stored comments remain a provenance question, but neither comment text nor the migration-list row alone resolves the original execution event or its exact time. The SQL normalizer strips line comments; its 21 matching body comparisons therefore do not compare or resolve these status markers.

### Supported action, preconditions, rollback, and verification

- **Now:** make no production change. Preserve raw stored statement fingerprints, the exact comment-line query result, repository file hashes, authorized execution records, catalog checks, and the chronology caveat. Ask Supabase to reconcile via run/audit evidence.
- **If Support confirms stale proposal comments were preserved in the submitted SQL:** document that explanation and the event IDs/timestamps; no database correction is needed solely to change comments. Keep repository-source comments neutral; update the provenance note only if the confirmed audit record supports a narrower statement.
- **If Support cannot produce authoritative execution evidence:** leave the provenance chronology explicitly unresolved; do not convert comment text into an application-state claim and do not mark the entries unapplied based only on it. No migration repair, replay, or ledger edit is a supported substitute.
- **Rollback:** no database rollback is applicable to reading/auditing comments. Any proposal to change a stored statement, repair the ledger, or re-run SQL is outside this plan and prohibited without a new support-backed procedure and separate exact owner approval; any data-affecting operation also requires verified backup/restore prerequisites.
- **Independent verification:** compare the provider's audit/run records, stored statement arrays, current repository files, the 28-row ledger manifest, and live catalog/function definitions. Record which parts prove ledger presence, successful execution, body content, and timestamp separately. Confirm no ledger row or production object changed during the evidence review.

### Requires separate owner approval

Any repository change that revises the recorded application status, any migration rerun/replay, ledger repair/edit, stored statement change, or production database/branch action. Do not use comments alone to initiate any of those actions.

## 4. Related evidence — stored SQL / live function discrepancy

This is verified replay-fidelity evidence, **not a proven cause of INC-DB-BRANCH** and not an authorization to change production.

- **Evidence Supabase must provide:** confirm the exact `schema_migrations.statements` body for `20261220130230`, the audit event showing when it ran, and whether subsequent platform/repository updates changed `growth_document_audit_ready()`.
- **Diagnosis required:** determine whether the source file's second `t.tgenabled IN ('O','A')` check was intentionally added after the stored body, and whether any branch replay difference results. The current live function omits that predicate, while both relevant triggers currently report enabled (`O`).
- **Supported option:** if Support and the owner agree the gate should fail closed on a disabled activity trigger, propose a new forward-only migration using the current intended function body; do not rewrite or repair the old ledger entry. If Support determines the predicate is unnecessary, document the reason and update the repository source only after owner review.
- **Preconditions/rollback:** review the exact diff; test on local/disposable PG17, including disabled-trigger negative cases; provide a transaction-safe rollback to the exact current function definition. Confirm the forward migration's ledger and deployment effects.
- **Verification:** compare live `pg_get_functiondef` to the approved source; test both triggers enabled and disabled off-production; verify no table/data/ACL changes; if production deployment is separately approved, confirm the new migration row and independent function definition afterward.
- **Separate approval required:** any source change that affects release history, any new production migration/DDL, any ledger action, or any branch replay.

## 5. Related evidence — `anon` grants on two existing public sequences

These sequence ACLs are separate from the future-object defaults and are not being treated as a third proven incident or as a `supabase_admin` effect.

- **Evidence Supabase must provide:** confirm why `anon` has `SELECT`, `UPDATE`, and `USAGE` on `growth_backup_runs_id_seq` and `growth_document_events_id_seq`; identify any PostgREST/application operation requiring those rights.
- **Diagnosis required:** establish whether the grants are intended residue from a previous default or explicit grant, what a caller can do with them in this project's API context, and whether removing them has compatibility impact.
- **Supported option:** keep unchanged if required, or use a new least-privilege forward migration to revoke the exact direct sequence grants if Support confirms they are unnecessary. Do not alter defaults to try to remove existing grants.
- **Preconditions/rollback:** inspect the owning tables, identity/sequence usage and application paths on a disposable environment; record exact ACLs and the exact inverse grant. No production change until the user approves it.
- **Verification:** `has_sequence_privilege('anon', ..., 'SELECT'/'UPDATE'/'USAGE')` matches the approved state; authenticated/service-role insertion/ID generation still works; no sequence/table data is lost; service health and application checks pass.
- **Separate approval required:** any production sequence ACL change or application change.

## 6. Cross-cutting time/status and submission controls

- Preserve the raw outputs and ask Support to reconcile the database clock, workspace/session date, branch metadata, and version-coded migration chronology before relying on event timestamps.
- Keep branch and default-ACL incidents independent in the ticket and in closure notes. Healthy services are not closure evidence for either.
- The request submitted through the authenticated Supabase Dashboard is acknowledged as ticket `SU-608022`. Do not submit a duplicate or send the existing Gmail draft from `kerifemdigitalventures@gmail.com`. The acknowledgment is not a technical response; await guidance on the ticket and keep production changes on hold.
- The owner must approve each exact production action, not a broad recovery program. If the supported answer is “no safe platform action,” leave the corresponding issue open and record that result; do not improvise SQL or mark it resolved.
