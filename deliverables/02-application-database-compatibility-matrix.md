# KERIFEM DIGITAL VENTURES — Application-Database Compatibility Matrix

**Generated:** 2026-12-02 (UTC) · Evidence-labelled per the key in `deliverables/01-executive-technical-status.md` · **Scope:** GrowthOS modules (CRM, prospects, intelligence, analytics, tasks, notifications, documents, proposals, projects, milestones, onboarding, retention, campaigns, backup) vs. verified remote production schema (Supabase project `enhvqlqsuulfjyvmqxxv`, PG 17.12).

> Nothing here is applied. Remote schema inspected read-only via connector; app expectations inspected via source code. A module listed "Operational" means its code path exists and is owner-gated — it may still be silently empty/unavailable until its migration is applied.

---

## 1. Remote production schema inventory (verified `[PROD-RO]`)

**Remote migration versions (17):** `20261121150119 create_private_enquiries`, `20261121174336 enquiry_admin_and_metrics`, `20261122135550 enquiry_notification_diagnostics`, `20261123055948 enquiry_workflow_and_recycle_bin`, `20261123060651 enquiry_metrics_orders_months`, `20261123185421 growthos_foundation`, `20261123185452 growthos_intelligence`, `20261123185503 growthos_csv_import`, `20261123185719 growthos_function_privileges`, `20261123190625 growthos_restrict_service_role`, `20261123222646 growthos_delete_prospect`, `20261128164319 growthos_gmail_connection`, `20261128182200 growthos_hunter_discovery_limiter`, `20261128184655 growthos_hunter_contacts`, `20261128194439 growthos_campaigns`, `20261130173227 site_analytics`, `20261130173246 growthos_lifecycle`.

**Present remotely:**
- `enquiries` (RLS on, 0 policies; service-role readable only) `[PROD-RO]`
- Foundation/intelligence: `growth_prospects`, `growth_activity`, `growth_evidence`, `growth_tasks`, `growth_agent_runs`, `growth_hunter_contacts` `[SRC: foundation/intelligence migrations]`
- `growth_activity` policies: **only** `growth_activity_owner` (SELECT, `growth_is_owner()`) — **no INSERT policy** `[PROD-RO connector query]`
- `growth_tasks` remotely = 8 base columns; status check `(open, done)` `[SRC: task-actions writes columns absent remotely] [PROD-RO: remote schema]`
- 13 lifecycle tables: `growth_contacts, growth_opportunities, growth_communications, growth_notes, growth_tags, growth_prospect_tags, growth_proposals, growth_proposal_revisions, growth_projects, growth_milestones, growth_project_tasks, growth_onboarding_checklist, growth_retention_reviews` — **RLS on, zero policies** `[PROD-RO: migration-review §2.1]`
- `growth_campaigns`, view `growth_campaign_attribution` (`security_invoker=true`, wide PUBLIC/anon/authenticated grants) `[PROD-RO]`
- `growth_gmail_connection`, `growth_gmail_connection_audit` (all roles revoked incl. service_role; RPC-only) `[PROD-RO]`
- `site_analytics_events`, `site_analytics_sessions` `[PROD-RO]`
- **Absent remotely:** `growth_task_assignments`, `growth_notifications`, `growth_notification_preferences`, `growth_documents`, `growth_document_events`, `growth_backup_runs`, bucket `growth-os-documents` `[PROD-RO: storage.buckets = 0 rows]`

---

## 2. Compatibility matrix (module → dependency → remote state → gap → migration)

| Module | App dependency (`[SRC]`) | Remote state `[PROD-RO]` | Gap | Migration |
|--------|-------------------------|--------------------------|-----|-----------|
| Prospects (CRUD, stage, dedupe, duplicate detection) | `growth_prospects` insert/update/select; `growth_log_prospect` trigger → `growth_activity` | Present; RLS + `growth_is_owner()` policy | None functional | — |
| Prospect audit (created/updated/stage_changed) | `growth_log_prospect` trigger (secdef) inserts to `growth_activity` | Present, works | None | — |
| Tasks (create, assign, set status, due notifications) | `growth_tasks` insert/update with `assignee, priority, closed_at`; status `(open,in_progress,done,cancelled)`; `growth_task_assignments`; `growth_notifications` | `growth_tasks` = 8 cols, status `(open,done)` only; assignment/notification tables **absent** | `setTaskStatus('in_progress'\|'cancelled')` fails → `notice=failed`; notifications degrade silently | **000002** |
| Task audit (task_created/task_updated) | `growth_tasks_audit` → `growth_log_intelligence` (secdef) → `growth_activity` | Present, works | None | — |
| Notifications (inbox, badge, preferences, due/overdue sweep) | `growth_notifications`, `growth_notification_preferences`, `generateDueNotifications` | **Absent** | Entire surface unavailable | **000002** |
| Documents (upload/download/soft-delete, signed URLs, events) | `growth_documents`, `growth_document_events`, bucket `growth-os-documents`, service-role signed URLs | **All absent** (bucket not present) | Documents panel = "unavailable" | **000003** |
| Document audit | `growth_document_events` (uploaded/downloaded/deleted/restored) | Absent | No audit trail | **000003** |
| Pipeline / opportunities | `growth_opportunities` (13 lifecycle table) | Present but RLS + 0 policies → **0 rows silently** | Silent-empty screen | **000004** |
| Communications / notes | `growth_communications`, `growth_notes` | Present but 0 policies → 0 rows | Silent-empty | **000004** |
| Proposals (+revisions) | `growth_proposals`, `growth_proposal_revisions` | Present but 0 policies → 0 rows | Silent-empty | **000004** |
| Projects (+tasks, milestones, onboarding, retention) | `growth_projects`, `growth_project_tasks`, `growth_milestones`, `growth_onboarding_checklist`, `growth_retention_reviews` | Present but 0 policies → 0 rows | Silent-empty | **000004** |
| Contacts | `growth_contacts` | Present but 0 policies → 0 rows | Silent-empty | **000004** |
| Analytics / attribution / business-summary CSV | view `growth_campaign_attribution` via service role (`lib/growth/attribution.ts`) | Present; wide grants; reads via service role already | Functional but over-privileged view grants | **000001** |
| Enquiry active count | `enquiries` via service role HEAD `count=exact` | Present; service-role readable | Functional (post code fix) | — |
| Campaigns | `growth_campaigns` | Present | Functional | — |
| Gmail connection | `growth_gmail_connection` + RPCs (all roles revoked) | Present; RPC-only | Functional (dark until creds approved) | — |
| Backup run ledger (`/admin/backup`) | `growth_backup_runs` | **Absent** | Dashboard honest-empty state | **000005** |
| `growth_activity` audit writes (app-level) | Direct INSERT via `logActivity` in task-actions, document-actions, crm-actions | No INSERT privilege/policy on `growth_activity` | **Refused silently** (try/catch swallows) | **000006 (decision F)** |
| `growth_activity` CHECK constraint | App emits `task_assigned`, `document_uploaded`, `document_deleted`, 8 `crm_*` events | Constraint = 8 events (`created, updated, stage_changed, research_added, task_created, task_updated, agent_completed, agent_failed`) | `crm_*` events violate constraint → swallowed; `task_assigned`/`document_*` blocked until 000002/000003 widen it | **000002/000003 + 000006** |

