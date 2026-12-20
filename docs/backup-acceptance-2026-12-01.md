# KERIFEM Backup & Recovery System — acceptance checklist (2026-12-01)

> **NOT A DECISION REGISTER.** The `D1`–`D5` below are **acceptance criteria** for the
> backup surface. They are not authorizations, they do not correspond to the D1–D5 of
> `deliverables/production-reconciliation-2026-12-12/25-canonical-authorization-register.md`,
> and nothing here is approved or approvable.

Statuses verified this date or honestly marked outstanding. Nothing here may
be cited as complete until explicitly re-verified.

## A. Build & security requirements

| #   | Requirement                                                                                         | Status                                                                  |
| --- | --------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| A1  | Encrypted before upload; AES-256-GCM; `KERIFEMBK1` format; tamper-evident                           | **PASS (local)** — unit tests + integration read-back                   |
| A2  | Encryption failure must fail the backup; no plaintext fallback anywhere                             | **PASS** — code path has no fallback; workflow fails closed; tested     |
| A3  | SHA-256 of artifact (sidecar) and payload (manifest); verified on read-back                         | **PASS (local)**                                                        |
| A4  | Manifest with ids, UTC timestamps, sizes, hashes, evidence                                          | **PASS (local)**                                                        |
| A5  | Key only in GitHub Secrets / operator password manager; never in repo                               | **PASS** — `.env*` ignored; no keys in git; workflow reads secrets only |
| A6  | Clear success/failure states (created vs verified; exit codes; dashboard badges)                    | **PASS (local)**; first live run outstanding                            |
| A7  | No credentials in workflow logs (no echo of secrets)                                                | **PASS** — gate prints names only                                       |
| A8  | Backup code isolated under `scripts/backup/`, `.github/workflows/backup.yml`, migration, admin page | **PASS**                                                                |

## B. Database & storage coverage

| #   | Requirement                                                                                 | Status                                                                                                                                               |
| --- | ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| B1  | Full snapshot: tables, indexes, constraints, triggers, functions, RLS policies, grants      | **PASS (local)** — 34 tables / 34 policies / 15 functions restored & compared                                                                        |
| B2  | Migration history included                                                                  | **PASS (local)** — `supabase_migrations.schema_migrations` restored                                                                                  |
| B3  | auth schema excluded (owner decision 2026-12-01); identity reconstitution documented        | **PASS** — dump excludes auth; pg_restore --list asserts absence; runbook documents placeholder-first reconstitution (step 1b + §4)                  |
| B4  | Storage bytes + metadata + bucket config + relationships backed up independently of DB dump | **PARTIAL** — implementation + mock tests PASS (bytes, checksums, round-trip, bucket config); live Storage snapshot against real buckets not yet run |
| B5  | Verification step denies trust when decrypt/round-trip fails                                | **PASS**                                                                                                                                             |

## C. Scheduling & retention

| #   | Requirement                                                                                                    | Status                                                                                                                                                      |
| --- | -------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C1  | Scheduler (GitHub Actions cron)                                                                                | **SUSPENDED** — owner decision 2026-12-01: cron off until destination provisioned + secrets configured + one verified off-site backup; manual dispatch only |
| C2  | Configurable destination adapters; GitHub Releases + B2 + R2 documented                                        | **PASS**                                                                                                                                                    |
| C3  | Configurable daily/weekly/monthly retention; expired points identified; newest _verified_ backup never deleted | **PASS (unit)** — retention.test.mjs                                                                                                                        |
| C4  | Retention deletion tested                                                                                      | **PASS (unit, dry-run + apply semantics)** — no live deletion executed anywhere                                                                             |
| C5  | Overlap protection (concurrency group)                                                                         | **PASS**                                                                                                                                                    |
| C6  | Failure visibility without contacting customers                                                                | **PASS** — Actions + (pending) admin dashboard                                                                                                              |

## D. Dashboard

| #   | Requirement                                                                                                     | Status                                                                                                          |
| --- | --------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| D1  | Authenticated admin page with latest/failed/next backup, size, integrity, history, retention, restore readiness | **PASS** — `app/admin/backup/`; owner-only via `requireOwner`                                                   |
| D2  | Created vs verified distinction everywhere                                                                      | **PASS**                                                                                                        |
| D3  | Manual backup initiation w/ explicit owner confirmation; disabled until configured                              | **PASS** — requires `BACKUP_GITHUB_REPO`+token on the deployment                                                |
| D4  | Recovery docs linked; restore readiness checklist shown                                                         | **PASS**                                                                                                        |
| D5  | Live data in dashboard                                                                                          | **PENDING** — needs migration `20261201000005_backup_runs.sql` applied + `BACKUP_RUNS_REST_URL` set + first run |

## E. Recovery (the actual point)

| #   | Requirement                                                                                    | Status                                                                                                                                                                                                                                                                                                                                            |
| --- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| E1  | Restore tool targets disposable project only; production ref refused; non-empty target refused | **PASS** — implemented + guarded; tested locally                                                                                                                                                                                                                                                                                                  |
| E2  | Full DB restore into a separate disposable environment, byte-level comparison                  | **PARTIAL** — second disposable **local PG16** restore PASS (rows, unicode, RLS, grants); **Supabase disposable-project drill PENDING owner authorisation**. 2026-12-01 review found the drill would fail on empty `auth.users` (nine NOT NULL FKs) — recovery runbook now mandates placeholder-first restore (step 1b) + FK-integrity check 3.13 |
| E3  | Storage restore + checksum verification in drill                                               | **PENDING**                                                                                                                                                                                                                                                                                                                                       |
| E4  | GrowthOS functionality smoke test on restored instance                                         | **PENDING**                                                                                                                                                                                                                                                                                                                                       |
| E5  | Complete recovery report with evidence                                                         | **PARTIAL** — `restore.mjs` emits `recovery-report-*.md`; local drill evidence captured; no Supabase drill yet                                                                                                                                                                                                                                    |
| E6  | Alert/failure-handling tested                                                                  | **PASS (local)** — gate fails (exit 2), upload/verify failure paths exercised; live alert = Actions UI only                                                                                                                                                                                                                                       |

## F. Governance

| #   | Requirement                                                | Status                                                                     |
| --- | ---------------------------------------------------------- | -------------------------------------------------------------------------- |
| F1  | PR #35 stays open; production untouched; no paid services  | **PASS** — this workstream is additive; migrations not applied; no deploys |
| F2  | Backup & DR as mandatory release gate in acceptance matrix | **PASS** — see `docs/acceptance-matrix-2026-12-01.md` §Backup & DR         |
| F3  | No public claim of backup/recovery capability              | **PASS** — all copy says “not yet configured” until verified               |
| F4  | Migration `20261201000005_backup_runs.sql` applied         | **PENDING owner approval** (it is additive; see approval sheet update)     |

## Verdict

**Not production-ready.** The engineering is implemented and locally verified,
but zero off-site backups exist and no Supabase restore drill has been run.
The system becomes a real control only when: destination selected + secrets set

- first verified off-site backup + disposable drill passes + migration applied.

## Sign-off log

- 2026-12-01 — build + local verification complete (this document).
