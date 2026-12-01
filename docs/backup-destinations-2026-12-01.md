# KERIFEM Backup & Recovery System — destination options (2026-12-01)

Owner decision (2026-12-01): build the pipeline against a local development
destination, and prepare **documented** adapters for GitHub Releases,
Backblaze B2 and Cloudflare R2. **No accounts are created, no credentials are
requested, no paid services are provisioned, and no production backup is
executed by any of this.** Local results are not proof of off-site backup.

All figures checked 2026-11-28/2026-12-01 against provider documentation and
pricing pages. Free-tier terms change; re-check before choosing.

## Comparison

|                        | **GitHub Releases** (private repo)                                                                                                                       | **Backblaze B2**                                                                                 | **Cloudflare R2**                                                                  |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| Free storage           | none included per repo, but no total-size or bandwidth cap on a _release_; practical limit is per-asset                                                  | 10 GB, always free                                                                               | 10 GB-month, free                                                                  |
| Max object/asset size  | **2 GiB per asset**; max 1,000 assets per release; no total cap, no bandwidth cap [^gh]                                                                  | 10 GB single-part? No hard small limit; multipart for large files (recommended > 5 GB)           | 5 GiB per single PUT; multipart for larger                                         |
| Free egress            | free (unlimited bandwidth on release assets, incl. private repos for collaborators)                                                                      | free up to 3× average stored data / month, then $0.01/GB [^b2]                                   | free, uncapped [^r2]                                                               |
| API cost               | REST API 5,000 req/h per token                                                                                                                           | Class A/B/C free; Class D free ≤ 2,500/day                                                       | 1M Class A + 10M Class B ops/month free                                            |
| Compliance             | SOC 2 / GDPR on GitHub                                                                                                                                   | 11 nines durability; SSE (managed or customer key); object lock/WORM governance+compliance       | S3-compatible; jurisdiction choices; free egress                                   |
| Setup effort           | none beyond a PAT + private repo                                                                                                                         | account + bucket + application key with `readWrite` on one bucket                                | account + bucket + R2 API token                                                    |
| Cost if exceeded       | still $0 (repo quotas are soft, but repo > 5 GB recommended max strongly)                                                                                | $0.00695/GB-month above 10 GB                                                                    | $0.015/GB-month above 10 GB + $4.50/M Class A above free                           |
| Fit for this workload  | excellent (35–200 MB encrypted artifacts, 1/day)                                                                                                         | excellent (10 GB covers years of backups)                                                        | excellent (10 GB covers years)                                                     |
| **Risks**              | release assets in _any_ repo readers can list; token must stay read-only-scoped for downloads and write-scoped for CI; repo visibility must stay private | over-quota storage billed automatically if payment method on file; key leak = full bucket access | over-quota billed; token must be bucket-scoped; free tier is Standard storage only |
| Adapter status in repo | implemented + unit-tested (mock)                                                                                                                         | documented stub (fails closed)                                                                   | documented stub (fails closed)                                                     |

[^gh]: GitHub Docs — "About releases": up to 1,000 assets per release; each file under 2 GiB; no limit on total size or bandwidth.

[^b2]: Backblaze B2 pricing, checked 2026-11-28: first 10 GB always free; egress free up to 3× stored per month, then $0.01/GB; Class A/B/C API calls free; Class D $0.004/10k with first 2,500/day free; lifecycle rules; SSE-B2 and SSE-C; object lock (WORM).

[^r2]: Cloudflare R2 pricing, checked 2026-11-28: Standard storage $0.015/GB-mo, free tier 10 GB-month + 1M Class A + 10M Class B ops + free uncapped egress; free tier applies to Standard storage only.

## Recommended posture (owner to approve)

Primary (zero budget): **GitHub Releases on a private repo** — for the
expected artifact sizes this is entirely free and already has an independent
infrastructure home from Supabase. Secondary: **Backblaze B2** (10 GB free,
WORM-capable) as an independent second copy — gives 3-2-1-ish coverage
without cost. Cloudflare R2 is equally suitable; pick whichever the owner
already has an account for.

Nothing in this document provisions anything. Selecting a destination and
adding secrets is an explicit owner action.

## Setup — GitHub Releases (SELECTED by owner 2026-12-01, subject to F9 gate)

Owner decision 2026-12-01: GitHub Releases on a **new, dedicated, private**
repository is the intended primary destination. Nothing is provisioned yet.
The F9 safety gate (below) is implemented and unit-tested; it fails CLOSED
before any upload is permitted.

### Hard requirements (verified in code, fail-closed)

`scripts/backup/lib/destinations.mjs → assertBackupRepoSafe()` throws — and
`scripts/backup/backup.mjs` aborts the run before `put()` — unless ALL of
the following hold:

