# KERIFEM DIGITAL VENTURES — Backup and Disaster-Recovery Readiness Report

**Generated:** 2026-12-02 (UTC) · Historical Workstream G snapshot.

> **Superseded migration-status note:** at this report's cutoff, migration 000005 was not applied. The current 28-row ledger now contains its row; see `docs/production-migration-execution-2026-12-06.md`. This report is not a current backup-settings or off-site-bytes audit. Its backup/restore findings describe the 2026-12-02 snapshot only; no backup, restore, or production change was performed in the current read-only investigation.

> **Historical bottom line:** backup/DR was not production-ready at the 2026-12-02 cutoff. All claims below distinguish that snapshot's tested-local vs simulated vs not-proven evidence.

---

## 1. What is implemented vs simulated vs stub

| Capability                                                                                                                                                           | State                                                                                     | Evidence                                                                                                                                |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Encryption (AES-256-GCM, 12-byte IV, 16-byte tag, `KERIFEMBK1` framing)                                                                                              | **Implemented + unit-tested**                                                             | `[LOCAL] crypto.test.mjs PASS`; `scripts/backup/lib/crypto.mjs`                                                                         |
| SHA-256 integrity (sidecar `.sha256`; authenticity = GCM)                                                                                                            | **Implemented + unit-tested**                                                             | `[LOCAL] manifest.test.mjs PASS`                                                                                                        |
| Manifest provenance                                                                                                                                                  | **Implemented + unit-tested**                                                             | `[LOCAL] provenance.test.mjs PASS`                                                                                                      |
| Destination safety gate F9 (fail-closed: repo alias, PAT shape, private check, unauthenticated asset fetch → revoked)                                                | **Implemented + unit-tested (mocked, 8 scenarios)**                                       | `[LOCAL] github-releases.test.mjs PASS`; `scripts/backup/lib/destinations.mjs` `assertBackupRepoSafe()`                                 |
| pg_dump / pg_restore (`--exclude-schema=auth`, tar-member confinement, `--no-same-owner`, `--single-transaction`, restore refuses production ref / non-empty target) | **Implemented** (not executed against production)                                         | `[SRC] backup.mjs, restore.mjs`                                                                                                         |
| Retention (daily 7 / weekly 4 / monthly 12; F4 no-known-verified ⇒ deletes refused)                                                                                  | **Implemented + unit-tested**                                                             | `[LOCAL] retention.test.mjs PASS`                                                                                                       |
| `growth_backup_runs` ledger (migration 000005)                                                                                                                       | **At 2026-12-02 cutoff: NOT applied** — superseded by current ledger row                  | `[PROD-RO: storage/table absent at report cutoff] [SRC: 000005.sql]`; see current execution report                                      |
| `/admin/backup` dashboard (3-state done/pending/unknown)                                                                                                             | **Implemented** — degrades honestly when ledger absent                                    | `[SRC] app/admin/backup/*`                                                                                                              |
| Local PG16 end-to-end drill                                                                                                                                          | **PASSED locally** (34/34 tables, row counts, unicode, RLS non-owner 0 rows, anon denied) | `[LOCAL: scripts/backup/test/local-pg-integration.sh — ALL STAGES PASSED]` — **local only, not off-site, not Supabase, not production** |

---

## 2. What is NOT proven / not done

| Item                                                            | Status                       | Evidence                                                    |
| --------------------------------------------------------------- | ---------------------------- | ----------------------------------------------------------- |
| Any off-site backup (GitHub Releases, B2, R2)                   | **Zero bytes**               | `[NOT-VERIFIED]`; security-review §3                        |
| Disposable-Supabase restore drill                               | **Not authorised / not run** | `[NOT-VERIFIED]`; branching → HTTP 402 entitlement_required |
| Real production backup                                          | **None executed**            | Standing constraint                                         |
| Production restore drill                                        | **None performed**           | Standing constraint                                         |
| Encryption key in owner's password manager; PAT expiry calendar | **Not done**                 | `[NOT-VERIFIED]` owner action                               |
| Daily cron re-enabled                                           | **Suspended**                | `[SRC] backup.yml no schedule`                              |

---

## 3. Destination readiness

| Destination                                  | Ready?                        | Notes                                                                                                                                                          |
| -------------------------------------------- | ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Local (PG16 fixture)                         | **Tested**                    | `[LOCAL]` drill passed                                                                                                                                         |
| GitHub Releases (new dedicated PRIVATE repo) | **Selected, not provisioned** | Owner must create repo + fine-grained PAT (Contents: read+write, this repo only, ≤90 d) + set secrets + incognito check. `[NOT-VERIFIED — no repo exists yet]` |
| B2 / R2                                      | **Reviewed, not selected**    | `[SRC] docs/backup-destinations-2026-12-01.md` — readiness assessed, not provisioned                                                                           |

GitHub Releases is the intended primary (subject to F9 gate). No credentials requested/handled by assistant. `[CONSTRAINT]`

---

## 4. Backup ledger (000005) and suspended schedule

- `growth_backup_runs` table absent remotely → `/admin/backup` reports honest empty state; workflow writes `recorded: 'skipped'`. `[SRC: 000005.sql; app/admin/backup/actions.ts]`
- Cron suspended: `backup.yml` has no `schedule:` trigger; `workflow_dispatch` retained. Re-enable only after first verified off-site backup (G5) + owner decision. `[SRC]`
- Ledger failure path: exit 2 + `::error` annotation when ledger env unset; live ledger POST still unproven. `[LOCAL]`

---

## 5. Recovery checklist (runbook reference: `docs/backup-recovery-runbook-2026-12-01.md`, `docs/backup-runbook-2026-12-01.md`, `docs/production-recovery-2026-12-01.md`)

1. Provision destination (repo + PAT + secrets + incognito check) — owner. `[G1, PENDING]`
2. Authorise disposable-Supabase drill (G2) — owner. `[G2, PENDING]`
3. Approve + apply 000005 (ledger) — owner. `[G3, PENDING]`
4. Run one real end-to-end off-site backup (write + read-back decrypt of stored artifact) → ledger row = `verified`. `[G5, PENDING]`
5. Document one restore into a disposable Supabase project incl. placeholder-first auth + FK-integrity check. `[G5, PENDING]`
6. Key in owner's password manager; PAT expiry + repo-visibility re-check calendared. `[G6, PENDING]`
7. Re-enable cron only post-G5 (default NO). `[G9, PENDING]`

**Standing honesty gate:** no "backed up / DR-ready / production-ready" claim until G5 evidenced in writing. Today: **NOT production-ready. Zero off-site bytes.** `[security-review §3]`
