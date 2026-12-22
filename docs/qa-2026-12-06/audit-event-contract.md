# GrowthOS audit event contract

Status: the owner instruction recorded 2026-12-06 authorized D1 and D8. Earlier successful
`create_migration` records, current ledger rows (`20261220130230` and `20261220130253`), and
post-run catalog checks support application of migrations `20261201000006` and `20261201000007`.
The ledger has no `applied_at`, so exact execution chronology is unverified. Local behavior and
mock-based application tests remain distinct from hosted JWT/session integration. The current
production application-release status was not checked. See
`docs/production-migration-execution-2026-12-06.md`.

## Trusted actor identity

Every audit row is written by a `security definer` database trigger that runs
inside the same statement as the business change. The actor is always
`auth.uid()` evaluated by the database for the current request; there is no
actor parameter, no client-supplied field and no callable "log an event" RPC
anywhere in the schema.

Both audit trigger functions:

- run with `set search_path = ''` (all object references are schema-qualified),
- are owned by the migration/table owner, not by an application role,
- are revoked from `public`, `anon`, `authenticated` and `service_role`, so they
  can only run as triggers,
- refuse to run when `auth.uid()` is null or `growth_is_owner()` is false
  (`42501`), which also covers privileged sessions (restore, psql, service key)
  that carry no end-user session,
- insert into `growth_activity` in the same transaction, so a failed audit insert
  fails the business statement instead of silently succeeding.

`authenticated` holds no `INSERT`/`UPDATE`/`DELETE`/`TRUNCATE` privilege on
`growth_activity` or its sequence, and RLS exposes only owner `SELECT`.

## Event contract

Subject = the record the event is about. All audit rows live in
`growth_activity(prospect_id, actor_id, event, detail, created_at)`.

| #   | Event                                                                   | Emitted by                               | Subject                         | Trigger timing                                                                       | Actor        | Failure behaviour         |
| --- | ----------------------------------------------------------------------- | ---------------------------------------- | ------------------------------- | ------------------------------------------------------------------------------------ | ------------ | ------------------------- |
| 1   | `created`, `updated`, `stage_changed`                                   | `growth_prospect_audit`                  | prospect                        | AFTER INSERT/UPDATE `growth_prospects`                                               | `auth.uid()` | statement fails           |
| 2   | `research_added`                                                        | `growth_evidence_audit`                  | prospect                        | AFTER INSERT `growth_evidence`                                                       | `auth.uid()` | statement fails           |
| 3   | `task_created`, `task_updated`                                          | `growth_tasks_audit`                     | prospect                        | AFTER INSERT/UPDATE `growth_tasks`                                                   | `auth.uid()` | statement fails           |
| 4   | `task_assigned`                                                         | `growth_task_assignment_audit`           | prospect                        | AFTER UPDATE OF `assignee` `growth_tasks`, only when the assignee actually changed   | `auth.uid()` | statement fails           |
| 5   | `crm_contact_added`                                                     | `growth_contacts_audit`                  | prospect                        | AFTER INSERT `growth_contacts`                                                       | `auth.uid()` | statement fails           |
| 6   | `crm_communication`                                                     | `growth_communications_audit`            | prospect                        | AFTER INSERT `growth_communications`                                                 | `auth.uid()` | statement fails           |
| 7   | `crm_note_added`                                                        | `growth_notes_audit`                     | prospect                        | AFTER INSERT `growth_notes`                                                          | `auth.uid()` | statement fails           |
| 8   | `crm_opportunity_created`, `crm_opportunity_stage`                      | `growth_opportunities_audit`             | prospect                        | AFTER INSERT, AFTER UPDATE OF `stage` (stage only when changed)                      | `auth.uid()` | statement fails           |
| 9   | `crm_proposal_created`, `crm_proposal_status`                           | `growth_proposals_audit`                 | prospect                        | AFTER INSERT, AFTER UPDATE OF `status` (status only when changed)                    | `auth.uid()` | statement fails           |
| 10  | `crm_project_created`, `project_status`                                 | `growth_projects_audit`                  | project's prospect              | AFTER INSERT, AFTER UPDATE OF `status`                                               | `auth.uid()` | statement fails           |
| 11  | `milestone_added`, `milestone_status`                                   | `growth_milestones_audit`                | project's prospect              | AFTER INSERT, AFTER UPDATE OF `status`                                               | `auth.uid()` | statement fails           |
| 12  | `project_task_added`, `project_task_status`                             | `growth_project_tasks_audit`             | project's prospect              | AFTER INSERT, AFTER UPDATE OF `status`                                               | `auth.uid()` | statement fails           |
| 13  | `onboarding_started`, `onboarding_updated`                              | `growth_onboarding_checklist_audit`      | project's prospect              | AFTER INSERT/UPDATE                                                                  | `auth.uid()` | statement fails           |
| 14  | `retention_review`                                                      | `growth_retention_reviews_audit`         | project's prospect              | AFTER INSERT                                                                         | `auth.uid()` | statement fails           |
| 15  | `document_uploaded`, `document_deleted`, `document_restored` (activity) | `growth_documents_activity_audit`        | prospect, or project's prospect | AFTER INSERT, AFTER UPDATE OF `deleted_at`                                           | `auth.uid()` | statement fails           |
| 16  | `uploaded`, `deleted`, `restored` (document ledger)                     | `growth_document_audit_change`           | document row                    | AFTER INSERT/UPDATE `growth_documents`                                               | `auth.uid()` | statement fails           |
| 17  | `download_authorized` (document ledger)                                 | `growth_authorize_document_access(uuid)` | document row                    | explicit owner-only RPC, called by the server action before the signed URL is issued | `auth.uid()` | RPC error ⇒ no signed URL |