---

## 3. Event-constraint compatibility (growth_activity)

| Event source | Event(s) emitted | In remote 8-event check? | In widened 11-event check (000002/000003)? | INSERT policy on growth_activity? | Outcome today |
|--------------|-----------------|--------------------------|---------------------------------------------|-----------------------------------|---------------|
| `growth_tasks_audit` trigger (`growth_log_intelligence`, secdef) | `task_created`, `task_updated` | ✓ | ✓ | n/a (trigger via secdef) | **Works** `[PROD-RO: function is secdef]` |
| `growth_evidence_audit` trigger | `research_added` | ✓ | ✓ | n/a (secdef) | **Works** |
| `growth_log_prospect` trigger (secdef) | `created`, `updated`, `stage_changed` | ✓ | ✓ | n/a (secdef) | **Works** |
| App `logActivity` (task-actions) | `task_assigned` | ✗ | ✓ | ✗ **absent** | Refused (RLS) → swallowed |
| App `logActivity` (document-actions) | `document_uploaded`, `document_deleted` | ✗ | ✓ | ✗ **absent** | Refused (RLS) → swallowed |
| App `logActivity` (crm-actions) | `crm_contact_added`, `crm_communication`, `crm_note_added`, `crm_opportunity_created`, `crm_opportunity_stage`, `crm_proposal_created`, `crm_proposal_status`, `crm_project_created` | ✗ | ✗ | ✗ **absent** | Refused (CHECK + RLS) → swallowed |

All app-level `growth_activity` inserts are wrapped in try/catch that swallows errors → **silent audit-data loss** (workstream B / finding J-02).

---

## 4. Permission gaps

| Object | Required by app | Remote grant `[PROD-RO]` | Gap | Migration |
|--------|----------------|--------------------------|-----|-----------|
| `growth_activity` (authenticated) | INSERT (app audit writes) | SELECT only + owner SELECT policy | INSERT refused | **000006** (decision F) |
| 13 lifecycle tables (authenticated) | SELECT/INSERT/UPDATE | FULL (`arwdDxtm`) today; owner sees 0 rows (0 policies) | Over-privileged today; silent-empty until policies | **000004** narrows to SELECT/INSERT/UPDATE + policies |
| `growth_campaign_attribution` | SELECT (service role) | FULL CRUD for PUBLIC/anon/authenticated/service_role | Over-privileged | **000001** (service_role SELECT only) |
| `storage.objects` (bucket `growth-os-documents`) | Service-role bytes only | Bucket absent; zero policies anywhere | Bytes unreadable until bucket created | **000003** |
| `growth_backup_runs` | SELECT (owner), INSERT (service key) | Absent | Ledger absent | **000005** |

---

## 5. Silent-zero / misleading-success behaviours

- 13 lifecycle tables: owner JWT `SELECT count(*)` → 0 rows, **no error** → empty screens masquerading as "no data". `[PROD-RO: migration-review §7.4] [SRC]`
- `growth_activity` app inserts: try/catch swallows CHECK-constraint and RLS-refusal errors → action reports success, audit event lost. `[SRC: task-actions.ts, document-actions.ts, crm-actions.ts]`
- `enquiriesActiveCount()`: returns `null` → renders "not measured" (correct, not fabricated 0) — this was the fixed silent-zero. `[SRC: lib/enquiry-store.ts]`
- Notification/preference/document-event errors: swallowed, never block the action → misleading success. `[SRC: lib/growth-notifications.ts, document-actions.ts]`

---

## 6. Not verified

- Real persistence/RLS on a preview branch (Supabase branching → HTTP 402 entitlement_required; `test:integration` refused). `[NOT-VERIFIED]`
- Authenticated admin UI visual pass with owner credentials. `[NOT-VERIFIED]`
- Real-storage document upload/download end-to-end (bucket absent). `[NOT-VERIFIED]`
