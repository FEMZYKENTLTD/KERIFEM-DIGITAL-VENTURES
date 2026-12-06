# PR #37 — Security Closure and Completion Sprint: milestone handover

Date: 2026-12-06 · Branch: `arena/cb1c55ce-kerifem-digital-ventures`
PR: **#37 — OPEN, DRAFT (not merged, not deployed, no production change)**

Status labels used throughout: **VERIFIED** (reproduced by a named command),
**PARTIALLY VERIFIED** (proved with a stated limitation), **BLOCKED**
(external dependency or authorization gate), **NOT TESTED**.

Production was touched only by read-only catalog queries. No migration, repair,
record, Storage object, key, infrastructure or paid service was changed.

---

## 1. Priority zero — document and lifecycle audit actor spoofing

### What was wrong (reproduced, not theorised)

1. `growth_document_events` was writable by `authenticated` with a client-supplied
   `actor` column; an owner session could insert any user id as the actor.
2. `growth_activity` allowed only eight event names
   (`created, updated, stage_changed, research_added, task_created, task_updated,
agent_completed, agent_failed` — confirmed in production). The application
   inserted `crm_contact_added`, `crm_communication`, `crm_note_added`,
   `crm_opportunity_created`, `crm_opportunity_stage`, `crm_proposal_created`,
   `crm_proposal_status`, `crm_project_created`, `task_assigned`,
   `document_uploaded`, `document_deleted` **directly from the server action and
   ignored the returned error**. Every CRM/document audit row was therefore
   silently discarded while the business change succeeded and the UI said
   "saved". Any actor id in that path was caller-supplied.

### What was implemented

