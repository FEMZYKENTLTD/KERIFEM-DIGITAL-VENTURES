# KERIFEM Backup & Recovery System — operations runbook (2026-12-01)

Owner of this document: KERIFEM digital ventures (FEMZY CONSULT).
Scope: the scheduled backup pipeline in `.github/workflows/backup.yml` and the
`scripts/backup/` tooling. Restore drill:
`docs/backup-recovery-runbook-2026-12-01.md`.

**Reading a backup correctly:** `created` ≠ `verified`. A backup is a recovery
point only when the workflow reports `verified: true` — i.e. the artifact was
uploaded, read back, its SHA-256 matched the sidecar, it decrypted with the
backup key, and the manifest inside the bundle checked out. Anything less is
an artifact, not a recovery point.

## 1. What is backed up

| Layer                    | Content                                                                                                                                                                                                    | Mechanism                                                                                   |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Database                 | `public` schema (tables, indexes, constraints, triggers, functions, RLS policies, grants) + `supabase_migrations.schema_migrations` (migration history) + `storage` schema DDL/data as captured by pg_dump | `pg_dump` custom format, full snapshot                                                      |
| Storage (document bytes) | Every bucket: object bytes, MIME type, size, etag, timestamps, bucket visibility/limits                                                                                                                    | `storage/storage-manifest.json` + `storage/<bucket>/<path>` inside the encrypted bundle     |
| Config                   | Not a file: evidence snapshot in the manifest (`db-evidence.json`): table row counts, policy/function/index/constraint counts, RLS-enabled table count, Postgres version                                   | probes at backup time                                                                       |
| **auth schema**          | **EXCLUDED by owner decision (2026-12-01).** The dump never carries `auth.*`.                                                                                                                              | `--exclude-schema=auth` enforced in `scripts/backup/backup.mjs`; asserted by the test-suite |

## 2. Architecture

```
GitHub Actions (workflow_dispatch / admin button — the scheduled daily cron is SUSPENDED by owner decision 2026-12-01 until a destination is provisioned, credentials are configured and one off-site backup has been verified)
        │
        ▼
scripts/backup/backup.mjs
  1. config gate — BACKUP_DATABASE_URL, BACKUP_ENCRYPTION_KEY mandatory; else exit 2 (no action, no plaintext)
  2. pg_dump (exclude auth) + psql evidence probes
  3. Storage snapshot via Storage REST API (service key; bytes + metadata)
  4. tar.gz → AES-256-GCM encrypt (KERIFEMBK1 format) — failure aborts, never plaintext
  5. upload via destination adapter (local | github-releases | b2 | r2)
  6. read-back verification: sha256 → decrypt → untar → manifest check → exit 0/1
  7. retention classification (dry-run unless --retention-apply)
  8. best-effort run record to growth_backup_runs (needs migration 20261201000005 + BACKUP_RUNS_REST_URL)
```

**No silent plaintext path exists anywhere.** The KLC reference project's
“fall back to unencrypted ZIP if encryption fails” pattern is deliberately not
reproduced.

## 3. Configuration (GitHub Actions secrets)

| Secret                                       | Required                        | Purpose                                                                                                                                                                                                                                                                                                                |
| -------------------------------------------- | ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `BACKUP_DATABASE_URL`                        | yes                             | Supabase **Session pooler** connection string (`postgres.<ref>:....pooler.supabase.com:5432/postgres`). Do NOT use the direct `db.<ref>.supabase.co` IPv6 host — GitHub runners cannot reach it. Use the read replica or owner session as preferred; role must be able to read all app tables (service/postgres role). |
| `BACKUP_ENCRYPTION_KEY`                      | yes                             | 64 hex chars (`openssl rand -hex 32`). Loss = all backups undecryptable. Store a copy in the owner’s password manager separately from GitHub.                                                                                                                                                                          |
| `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` | for Storage                     | Snapshot of document buckets. Without them the backup runs database-only and says so loudly.                                                                                                                                                                                                                           |
| `BACKUP_GITHUB_REPO` + `BACKUP_GITHUB_TOKEN` | for GitHub-Releases destination | Private repo + fine-grained PAT (Contents: read/write).                                                                                                                                                                                                                                                                |
| `BACKUP_RUNS_REST_URL`                       | optional                        | e.g. `https://<ref>.supabase.co/rest/v1/growth_backup_runs` — enables the admin dashboard                                                                                                                                                                                                                              |
| `BACKUP_DESTINATION`                         | optional                        | `local` (default in dispatch menu `github-releases`) — see destinations doc                                                                                                                                                                                                                                            |

Generate the key once and keep it safe:
`openssl rand -hex 32`

## 4. Scheduling

- Cron: **SUSPENDED** (owner decision 2026-12-01). Re-enable only after a
  destination is provisioned, secrets are configured and one off-site backup
  has been verified end-to-end. Manual dispatch remains available.