1. `BACKUP_GITHUB_REPO` is **not** the application repository
   (`FEMZYKENTLTD/KERIFEM-DIGITAL-VENTURES`, or `$GITHUB_REPOSITORY` in CI).
   Backups live in a separate, dedicated repository.
2. `BACKUP_GITHUB_TOKEN` is a **fine-grained PAT** (`github_pat_…`). Classic
   PATs (`ghp_…`) and other opaque tokens are refused. Scope: that one
   repository only, **Contents: read and write**. No other permissions.
   (Fine-grained PATs expire — set expiry ≤ 90 days and calendar a rotation;
   GitHub does not let the API introspect a PAT's granted permissions, so the
   UI step is part of the gate procedure, not code.)
3. Authenticated `GET /repos/{repo}` succeeds and reports `private: true`
   (and `visibility: 'private'` when present). Unverifiable/public ⇒ refuse.
4. Unauthenticated `GET /repos/{repo}` does NOT return HTTP 200.

`verifyAssetNotPublic()` runs after upload + read-back verification: an
unauthenticated `GET /repos/{repo}/releases/assets/{id}` (Accept
octet-stream) MUST NOT return HTTP 200. If it does, verification is revoked,
the run is marked failed, and the artifact must be treated as exposed.

Unit tests: `scripts/backup/test/github-releases.test.mjs` covers all of the
above against an in-process mock — zero real GitHub calls.

### Operator steps (owner actions only)

1. Create a **private** repository, e.g. `FEMZYKENTLTD/kerifem-backups`.
   Do NOT make it public and do NOT enable forks. Backups must NEVER share
   the application repository.
2. Create a fine-grained PAT scoped to that repo only: **Contents: read and
   write**. Nothing else. Set an expiry ≤ 90 days.
3. In the application repository → Settings → Secrets and variables → Actions:
   - `BACKUP_GITHUB_REPO` = `FEMZYKENTLTD/kerifem-backups`
   - `BACKUP_GITHUB_TOKEN` = the PAT
   - `BACKUP_DESTINATION` = `github-releases`
4. Workflow dispatch (manual) uploads to the `backups` release tag (created
   on first run). Assets are named per the UTC stamp.
5. Retention is enforced by the workflow’s dry-run/apply logic against the
   `.kern` asset listing — **not** by GitHub. Retention deletes re-run the
   F9 gate first (fail-closed).
6. After the first real upload, confirm on github.com INCOGNITO that neither
   `https://github.com/{repo}` nor the asset URL resolves without login.

**Note:** the scheduled daily cron is SUSPENDED (owner decision 2026-12-01)
until a destination is provisioned, credentials are configured and one
off-site backup has been verified end-to-end. Manual dispatch only.

## Setup — Backblaze B2 (if approved)

1. Create a B2 account; create one bucket, e.g. `kerifem-backups`, private.
2. Create an **application key scoped to that bucket only** (read+write).
3. Secrets: `B2_KEY_ID`, `B2_APP_KEY`, `B2_BUCKET`, optional `B2_S3_ENDPOINT`.
4. The adapter in `scripts/backup/lib/destinations.mjs` is a fail-closed stub
   until these exist; implementing it means adding the S3-signed PUT/GET/LIST
   calls — no new services required. Budget impact if storage exceeded:
   $0.00695/GB-month, so set a **budget alert** in B2 if a card is attached.
5. Prefer enabling **Object Lock (compliance)** on the bucket for anti-tamper —
   then even a leaked key cannot delete backups inside the retention window.

## Setup — Cloudflare R2 (if approved)

1. Create R2 in the owner’s Cloudflare account; create bucket `kerifem-backups`.
2. Create an R2 **API token scoped to that bucket** (Object Read & Write).
3. Secrets: `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`.
4. Adapter is a fail-closed stub until then; implementation is S3-compatible
   PUT/GET/LIST. Free tier covers 10 GB-month; overage is billed, so keep an
   eye on storage if a card is attached.

## What "configured" means here

The admin dashboard (`/admin/backup`) and the workflow treat a destination as
configured **only** when its secrets are present in GitHub Actions. The
application (Vercel) never holds backup credentials. A destination that is not
configured is reported as such — never as "working".

## Verification after any destination is enabled

1. Dispatch the workflow (`workflow_dispatch` or the admin button) once with
   `destination: <chosen>` and confirm the run is green.
2. Confirm the artifact appears in the destination with the `.kern` name.
3. Confirm `.github/workflows/backup.yml` evidence artifact contains a
   `verify_detail` of the form _read-back sha256 ok; decrypt round-trip ok;
   manifest verified_.
4. Only then treat that destination as an off-site copy. The
   disposable-project restore drill (see
   `docs/backup-recovery-runbook-2026-12-01.md`) is still required before any
   disaster-recovery claim.
