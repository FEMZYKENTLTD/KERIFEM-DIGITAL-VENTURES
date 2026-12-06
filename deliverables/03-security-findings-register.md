# KERIFEM DIGITAL VENTURES — Security Findings Register

**Generated:** 2026-12-02 (UTC) · Evidence-labelled per `deliverables/01-executive-technical-status.md` · Severity scale: Critical / High / Medium / Low / Info.

> All findings are read-only observations. No remediation has been applied. Remediation requires owner approval (see `deliverables/11-owner-approval-register.md`).

---

## J-01 · `growth_activity` has no INSERT policy — app audit writes refused silently **[High]**

**Finding:** `growth_activity` grants `authenticated` only SELECT, with a single policy `growth_activity_owner` (SELECT, `growth_is_owner()`). There is **no INSERT privilege and no INSERT policy** for any client role. `[PROD-RO: connector pg_policies query — 1 row only]`

**Evidence:**

- Connector `pg_policies` on `growth_activity`: `policyname=growth_activity_owner, cmd=SELECT, qual=growth_is_owner(), with_check=NULL` — exactly one row. `[PROD-RO]`
- Foundation migration `20261123000000_growthos_foundation.sql`: `revoke all ... from public, anon, authenticated; grant select on public.growth_activity to authenticated;` — no INSERT grant ever. `[SRC]`
- App-level writers (`logActivity`) in `task-actions.ts`, `document-actions.ts`, `crm-actions.ts` insert to `growth_activity` inside try/catch that swallows all errors. `[SRC]`

**Risk:** Every app-generated audit event (`task_assigned`, `document_uploaded`, `document_deleted`, 8 `crm_*` events) is refused by RLS and silently dropped → broken audit trail, misleading success notices. Trigger-generated events (`task_created`, `task_updated`, `stage_changed`, `research_added`, `agent_completed`, `agent_failed`) continue to work because `growth_log_intelligence` (×2) and `growth_log_prospect` (×1) are `SECURITY DEFINER`, `search_path=''`. `[SRC: intelligence/foundation migrations] [PROD-RO: verified secdef]`

**Recommended remediation:** Migration 000006 — add `INSERT` policy `growth_activity_owner_insert` on `public.growth_activity` `WITH CHECK (growth_is_owner())`, plus grant `insert` to `authenticated`. This keeps writes owner-only. Alternative: service-role writer function (more surface; requires EXECUTE grant + definer review — not recommended as smallest fix). `[DECISION F]`

---

## J-02 · CRM `crm_*` activity events violate the `growth_activity` CHECK constraint **[High]**

**Finding:** `crm-actions.ts` `logActivity` emits events `crm_contact_added`, `crm_communication`, `crm_note_added`, `crm_opportunity_created`, `crm_opportunity_stage`, `crm_proposal_created`, `crm_proposal_status`, `crm_project_created`. None of these appear in the remote 8-event CHECK constraint or the widened 11-event constraint (000002/000003). `[SRC: crm-actions.ts + 000002/000003.sql]`

**Risk:** Every CRM activity log insert fails the CHECK constraint → swallowed by try/catch → **all CRM audit events silently lost today**. `[SRC]`

**Recommended remediation:** As part of 000006 (or the activity constraint work), add the `crm_*` events to `growth_activity_event_check`, or route CRM activity through the existing `growth_log_prospect` trigger pattern. Without this, CRM audit is non-functional regardless of INSERT policy. `[DECISION F]`

---

## J-03 · 13 lifecycle tables: RLS with zero policies → owner sees zero rows silently **[Medium]**

**Finding:** `growth_contacts … growth_retention_reviews` (13 tables) have `RLS enabled` and **zero policies**. Owner JWT queries return 0 rows with no error → pipeline/proposals/projects/retention screens render empty. `[PROD-RO: migration-review §2.1, §7.4] [SRC: 000004.sql]`

**Risk:** Functionally blind admin surfaces; users see "no data" instead of an error. Grants are also over-wide today (`anon`/`authenticated` FULL `arwdDxtm`) though RLS blocks rows. `[SRC: migration-review §2.2]`

**Recommended remediation:** Apply 000004 — owner policies `FOR ALL … growth_is_owner()` on all 13 tables; narrow `authenticated` to SELECT/INSERT/UPDATE; revoke `anon`. `[DECISION C]`

---

## J-04 · `growth_campaign_attribution` view over-privileged **[Low]**

