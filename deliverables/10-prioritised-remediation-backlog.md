# KERIFEM DIGITAL VENTURES — Prioritised Remediation Backlog

**Generated:** 2026-12-02 (UTC) · All items require explicit owner written approval before any execution (read-only assignment). · Priorities reflect data-integrity and user-facing impact.

---

## Critical (do not execute without approval)

| #   | Task                                                                        | Why critical                                                                     | Approval needed                     | Evidence                                             |
| --- | --------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | ----------------------------------- | ---------------------------------------------------- |
| C1  | Decision F: `growth_activity` INSERT policy (000006) + `crm_*` CHECK events | App audit writes silently dropped today — broken audit trail, misleading success | Owner (F)                           | `deliverables/03` J-01/J-02; `[PROD-RO] pg_policies` |
| C2  | Decision C: apply 000004 (lifecycle owner policies)                         | Owner JWT sees 0 rows on 13 tables — silent-empty admin surfaces                 | Owner (C)                           | `deliverables/04`; `[PROD-RO] §7.4`                  |
| C3  | Decision C: apply 000001 (attribution view least privilege)                 | Over-privileged view grants (hygiene; no leak today)                             | Owner (C)                           | `deliverables/04`; `[PROD-RO] §2.5`                  |
| C4  | Decision B: apply 000002 + 000003 (pair)                                    | Tasks `in_progress`/`cancelled` fail; notifications/documents unavailable        | Owner (B); bucket confirmed private | `deliverables/04`; `[PROD-RO] storage.buckets=0`     |

## High

| #   | Task                                                                                              | Why high                                        | Approval              | Evidence                              |
| --- | ------------------------------------------------------------------------------------------------- | ----------------------------------------------- | --------------------- | ------------------------------------- |
| H1  | Decision C: apply 000005 (backup run ledger)                                                      | `/admin/backup` honest-empty; no ledger history | Owner (C)             | `deliverables/04`, `07`               |
| H2  | G1: Provision backup destination (private GitHub Releases repo + PAT + secrets + incognito check) | No off-site bytes; DR impossible without it     | Owner (destination)   | `deliverables/07`; security-review G1 |
| H3  | G2: Authorise disposable-Supabase drill                                                           | Needed before any restore claim                 | Owner (drill)         | `deliverables/07`; security-review G2 |
| H4  | G5: One verified off-site backup + one restore drill                                              | "Backed up / DR-ready" claim gate               | Owner                 | `deliverables/07` G5                  |
| H5  | Post-apply smoke tests (counts >0, notification round-trip, document upload→download→soft-delete) | Validate migrations actually work               | Owner (post-approval) | `deliverables/06` tests-to-prepare    |

## Medium

| #   | Task                                                                                               | Approval | Evidence                                         |
| --- | -------------------------------------------------------------------------------------------------- | -------- | ------------------------------------------------ |
| M1  | Narrow `service_role` on lifecycle tables to SELECT/INSERT/UPDATE (follow-up migration)            | Owner    | `deliverables/03` J-05                           |
| M2  | Magic-byte MIME sniffing for document uploads                                                      | Owner    | `deliverables/03` J-07 / migration-review §6.5.2 |
| M3  | `entity_id` existence check in `uploadDocument`                                                    | Owner    | `deliverables/03` / migration-review §6.5.1      |
| M4  | Document restore action (undo soft delete)                                                         | Owner    | `deliverables/03` §10.3                          |
| M5  | Real-preview integration test (`test:integration`) — unblock via plan upgrade or throwaway preview | Owner    | `deliverables/06`; branching → 402 entitlement   |

## Low

| #   | Task                                                             | Approval | Evidence                    |
| --- | ---------------------------------------------------------------- | -------- | --------------------------- |
| L1  | Authenticated admin UI visual pass with owner present            | Owner    | `deliverables/06` stratum 3 |
| L2  | Review `growth_touch_prospect` not security-definer              | —        | `deliverables/03` J-08      |
| L3  | Re-enable backup cron (only post-G5; default NO)                 | Owner    | `deliverables/07` G9        |
| L4  | Key in password manager; PAT expiry + repo-visibility calendared | Owner    | `deliverables/07` G6        |

## Release-protection (separate decisions)

| #   | Task                                                                         | Approval                      | Evidence              |
| --- | ---------------------------------------------------------------------------- | ----------------------------- | --------------------- |
| R1  | Decision H: PR #36 merge timing (= automatic production rebuild + promotion) | Owner                         | `deliverables/08`     |
| R2  | Vercel production deploy approval + GitHub branch protection on `main`       | Owner (project/repo settings) | `deliverables/08`     |
| R3  | Do not merge migration code without applied migrations                       | Owner                         | `deliverables/04, 08` |

## Explicitly NOT in this backlog (standing constraints)

- No SQL execution against production; no migrations applied/repaired/renamed; no `migration list/repair/reset`; no deploy/promote/rollback; no PR merge; no production backup/restore; no new paid infra/Supabase projects; no credentials; no destructive operations. 000001–000005 and proposed 000006 **not approved**.