Every event above is also constrained by `growth_activity_event_check`
(migration `20261201000007`) or `growth_document_events_event_check`
(migration `20261201000006`). Delivery/retention/documents are all inside
`growth_activity`; they are not separate stores.

## Transaction boundary and failure semantics

- Single-statement, same-transaction audit. A failed audit insert rolls the
  business row back; the server action then redirects with `notice=failed`
  instead of reporting success. This is proven by an injected trigger failure in
  `scripts/growthos/audit-integrity-check.sql`.
- Application precondition: every mutating CRM/task action calls
  `growth_lifecycle_audit_ready()` (document actions call
  `growth_document_audit_ready()`) and refuses with
  `notice=audit-unavailable` / `docnotice=save-failed` when the RPC errors or
  returns non-true. This is the rollout gate: until the migrations are applied,
  these writes are disabled rather than unaudited.
- Document upload is **not** atomic across services: Storage write happens
  before the metadata insert, and a failed insert triggers a best-effort object
  removal that can itself fail and leave an orphan. This is recorded as a known
  limitation, not as transactional success. The audit row and metadata row are
  atomic with each other because the trigger runs in the insert statement.
- No durable retry queue exists. Because audit and business commit together,
  a rollback plus an operator retry is the recovery path; nothing silently
  drops an audit row.

## Known limits (must not be overstated)

1. Table owners, superusers and privileged database credentials can still
   alter or delete audit rows. Triggers and RLS are not protection against a
   compromised superuser.
2. `growth_projects.prospect_id` is nullable; project-scoped events with no
   prospect link are not attributable to a `growth_activity` subject and are
   therefore recorded only in the project row itself.
3. Deleting a prospect cascades to its `growth_activity` rows; long-term
   retention relies on the backup/retention system, not on immutability.
4. `download_authorized` records an access authorization issued by the server,
   not proof that bytes reached the recipient. An owner session can call the
   narrow RPC without requesting a URL.
5. `uploaded` records the metadata row, not verified Storage bytes.
6. Physical restore loads table data before post-data trigger objects, so a
   restored database keeps exactly the audit rows the backup contained.
7. Real Supabase JWT verification is not exercised locally: the disposable
   fixture mocks `auth.uid()`. Hosted session integration remains NOT TESTED.

## Evidence

| Check                                     | Command                                                                                                    | Result                                                                                                                                                                                                                                                                                                                                                      |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Disposable PostgreSQL security regression | `GROWTHOS_DB_DRILL=1 PGBIN=<pg bin> npm run test:backup:pg` → `scripts/growthos/audit-integrity-check.sql` | VERIFIED on disposable PostgreSQL 16.2: 17 derived events with the session actor, no-op updates emit nothing, forged/direct/impersonated/absent-actor and audit update/delete denied, non-owner and sessionless privileged writes denied, injected audit failure rolled back the business row, no arbitrary-activity RPC exists, both migrations idempotent |
| Document ledger identity                  | same command → `scripts/growthos/document-identity-check.sql`                                              | VERIFIED on the same fixture (see `activity-audit-assessment.md`)                                                                                                                                                                                                                                                                                           |
| Application contract against a mock       | `npm run test:e2e`                                                                                         | 145 checks: derivations present for every CRM/task/document/lifecycle event, every audit row carries the session actor, `audit-unavailable` refuses writes and stores no row, upload refused when readiness fails, no signed URL on audit error                                                                                                             |
| Typecheck / lint / build                  | `npm run typecheck && npm run lint && npm run build`                                                       | VERIFIED                                                                                                                                                                                                                                                                                                                                                    |

The mock-based application test is a contract test, not database authorization
proof; the database assertions above are the authorization evidence.

## Migration inventory for this work

- `supabase/migrations/20261201000006_document_event_identity.sql` — document
  ledger identity, owner-only download authorization, download audit.
- `supabase/migrations/20261201000007_audit_event_integrity.sql` — lifecycle,
  CRM, project, onboarding, retention and task-assignment audit triggers; audit
  write privilege revocation; event vocabulary; readiness RPC.

Both replace the earlier `docs/proposals/*.sql` prototypes, which were retired
because they were test-only fragments that overlapped this implementation.

Earlier production execution records and post-run catalog checks support application of both
migrations under the owner authorization recorded 2026-12-06; the exact action timestamps remain
unverified. See `docs/production-migration-execution-2026-12-06.md` for the ledger crosswalk and
catalog evidence. This historical local-test evidence does not prove hosted JWT/session integration,
a production application release, or an off-site backup. The application-release status was not
verified in this migration run.
