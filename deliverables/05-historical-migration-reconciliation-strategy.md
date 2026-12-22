# KERIFEM DIGITAL VENTURES — Historical Migration Reconciliation Strategy

**Generated:** 2026-12-02 (UTC) · Historical read-only snapshot; no files or migration history were changed at that cutoff. Its 17-row remote / five-local-pending inventory is superseded by the current 28-row reconciliation and execution/provenance report at `docs/production-migration-execution-2026-12-06.md`. Do not replay its proposed reconciliation steps or infer current application state from this snapshot.

---

## 1. Verified inventory (remote `[PROD-RO connector list_migrations]` vs local `[SRC]`)

| Category                        | Versions | Detail                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Remote-only                     | 5        | `20261121150119 create_private_enquiries`, `20261121174336 enquiry_admin_and_metrics`, `20261122135550 enquiry_notification_diagnostics`, `20261123055948 enquiry_workflow_and_recycle_bin`, `20261123060651 enquiry_metrics_orders_months`                                                                                                                                                                                                                                                                                   |
| Exact match (version + name)    | 3        | `20261128164319 growthos_gmail_connection`, `20261128182200 growthos_hunter_discovery_limiter`, `20261128184655 growthos_hunter_contacts`                                                                                                                                                                                                                                                                                                                                                                                     |
| Name match, timestamp mismatch  | 9        | `growthos_foundation` (local `20261123000000` vs remote `20261123185421`), `growthos_intelligence` (`010000` vs `185452`), `growthos_csv_import` (`020000` vs `185503`), `growthos_function_privileges` (`030000` vs `185719`), `growthos_restrict_service_role` (`040000` vs `190625`), `growthos_delete_prospect` (`050000` vs `222646`), `growthos_campaigns` (`20261128090000` vs `20261128194439`), `site_analytics` (`20261130000000` vs `20261130173227`), `growthos_lifecycle` (`20261130000001` vs `20261130173246`) |
| Local-only (pending, unapplied) | 5        | `20261201000001`..`000005`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

Remote history = 17 versions; local directory = 17 files (12 existing + 5 pending).

---

## 2. Why schema-only reconstruction cannot prove historical equivalence

**Supabase's `supabase.migrations` history table records only `version` and `name` — it does NOT store the executed SQL text.** Therefore:

- We cannot diff the _content_ of a local migration file against what was actually executed remotely under the same version.
- A local file with the same _name_ but different _timestamp_ (the 9 mismatches) might contain different SQL than what ran remotely, or the remote execution might have been edited/hand-altered after the fact. There is no on-database evidence either way.
- Intermediate data transformations (backfills, data fixes, partial applies, manual edits) that happened between the original migration and the current schema are **not recoverable** from the current schema. The current schema is the _final state_, not a faithful transcript of the sequence that produced it.

**Conclusion:** Reconstructing the current production schema as five historical migrations (000001–000005) does **not** prove those migrations are equivalent to the originally executed SQL, and it cannot recover the 9 timestamp-mismatched migrations or the 5 remote-only `enquiry_*` migrations. Any "reconstruction" would be a _model_ of the final state, not a _replay_ of history. It must be labelled **"RECONSTRUCTED — not the original text"** and never presented as the original migration SQL.

---

## 3. Objects whose original sequence / intermediate transforms cannot be reliably recovered

| Object class                                     | Unrecoverable detail                                                                                 |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| 9 timestamp-mismatched migrations                | Original SQL content and exact execution order relative to same-named remote versions                |
| 5 remote-only `enquiry_*` migrations             | Their full DDL/DML (only names known); enquiries table schema is inferable but migration text is not |
| Data backfills / corrections                     | Any `UPDATE`/`DELETE`/`INSERT` data transformations embedded in historical migrations                |
| Partial/failed applies                           | Whether any remote migration was partially applied then fixed manually                               |
| `supabase_migrations` / storage schema conflicts | Whether storage DDL was applied via migration or dashboard                                           |

---

## 4. Recommended safer strategy: baseline-and-apply (do not rewrite history)

Given the constraints ("do not rename files or change migration history yet", "do not use `db reset`/mark-applied to force CI green"):

1. **Preserve original evidence.** Keep the local `supabase/migrations/` directory byte-exact. Record the remote 17-version inventory (this document §1) as the authoritative production baseline. `[PROD-RO] [SRC]`
2. **Do not rename the 9 mismatch files.** Their timestamps differ from remote but their content is what the repo treats as current; renaming to remote version strings would assert equivalence we cannot prove. `[DECISION D]`
3. **Baseline the remote schema.** Treat remote's 17 applied versions as already-executed. The 5 local pending migrations (000001–000005) are _new_ changes to be applied on top — not reconstructions of history.
4. **Reconcile via schema diff, not migration replay.** Dump the remote schema (read-only, `--exclude-schema=auth`), replay the local migration set on a disposable empty PG16, and catalog-diff (tables/columns/constraints/policies/indexes/functions/RLS) to confirm the 5 pending migrations produce the intended delta — not to prove historical equivalence.
5. **Validation on disposable PG16.** `scripts/backup/test/local-pg-integration.sh` already exercises migrations against local PG16 (34/34 tables, row counts, RLS). Re-run after any approved migration. `[LOCAL: previously ALL STAGES PASSED — local only]`
6. **If historical equivalence is ever required**, the defensible path is a **baseline migration** that captures `CREATE ... IF NOT EXISTS` / current-state DDL stamped as a single baseline version, followed by 000001–000005 — never renaming existing files. Requires owner approval.

---

## 5. What must NOT be done

- Do not `git mv` the 9 mismatch files to remote version strings (content untouched but asserts false equivalence).
- Do not reconstruct `enquiry_*` migration SQL and present it as original.
- Do not `migration repair` / `db reset` / mark-applied to force CI green.
- Do not apply anything to production without owner approval.
