# KERIFEM DIGITAL VENTURES — Production Feature Readiness Matrix

**Generated:** 2026-12-02 (UTC) · Evidence-labelled per `deliverables/01-executive-technical-status.md` · Workstream I.

> A feature is **Operational** only if its code exists AND its production schema dependency is present AND its access path is verified. "UI exists" ≠ operational. Public website and admin/GrowthOS are separated.

---

## 1. Public website (operational)

| Feature                                                        | Status                                                                     | Evidence                                               |
| -------------------------------------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------ |
| Homepage, services, portfolio, about, contact, legal           | **Operational** (HTTP 200, desktop+mobile, reduced-motion)                 | `[LOCAL] docs/qa-2026-12-01/results.json`              |
| Enquiry form (POST → server action → service-role `enquiries`) | **Operational** (writes only; owner-JWT cannot read `enquiries` by design) | `[SRC] app/api/enquiry/route.ts, lib/enquiry-store.ts` |
| Public site DB access                                          | **None** — no browser Supabase client; `anon` has no data path             | `[SRC]`                                                |

---

## 2. Admin / GrowthOS (by feature)

| Feature                                                                                      | Status                                                     | Gap                                                           | Migration needed    | Evidence                                                                         |
| -------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------- | ------------------- | -------------------------------------------------------------------------------- |
| Sign-in / route protection / owner session                                                   | **Operational**                                            | —                                                             | —                   | `[SRC] lib/admin-auth.ts, middleware.ts [LOCAL] qa`                              |
| Prospect CRUD + stage + dedupe                                                               | **Operational**                                            | —                                                             | —                   | `[SRC] actions.ts`                                                               |
| Prospect audit (created/updated/stage_changed)                                               | **Operational** (via `growth_log_prospect` secdef trigger) | —                                                             | —                   | `[SRC] foundation/intelligence migrations`                                       |
| Pipeline / opportunities                                                                     | **Impaired — silent empty**                                | 13 lifecycle tables RLS + 0 policies → 0 rows                 | 000004              | `[PROD-RO] §2.1 [SRC] crm-actions.ts`                                            |
| Communications / notes                                                                       | **Impaired — silent empty**                                | same                                                          | 000004              | `[SRC] crm-actions.ts`                                                           |
| Proposals (+revisions)                                                                       | **Impaired — silent empty**                                | same                                                          | 000004              | `[SRC] crm-actions.ts`                                                           |
| Projects (+tasks/milestones/onboarding/retention)                                            | **Impaired — silent empty**                                | same                                                          | 000004              | `[SRC] crm-actions.ts`                                                           |
| Contacts                                                                                     | **Impaired — silent empty**                                | same                                                          | 000004              | `[SRC] crm-actions.ts`                                                           |
| Tasks (create)                                                                               | **Operational**                                            | `assignee`/`priority`/`closed_at` columns absent → not stored | 000002              | `[SRC] task-actions.ts [PROD-RO] remote schema`                                  |
| Tasks (set status `in_progress`/`cancelled`)                                                 | **Broken** — `notice=failed`                               | status check `(open,done)` only                               | 000002              | `[SRC] task-actions.ts`                                                          |
| Task audit (task_created/task_updated)                                                       | **Operational** (trigger)                                  | —                                                             | —                   | `[SRC]`                                                                          |
| Notifications (inbox/badge/preferences/due-overdue)                                          | **Unavailable**                                            | tables absent                                                 | 000002              | `[SRC] lib/growth-notifications.ts`                                              |
| Documents (upload/download/soft-delete/events)                                               | **Unavailable**                                            | tables + bucket absent                                        | 000003              | `[SRC] document-actions.ts [PROD-RO] storage.buckets=0`                          |
| Document signed downloads                                                                    | **Unavailable**                                            | bucket absent                                                 | 000003              | `[SRC] growth-documents.ts`                                                      |
| Analytics / attribution / business-summary CSV                                               | **Operational** (reads via service role)                   | view grants over-privileged                                   | 000001              | `[SRC] lib/growth/attribution.ts [PROD-RO] §2.5`                                 |
| Enquiry active count                                                                         | **Operational** (service role; null-not-zero on failure)   | —                                                             | —                   | `[SRC] lib/enquiry-store.ts`                                                     |
| Campaigns                                                                                    | **Operational**                                            | —                                                             | —                   | `[SRC]`                                                                          |
| Gmail connection                                                                             | **Dark** (creds/flags not approved)                        | —                                                             | —                   | `[SRC]`                                                                          |
| Backup run ledger (`/admin/backup`)                                                          | **Unavailable** — honest empty                             | `growth_backup_runs` absent                                   | 000005              | `[SRC] 000005.sql [PROD-RO]`                                                     |
| `growth_activity` app audit writes (task*assigned/document_uploaded/document_deleted/crm*\*) | **Broken — silently dropped**                              | No INSERT policy; crm\_\* fail CHECK                          | 000006 (decision F) | `[SRC] task-actions.ts/document-actions.ts/crm-actions.ts [PROD-RO] pg_policies` |

---

## 3. Features to hide / mark unavailable

Until 000002/000003 are applied, the UI already degrades to "unavailable" states for notifications and documents (designed never-throw). Until 000004 is applied, lifecycle screens show **silent emptiness** — the most misleading state; consider flagging "data not available" or applying 000004 first. Task status changes to `in_progress`/`cancelled` produce `notice=failed` (loud failure — acceptable until 000002).
