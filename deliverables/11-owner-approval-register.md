# KERIFEM DIGITAL VENTURES — Owner Approval Register

**Generated:** 2026-12-02 (UTC) · **Nothing here is approved. No execution proceeds without your explicit written approval per item.** · Read-only assignment.

---

## Decisions requiring your explicit written approval

| ID | Decision | Exact operation | Consequences if approved | Consequences if declined / deferred | Status |
|----|----------|-----------------|--------------------------|--------------------------------------|--------|
| **A** | Apply migration **000004** (lifecycle owner policies) | Run `000004_growthos_lifecycle_owner_policies.sql` against production `enhvqlqsuulfjyvmqxxv` | 13 lifecycle tables get owner policies + least-privilege grants; lifecycle screens stop being silently empty; `anon` loses table access; `authenticated` narrowed to SELECT/INSERT/UPDATE | Lifecycle screens stay silently empty (current behaviour); wide `anon`/`authenticated` grants persist | **PENDING** |
| **B** | Apply migrations **000002 + 000003** (pair) | Run both SQL files in one sitting | Tasks get `assignee`/`priority`/`closed_at`; status `(open,in_progress,done,cancelled)`; notifications/assignment tables created; private bucket `growth-os-documents` + document tables; activity-check widened | Tasks `in_progress`/`cancelled` fail with `notice=failed`; notifications & documents remain unavailable; bucket stays absent (must confirm private after apply) | **PENDING** |
| **C** | Apply migrations **000001 + 000005** | Run both SQL files | 000001: attribution view → service_role SELECT only; 000005: `growth_backup_runs` ledger table | View grants stay wide; `/admin/backup` stays honest-empty | **PENDING** |
| **D** | Historical reconciliation approach | Adopt baseline-and-apply (preserve local files; do not rename; validate 5 pending migrations on disposable PG16 via schema diff) | Local migration files stay byte-exact; remote 17-version inventory recorded as baseline; no false equivalence claimed | No reconciliation path defined; migration-history ambiguity unresolved | **PENDING** |
| **E** | Application channel | Owner-run SQL session now vs CLI after reconciliation (`db push --dry-run` for review first) | Migrations applied via chosen channel with pre-checks | Migrations not applied | **PENDING** |
| **F** | `growth_activity` INSERT gap (proposed 000006) | Add `INSERT` policy `WITH CHECK (growth_is_owner())` + grant `insert` to `authenticated`, AND add `crm_*` events to `growth_activity_event_check` | App-level audit writes (task_assigned, document_uploaded, document_deleted, crm_*) succeed instead of being silently dropped | Task_assigned/document_/crm_* audit events continue to be silently lost; trigger-only events (task_created/updated, stage_changed, research_added, agent_*) keep working | **PENDING (NEW)** |
| **G** | Recovery path | Forward staged migrations (recommended) vs Option A rollback (promote deploy `aa2f2e9`/`dpl_BYW1nvqfaq4LCWKperwnUuDsDuiJ`) | Forward: fixes silent-zero + ships #35 features | Rollback: re-introduces silent-zero enquiries bug, removes #35 features — emergency brake only | **PENDING** |
| **H** | PR #36 merge timing | Merge PR #36 (= push to `main` = automatic production build + promotion; no ignore mechanism) | Production no-op rebuild + promotion (identical output; PR #36 adds no runtime surface) | PR #36 stays open/unmerged; no production change | **PENDING** |
| **I** | Standing holds | Confirm cron stays suspended; no production backup/restore; no new paid resources; no secrets; no merge-to-make-CI-green | Holds remain in force | — | **STANDING** |

## Approval rule

Approve per item by replying with e.g. `A approve`, `B reject`, `F approve`, `H not yet`. Any subset is fine. If you approve nothing, production stays exactly as it is today. No migration, repair, deploy, merge, promotion, backup, or restore runs before written approval.

## Evidence to record after any approved step

UTC evidence in `docs/backup-acceptance-2026-12-01.md` or a new incident addendum (per standing requirement).