| File                                                                    | Effect                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `supabase/migrations/20261201000006_document_event_identity.sql`        | Revokes all client writes on `growth_document_events`; owner-only SELECT; owner-session `security definer` trigger derives `uploaded`/`deleted`/`restored` from `auth.uid()`; immutability of uploader/entity/storage path; parent-existence enforcement; owner-only `growth_authorize_document_access(uuid)` RPC that records `download_authorized` with no actor parameter; `growth_document_audit_ready()` rollout gate.                                                                 |
| `supabase/migrations/20261201000007_audit_event_integrity.sql`          | Revokes client INSERT/UPDATE/DELETE on `growth_activity` and its sequence; one owner-session trigger function derives the actor for contacts, communications, notes, opportunities (insert + stage), proposals (insert + status), projects (insert + status), milestones, delivery tasks, onboarding and retention reviews; separate assignment trigger fires only on a real assignee change; event vocabulary widened to exactly the names emitted; `growth_lifecycle_audit_ready()` gate. |
| `supabase/migrations/20261201000008_site_analytics_purge_hardening.sql` | **New finding:** `purge_site_analytics` is `SECURITY DEFINER` and, because `revoke … from public` does not remove Supabase's explicit grants, `anon` **and** `authenticated` could execute it — an unauthenticated analytics-destruction path (`POST /rest/v1/rpc/purge_site_analytics {"older_than":"0 seconds"}`). Now service-role only, `search_path` pinned to `''`, ≥30-day floor, end-user-JWT refusal.                                                                              |
| `supabase/migrations/20261201000009_anon_privilege_hardening.sql`       | **New finding:** `anon` holds SELECT/INSERT/UPDATE/DELETE/**TRUNCATE** on the 13 lifecycle tables, both analytics tables and the attribution view. RLS blocks rows but not `TRUNCATE`. Revokes to least privilege; owner JWT keeps SELECT/INSERT/UPDATE; analytics stays server-only.                                                                                                                                                                                                       |
| `app/admin/growth-os/document-actions.ts`                               | Upload/delete fail closed (`docnotice=save-failed`) when audit readiness is false; download calls the authorization RPC and **does not** release a signed URL when it errors. Ignored-error writes removed.                                                                                                                                                                                                                                                                                 |
| `app/admin/growth-os/crm-actions.ts`, `task-actions.ts`                 | All direct `growth_activity` inserts and their swallowed errors deleted; every mutating action now calls `growth_lifecycle_audit_ready()` and refuses with `notice=audit-unavailable` (page renders an explicit message) until the migration exists.                                                                                                                                                                                                                                        |
| `lib/growth-audit.ts`                                                   | Single fail-closed gate helper (RPC error or non-`true` ⇒ not ready).                                                                                                                                                                                                                                                                                                                                                                                                                       |

### Evidence

- `scripts/growthos/audit-integrity-check.sql` — **VERIFIED** on disposable
  PostgreSQL 16.2 (`GROWTHOS_DB_DRILL=1 PGBIN=… npm run test:backup:pg`, now also
  run in CI): 17 events with the correct session actor, no event on no-op
  updates, forged / impersonated / absent-actor / direct / update / delete audit
  writes denied, non-owner and sessionless privileged writes denied, injected
  audit failure rolled back the business row, no arbitrary-activity RPC exists,
  migration idempotent.
- `scripts/growthos/document-identity-check.sql` — **VERIFIED**: owner uploader
  enforced, spoofed uploader/deleter rejected, non-owner/anon/service RPC denial,
  invalid session readiness false, transactional rollback, project-parent paths.
- `scripts/growthos/anon-privilege-check.sql`, `analytics-purge-check.sql` —
  **VERIFIED**: least-privilege state, RLS still enabled, owner and service paths
  preserved, purge refused for anon and for windows < 30 days.
- `npm run test:e2e` — **VERIFIED (contract level, mock backend)**: 145 checks,
  including "audit-unavailable refuses CRM mutation" + "wrote no row", every
  derived event present with the session actor, upload refused when readiness
  fails, no signed URL on audit error.
- Event contract, transaction boundary and failure semantics:
  `docs/qa-2026-12-06/audit-event-contract.md`.

### Honest limits (do not overstate)

- Superusers/table owners and a compromised service key can still alter audit
  rows; cascade delete of a prospect removes its `growth_activity` rows.
- `growth_projects.prospect_id` is nullable ⇒ project changes without a prospect
  are recorded only on the project row.
- `download_authorized` proves an owner-session authorization, not delivered
  bytes; `uploaded` proves a metadata row, not Storage bytes.
- Storage write and metadata insert are not atomic (best-effort orphan cleanup).
- Real Supabase JWT verification is **NOT TESTED** — the fixture mocks `auth.uid()`.
- **No migration has been applied to production.** Production still has the
  vulnerable grants, the 8-event constraint and `('open','done')` task status
  constraint. The defect is fixed _in the repository_, removable only by an
  approved, coordinated deployment.

---

## 2. Migration reconciliation (object level)

`deliverables/13-object-level-reconciliation-2026-12-06.md`,
`scripts/db/catalog-restricted-digest.sql`, evidence digests in
`docs/qa-2026-12-06/evidence/reconciliation-digests.md`.

- **VERIFIED identical** between production and a disposable replay of the
  repository migrations: 67 indexes, 15 RLS policies, 5 triggers, and per-table
  structure for all 28 non-`enquiries` relations.
- **PARTIALLY VERIFIED**: the 3-column/2-constraint `enquiries` difference is the
  local fixture's shape, not repository drift.
- **BLOCKED (owner review)**: five production functions exist with **no
  repository migration** — `growth_begin_discovery`, `growth_begin_hunter_contacts`,
  `growth_connect_gmail`, `growth_disconnect_gmail`, `growth_gmail_status`. A
  rebuild from the repo alone would not reproduce production. Their definitions
  are not yet captured into a migration.
- **VERIFIED defects** (fix proposed, not applied): `purge_site_analytics` anon
  EXECUTE; `anon` table/sequence grant width; missing December tables; task status
  constraint narrower than the app.

---

## 3. GrowthOS authorization evidence

- **VERIFIED (database)**: `scripts/growthos/postgres-lifecycle-check.sql` on the
  disposable cluster — owner accepted, non-owner rejected, cross-record reads
  empty for the non-owner, invalid transitions rejected by CHECK/FK, audit
  triggers fire, all rolled back.
- **VERIFIED (application layer)**: `npm run test:admin-authorization` — 28
  checks, 0 failures. 9 admin surfaces refuse anonymous visitors and a
  _confirmed non-owner user with a valid session_; server-action POSTs from those
  sessions store nothing; the owner path succeeds; an invalid token is refused.
- **NOT TESTED**: a real hosted Supabase session, multi-manager roles (the staged
  permission matrix is policy-only), MFA.

---

## 4. Recovery

Unchanged from the previous milestone and re-run green in this sprint:
`npm run test:backup` (7 suites), `npm run test:backup:full` (synthetic Storage
503 after database restore ⇒ nonzero exit, backup preserved, partial target,
disposable wipe + retry succeeds; reproducible artifact SHA-256
`e4877630426660dcda040084341d5374a3cc19a091f16b0956a6cf6555f48383`), and the
full guarded drill with the four GrowthOS database suites.
`docs/qa-2026-12-06/recovery-failure-matrix.md`.
**BLOCKED**: hosted/off-site recovery (no destination provisioned, schedule
suspended by owner decision). Cross-service restore is explicitly **not** atomic.

---

## 5. Browser QA

`docs/qa-2026-12-06/public-results.json` — **99 checks, 99 PASS**, Chromium
138.0.7204.0, local production build:

- 17 routes × 3 viewports (1440×900, 768×1024, 390×844 touch): HTTP 200, no
  horizontal overflow.
- 43 graphics assets all fetched 200; lightbox open/lock, keyboard next, Escape +
  scroll restore, backdrop close.
- Autoplay advances, hover pauses, hover-exit resumes; reduced-motion static
  variant renders.
- Accessibility basics: single `h1`, alt text on every image, no nameless links,
  no heading-level skips (fixed this sprint), `lang`, title, visible keyboard
  focus.
- Contact: invalid + focus, honeypot, intercepted 503 preserving input,
  intercepted success navigation (`scripts/browser/contact-check.cjs`).
- Two real defects found and fixed in this sprint: the portfolio page's heading
  outline started at `h2`, and the brand link had no accessible name.

**NOT TESTED**: real provider email delivery, a live (non-intercepted) contact
submission, screen-reader walkthroughs, Firefox/WebKit.

---

## 6. Portfolio (external applications)

- FEMZYK MARKET: local synthetic run — storefront, listing, product, empty cart
  and checkout reachable; genuine captures in `docs/qa-2026-12-06/market-*.png`.
  No cart mutation, no payment, no admin flow. **PARTIALLY VERIFIED**.
- Airline / WhatsApp bot: **BLOCKED**. No .NET SDK is installed in this
  environment and the official SDK/NuGet endpoints are unreachable
  (`SSL_ERROR_SYSCALL`); re-verified this sprint (`dotnet` not found). No
  screenshots or functionality claims were fabricated.

---

## 7. Quality gates on the final head

| Gate                                                                          | Result                                                                                                                                   |
| ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `npm ci` (clean install)                                                      | VERIFIED                                                                                                                                 |
| `npm run format:check`                                                        | VERIFIED                                                                                                                                 |
| `npm run lint`                                                                | VERIFIED (ESLint 9 legacy-config deprecation warning remains; ESLint 10 conflicts with the declared Next 15 peer, so no broad migration) |
| `npm run typecheck`                                                           | VERIFIED                                                                                                                                 |
| `npm run build`                                                               | VERIFIED                                                                                                                                 |
| `test:zod-resolver`, `test:backup`, `test:growthos`, `test:admin-permissions` | VERIFIED                                                                                                                                 |
| `test:e2e` (145 checks)                                                       | VERIFIED                                                                                                                                 |
| `test:admin-authorization` (28 checks)                                        | VERIFIED                                                                                                                                 |
| Disposable PostgreSQL drills (4 suites)                                       | VERIFIED locally **and now in CI**                                                                                                       |
| `npm audit` / `npm audit --omit=dev`                                          | 0 vulnerabilities (run before this sprint's final commits; re-run below)                                                                 |
| GitHub Actions `Verify`                                                       | re-checked on the final SHA (see PR checks)                                                                                              |
| Vercel                                                                        | preview status on the final SHA                                                                                                          |
| Supabase Preview                                                              | **skipped** — no Supabase Branch is associated with this Git branch; creating one needs separate approval                                |

CI now installs PostgreSQL 16 and runs the database security drills
(`.github/workflows/verify.yml`), so the spoof regression cannot silently rot.

---

## 8. Production actions explicitly NOT performed (need separate written approval)

1. Applying any of `20261201000006`–`20261201000009`, or the earlier
   `20261201000001`–`20261201000005`.
2. Any repair/reconciliation DDL, or creating the five missing functions.
3. Any record, Storage object, bucket-policy or credential change.
4. Creating a Supabase Branch / enabling branching infrastructure.
5. Merging PR #37, marking it ready, or promoting a deployment.
6. Enabling the suspended backup cron or provisioning a backup destination.

The rollout order matters: the application fails closed, so migrations
`20261201000002`/`000003` (schema) must land before `000006`/`000007` (audit),
and the app release must follow. A rollback that restores the client INSERT
grants would re-introduce spoofing and is not an acceptable security rollback.

## 9. Reproduction

```bash
npm ci && npm run format:check && npm run lint && npm run typecheck && npm run build
npm run test:backup && npm run test:growthos && npm run test:admin-permissions
npm run test:e2e && npm run test:admin-authorization
GROWTHOS_DB_DRILL=1 PGBIN="$(dirname "$(command -v initdb)")" npm run test:backup:pg
PGBIN="$(dirname "$(command -v initdb)")" npm run test:backup:full
LOCAL_BASE_URL=http://127.0.0.1:PORT BROWSER_MODULES=… node scripts/browser/public-check.cjs
```
