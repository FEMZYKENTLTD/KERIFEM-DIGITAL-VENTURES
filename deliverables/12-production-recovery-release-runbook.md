# KERIFEM DIGITAL VENTURES — Final Production Recovery and Release Runbook

**Generated:** 2026-12-02 (UTC) · **Ordered plan from current state to a safely validated release.** · **Read-only until you approve each stage gate.** · Evidence-labelled per `deliverables/01-executive-technical-status.md`.

> Responsible party abbreviations: **Owner** = you (femzykenterprisesltd@gmail.com); **Assistant** = read-only preparation only (never executes production changes).

---

## Stage 0 — Current state (baseline, verified)

- Branch `arena/5c8774ef-kerifem-digital-ventures` at local HEAD `a707f8f` (merge PR #31); origin/main `4117046` (merge PR #35). Public site operational; GrowthOS impaired (silent-empty lifecycle, broken task status, unavailable notifications/documents, silent audit writes).
- Migrations 000001–000005 and proposed 000006: **not applied, not approved.**
- Backup: zero off-site bytes; ledger absent; cron suspended; destination not provisioned.
- PR #36: open/unmerged on GitHub; merge = automatic production rebuild + promotion.
- **Gate 0:** No stage runs without written owner approval per the register (`deliverables/11-owner-approval-register.md`).

---

## Stage 1 — Evidence capture (prerequisite for everything)

| Item | Detail                          | Responsible           | Expected outcome                                                            | Evidence required                                                                                      | Approval gate                 |
| ---- | ------------------------------- | --------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ----------------------------- |
| 1.1  | Record remote schema baseline   | Assistant (read-only) | Connector queries catalog tables/policies/grants/functions/triggers/buckets | `pg_policies`, `storage.buckets`, `list_migrations` output (already captured in `deliverables/02`, §1) | None (read-only)              |
| 1.2  | Capture pre-change UTC evidence | Owner or assistant    | Timestamped record of production state before any change                    | `docs/backup-acceptance-2026-12-01.md` or incident addendum, UTC-stamped                               | Owner (to proceed to Stage 2) |

---

## Stage 2 — Migration reconciliation & approval dependencies

| Item | Detail                                         | Responsible                     | Expected outcome                                                                 | Evidence required                         | Approval gate     |
| ---- | ---------------------------------------------- | ------------------------------- | -------------------------------------------------------------------------------- | ----------------------------------------- | ----------------- |
| 2.1  | Confirm remote 17-version inventory            | Assistant (read-only connector) | 5 remote-only `enquiry_*`, 9 name/timestamp mismatches, 3 exact, 5 local pending | `deliverables/05` §1 (connector-verified) | None (read-only)  |
| 2.2  | Decision D — reconciliation strategy           | Owner                           | Baseline-and-apply adopted; no file renaming; no false equivalence               | Written decision D                        | **Owner D**       |
| 2.3  | Decisions A, B, C — per-migration approval     | Owner                           | Each of 000001–000005 approved/rejected/held                                     | Written decisions A, B, C                 | **Owner A, B, C** |
| 2.4  | Decision E — application channel               | Owner                           | Owner SQL session now OR CLI after `db push --dry-run` review                    | Written decision E                        | **Owner E**       |
| 2.5  | Decision F — `growth_activity` INSERT (000006) | Owner                           | 000006 SQL prepared for review only (not applied)                                | Written decision F                        | **Owner F**       |

---

## Stage 3 — Migration execution (only after Gates 2.2–2.5)

**Proposed execution sequence (not executed):** evidence capture → 000004 → verify → 000002 → verify → 000003 → verify → 000001 → 000005 (any order works mechanically; this keeps visibility first). Each migration: single transaction; fix-forward over rollback; CLI only after reconciliation; otherwise owner SQL session with same pre-checks.

| Item | Detail                                  | Responsible                | Expected outcome                                                  | Evidence required                                                     | Approval gate     |
| ---- | --------------------------------------- | -------------------------- | ----------------------------------------------------------------- | --------------------------------------------------------------------- | ----------------- |
| 3.1  | Pre-apply smoke plan recorded           | Assistant                  | Expected row counts / behaviours per screen documented            | Pre-apply criteria (from `deliverables/04` decision grid)             | None (prep)       |
| 3.2  | Apply approved migrations (in sequence) | Owner (SQL session) or CLI | Schema changes applied; no data rewritten (additive-only)         | Migration output; UTC timestamp                                       | **Stage 2 gates** |
| 3.3  | Post-apply verification per migration   | Assistant (read-only)      | Policies present; grants narrowed; bucket private; tables present | Connector `pg_policies`/`storage.buckets`/`information_schema` checks | None (read-only)  |

**Rollback rule:** rollback is the reverse of apply, with the 000002↔000003 shared-constraint rule (restore 8-event check only when BOTH rolled back AND PR #35 audit code reverted/disabled AND widened-event count = 0). Export documents before any bucket deletion. Prefer fix-forward.

---

## Stage 4 — Application regression checks

| Item | Detail                                  | Responsible                                      | Expected outcome                                                                                                                                          | Evidence required                                | Approval gate                            |
| ---- | --------------------------------------- | ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ | ---------------------------------------- |
| 4.1  | Local test suite                        | Assistant (local)                                | `npm run test:backup` 6/6; typecheck/lint/format clean                                                                                                    | Test output                                      | None (local)                             |
| 4.2  | Prepared regression tests (review only) | Assistant                                        | Owner vs non-owner `growth_activity` INSERT; task status transitions; lifecycle reads; document flow; notification preferences; silent-failure regression | Test files prepared (not run against production) | None (prep)                              |
| 4.3  | Real integration test                   | **Blocked** (Supabase branching 402 entitlement) | N/A                                                                                                                                                       | `test:integration` not run                       | Owner (plan upgrade / throwaway preview) |

---

## Stage 5 — Feature smoke tests

| Item | Detail                                                                                         | Responsible                   | Expected outcome                                                        | Evidence required     | Approval gate                       |
| ---- | ---------------------------------------------------------------------------------------------- | ----------------------------- | ----------------------------------------------------------------------- | --------------------- | ----------------------------------- |
| 5.1  | Lifecycle screens show rows (owner); non-owner sees 0                                          | Owner (browser, with session) | pipeline/proposals/projects/retention populated                         | Screenshot/notes, UTC | Owner (post-000004)                 |
| 5.2  | Task status `open→in_progress→done→cancelled`; notification round-trip                         | Owner                         | `notice=created/updated` (not `failed`); notification appears           | Notes                 | Owner (post-000002)                 |
| 5.3  | Document upload → metadata + `uploaded` event; signed-URL download → `downloaded`; soft-delete | Owner                         | `docnotice=uploaded`; download succeeds; row soft-deleted not destroyed | Notes                 | Owner (post-000003, bucket private) |
| 5.4  | Backup ledger writes `verified` row                                                            | Owner/workflow dispatch       | `/admin/backup` shows history                                           | Ledger row            | Owner (post-000005 + H2/H3)         |

---

## Stage 6 — Backup readiness (G1–G6)

| Item | Detail                                                                                 | Responsible    | Expected outcome                                          | Evidence required                                 | Approval gate   |
| ---- | -------------------------------------------------------------------------------------- | -------------- | --------------------------------------------------------- | ------------------------------------------------- | --------------- |
| 6.1  | Provision destination (private GitHub Releases repo + PAT + secrets + incognito check) | Owner          | Destination accepts uploads; asset not publicly fetchable | Repo + secrets configured; incognito check passed | **Owner G1**    |
| 6.2  | Authorise disposable-Supabase drill (G2)                                               | Owner          | Drill permitted                                           | Written authorisation                             | **Owner G2**    |
| 6.3  | One verified off-site backup (write + read-back decrypt)                               | Owner/workflow | Ledger row = `verified`                                   | `docs/backup-acceptance-2026-12-01.md`            | **Owner G3/G5** |
| 6.4  | One restore drill into disposable Supabase (placeholder-first auth + FK integrity)     | Owner          | Restore succeeds; FKs intact                              | Runbook §3.13 output                              | **Owner G5**    |
| 6.5  | Key in password manager; PAT expiry + repo-visibility calendared                       | Owner          | Key recoverable; token expiry tracked                     | Calendar / password-manager entry                 | **Owner G6**    |
| 6.6  | Re-enable cron? (default NO, only post-G5)                                             | Owner          | Cron on or stays suspended                                | `backup.yml` schedule:                            | **Owner G9**    |

**Standing honesty gate:** no "backed up / DR-ready / production-ready" claim until G5 evidenced in writing. Today: **NOT production-ready. Zero off-site bytes.**

---

## Stage 7 — Production release & PR #36 (decision H)

| Item | Detail                                     | Responsible    | Expected outcome                                                                                  | Evidence required           | Approval gate               |
| ---- | ------------------------------------------ | -------------- | ------------------------------------------------------------------------------------------------- | --------------------------- | --------------------------- |
| 7.1  | Decision H — PR #36 merge timing           | Owner          | Understand: merge = push to `main` = automatic production build + promotion (no ignore mechanism) | Written decision H          | **Owner H**                 |
| 7.2  | If approved: merge PR #36                  | Owner (GitHub) | Production no-op rebuild + promotion                                                              | Vercel deployment metadata  | **Owner H**                 |
| 7.3  | Production release (migration code + code) | Owner          | Code live; migrations applied (Stage 3); smoke clean                                              | Deployment + smoke evidence | **Owner (all prior gates)** |

**Release-protection recommendation (not applied):** Add Vercel production deploy approval + GitHub branch protection on `main`; do not merge migration code without applied migrations; keep CI `verify.yml` (`quality` + `test:backup`) as preview validation gate, separate from production promotion.

---

## Stage 8 — Rollback / fix-forward decision criteria

| Trigger                                           | Criterion                                    | Action                                                              |
| ------------------------------------------------- | -------------------------------------------- | ------------------------------------------------------------------- |
| Migration fails mid-transaction                   | Transaction aborts atomically (begin/commit) | Fix-forward; re-run after fix                                       |
| Post-apply smoke fails (rows missing, tasks fail) | Smoke criteria not met                       | Fix-forward preferred; rollback only per register (data-loss rules) |
| Silent-zero returns                               | Lifecycle screens empty again                | Investigate RLS/policies; fix-forward                               |
| Audit writes still dropped                        | `growth_activity` inserts refused            | Revisit decision F (000006)                                         |

**Rollback data-loss summary:** 000001 = none; 000004 = none (reverts to silent-empty); 000002/000003 = post-apply assignment/notification/document data (+files if bucket emptied — export first); 000005 = ledger history only.

---

## Stage 9 — Post-release monitoring

- Re-run `npm run test:backup` + typecheck/lint/format after any change.
- Re-run PG16 drill after any approved migration.
- Record UTC evidence after every approved step (`docs/backup-acceptance-2026-12-01.md` or incident addendum).
- Review `deliverables/11` register; no further execution without new written approval.

---

**End of runbook. All gates await your written approval. Production remains unchanged until then.**