**Finding:** View has `security_invoker=true` but PUBLIC/anon/authenticated/service_role hold FULL CRUD. Reads fail `42501` on underlying `enquiries` (postgres+service_role only) so no leak today, but grants are wider than needed. `[PROD-RO: migration-review §2.5] [SRC: 000001.sql]`

**Recommended remediation:** Apply 000001 — revoke all from PUBLIC/anon/authenticated; `service_role` SELECT only. App already reads via service role (`lib/growth/attribution.ts`). `[DECISION C]`

---

## J-05 · Service-role key handling — server-only, but broad table privileges **[Medium]**

**Finding:** Service-role key used in `lib/enquiry-store.ts`, `lib/growth-documents.ts`, `lib/analytics/server.ts` — all `import 'server-only'`, never in client bundles, never rendered. Settings show presence booleans only. `[SRC]` However `service_role` retains FULL privileges on lifecycle tables and `growth_activity` (bypasses RLS by design). Leak = full compromise. `[SRC: migration-review §8.6, §7a.6]`

**Risk:** If the service-role key is ever exfiltrated, attacker bypasses RLS and reads/writes everything. `[INFERRED]`

**Recommended remediation:** Keep server-only enforcement (build-verified). Optional follow-up migration to narrow `service_role` to SELECT/INSERT/UPDATE on lifecycle tables (not in 000004 to keep it minimal). `[INFO]`

---

## J-06 · No browser Supabase client; admin routes owner-gated **[Info — positive]**

**Finding:** `middleware.ts` protects `/admin/:path*`; `requireOwner()` re-fetches user from auth server every call and requires confirmed owner email; no client-side Supabase client exists; `anon` has no data path. `[SRC: middleware.ts, lib/admin-auth.ts]`

**Assessment:** Authentication posture is sound. `[PASS]`

---

## J-07 · Document storage defence-in-depth **[Info — positive]**

**Finding:** Bucket `growth-os-documents` would be private (`public=false`), no `storage.objects` policies (bytes only via service role), 10 MB cap at bucket + table + app, 13-type MIME allow-list at bucket + table + extension map, filename sanitization, `x-upsert: false`, 120 s signed URLs after `requireOwner()`, soft delete only. `[SRC: lib/growth-documents.ts, document-actions.ts, 000003.sql] [PROD-RO: storage.buckets = 0 rows — bucket absent]`

**Assessment:** Design is sound once 000003 is applied. Not yet operational (bucket absent). `[PASS pending 000003]`

---

## J-08 · `growth_touch_prospect` trigger not security-definer **[Low]**

**Finding:** `growth_tasks_touch` → `growth_touch_prospect` (×2) is **not** `SECURITY DEFINER`; `growth_log_intelligence`/`growth_log_prospect` are. `[SRC: foundation/intelligence migrations]`

**Risk:** `growth_touch_prospect` runs with invoker privileges — subject to RLS on any table it touches. Review needed only if it writes to owner-restricted tables. `[INFERRED]`

---

## J-09 · Staged manager-access SQL not connected **[Info]**

**Finding:** `supabase/staged/manager_access.sql` references `workspace_is_staff()` and `growth_activity_staff` policy — staged, not applied, not wired to sessions/RLS. `[SRC]`

**Risk:** None today (not applied). Indicates intended manager role that is not yet enforced. `[NOT-VERIFIED]`

---

## Summary register

| ID   | Severity | Finding                                                | Evidence              | Owner decision     |
| ---- | -------- | ------------------------------------------------------ | --------------------- | ------------------ |
| J-01 | High     | `growth_activity` no INSERT policy → silent audit loss | `[PROD-RO]` + `[SRC]` | F (000006)         |
| J-02 | High     | `crm_*` events fail CHECK constraint → silent loss     | `[SRC]`               | F (000006)         |
| J-03 | Medium   | 13 lifecycle tables zero policies → silent-empty       | `[PROD-RO]` + `[SRC]` | C (000004)         |
| J-04 | Low      | Attribution view wide grants                           | `[PROD-RO]` + `[SRC]` | C (000001)         |
| J-05 | Medium   | `service_role` broad privileges                        | `[SRC]`               | Optional follow-up |
| J-06 | Info     | Auth/session posture sound                             | `[SRC]`               | —                  |
| J-07 | Info     | Document storage design sound (bucket absent)          | `[SRC]` + `[PROD-RO]` | B (000003)         |
| J-08 | Low      | `growth_touch_prospect` not secdef                     | `[SRC]`               | Review             |
| J-09 | Info     | Staged manager access not connected                    | `[SRC]`               | —                  |