- `workflow_dispatch` inputs: destination, `retention_apply` (default false),
  `no_storage` (default false).
- Concurrency group `kerifem-backup` — runs never overlap; a scheduled run and
  a manual dispatch serialize.
- The admin dashboard’s “Dispatch backup workflow” button calls the same
  workflow with owner confirmation.

## 5. Retention

Policy (configurable in `scripts/backup/lib/retention.mjs` / workflow input):
keep everything newer than **7 days**; keep newest per **ISO week × 4**;
keep newest per **calendar month × 12**; **the newest verified backup can
never be expired** — if no verified backup exists, the newest artifact is
protected and a warning is emitted.

Every run prints the retention plan. Deletion happens only with
`--retention-apply` (workflow input `retention_apply: true`), and deletes the
artifact **and** its `.sha256` sidecar. Dry-run is the default.

## 6. Failure handling

| Stage        | On failure                                                                                               | Operator action                                                                                                        |
| ------------ | -------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `config`     | exit 2, message names the missing secret                                                                 | set/rotate the secret                                                                                                  |
| `database`   | exit 1, no upload happens                                                                                | check `BACKUP_DATABASE_URL` (pooler vs direct host), role privileges                                                   |
| `storage`    | exit 1 — **no upload** (a database-only artifact when storage was configured is never silently produced) | check Storage service key; or dispatch again with `no_storage: true` knowingly                                         |
| `encryption` | exit 1 — **no upload**                                                                                   | check the key format                                                                                                   |
| `upload`     | exit 1                                                                                                   | destination creds/limits (see destinations doc)                                                                        |
| `verify`     | exit 1; artifact **was** uploaded but is untrusted                                                       | inspect logs; artifact remains for forensics; never counted as a recovery point (ledger records `uploaded-unverified`) |
| `retention`  | logged, never fatal, never deletes on error                                                              | review output                                                                                                          |

Failures are visible in the Actions UI and in `/admin/backup` (once the ledger
migration is applied and `BACKUP_RUNS_REST_URL` is set). There is **no
notification channel to customers or third parties** — owner-visible only.
If the cron is re-enabled later and GitHub Actions itself is down, the schedule silently does nothing; check
the dashboard weekly until the first off-site backup is verified.

## 7. Recovery

Follow `docs/backup-recovery-runbook-2026-12-01.md`. Never restore into
production. The restore tool (`scripts/backup/restore.mjs`) refuses:

- any target URL containing the production project ref,
- a target equal to `BACKUP_DATABASE_URL`,
- a non-empty target without `--wipe-target`,
- any run without `--confirm disposable`.

## 8. Key rotation

1. Generate a new key; update the GitHub secret; from that date new backups
   use the new key.
2. Old artifacts remain decryptable only with the old key — keep the old key
   in the password manager until monthly retention has cycled past all
   old-key artifacts (or re-encrypt: download, decrypt, re-encrypt, re-upload;
   requires a maintenance window and owner approval).
3. Record the rotation in this file (date, actor).

Rotations: none yet.

## 9. Testing

| Layer                                                                              | Command                                                                  | Status (2026-12-01)                                                   |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | --------------------------------------------------------------------- |
| Unit: crypto/retention/manifest/storage-mock/github-mock                           | `node scripts/backup/test/*.test.mjs`                                    | PASS                                                                  |
| Local disposable-PG integration (real migrations, RLS, row counts, auth-exclusion) | `PGBIN=<pg16 binaries> bash scripts/backup/test/local-pg-integration.sh` | PASS (pgserver 16.2)                                                  |
| Supabase disposable-project drill                                                  | runbook §2                                                               | **PENDING — owner authorisation required**                            |
| Production restore                                                                 | —                                                                        | **NOT AUTHORISED, EVER (without explicit owner written instruction)** |

## 10. Known limitations & honest gaps

- GitHub Actions cron can be delayed or skipped; it is a scheduler, not an SLA.
- The `growth_backup_runs` ledger requires migration
  `20261201000005_backup_runs.sql` (proposed, not applied) and writes with the
  service key; until then the dashboard shows “ledger not readable”.
- Storage restore verifies bytes/checksums, not Supabase Storage _policy_
  semantics — those are re-verified in the disposable drill.
- `storage` schema DDL/data from pg*dump may collide with an existing
  Supabase `storage` schema on the target; the restore tool therefore loads
  `--schema=public` (+ best-effort migration history). Storage \_metadata*
  (buckets/object rows) is expected to come back via the Storage API path;
  verify in the drill.
- auth users are not recoverable by definition (owner decision). The recovery
  runbook documents the **placeholder-first** restore (pre-insert an
  `auth.users` identity shell for the owner's UUID — nine NOT NULL FKs depend
  on it) followed by password conversion via the Auth Admin API; never an
  email-based reset inside this runbook.
- Restore is `--single-transaction`: any FK/type/schema mismatch rolls the
  whole public-schema restore back atomically instead of leaving a partial target.
