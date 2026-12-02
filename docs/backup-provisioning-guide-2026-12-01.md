# KERIFEM Backup — Owner Provisioning Guide (GitHub Releases destination)

**Date:** 2026-12-01 · **Destination (owner decision):** GitHub Releases on a **new, dedicated, PRIVATE** repository `FEMZYKENTLTD/kerifem-backups`
**Who does what:** everything in this guide is performed by the **owner** in the browser / on the owner's machine. This document does **not** create the repository, does **not** create or paste any credential, and the assistant **cannot and will not** do either. The scheduled cron stays **SUSPENDED**. Migrations 000001–000005 stay **unapplied**. PR #35 stays **open and unmerged**.
**Order of operations:** Part 1 (repo) → Part 2 (token) → Part 3 (secrets) → Part 4 (key custody) → Part 5 (validation with a NON-production test asset) → **owner explicit authorisation** → only then the first production backup (Part 6). Skipping Part 5 is not permitted.

> Name check note: from this sandbox, `gh repo view FEMZYKENTLTD/kerifem-backups` returns _"Resource not accessible by integration"_ (expected for a repo that does not exist or is private) — availability cannot be confirmed from here; confirm at creation time in Part 1. Likewise, secret **values** can never be read back by anyone, including this tooling; secret **names** list was refused by GitHub (HTTP 403, least privilege). The owner verifies the secrets exist.

---

## Part 1 — Create the repository (owner, browser)

1. Go to https://github.com/organizations → **FEMZYKENTLTD** → **New repository** (or https://github.com/new with owner **FEMZYKENTLTD**).
2. **Repository name:** `kerifem-backups` — exactly this (it is referenced by secrets and docs; changing it later breaks the gate and docs).
3. **Description:** `Encrypted KERIFEM GrowthOS backup artifacts (AES-256-GCM). Not the application repository. No public access.`
4. **Visibility:** **Private**. No exceptions, no "internal", no "public" — ever.
5. **Initialize:** choose "Add a README file" (avoids empty-repo edge cases when the first release is auto-created). README content can be a single line: `Backup release assets for KERIFEM GrowthOS. See private ops docs. No public access.` Do **not** add .gitignore or license unless you want them; they do nothing for security.
6. **Do NOT** check "Template repository". **Do NOT** enable **Allow forking** (Settings → General → uncheck). Under Settings → General also disable **Wikis**, **Issues** (or keep Issues if you want an ops log — owner's call; zero security value either way), **Discussions**, **Projects** (reduce surface).
7. **Separation rule (mandatory):** application code never lives or is committed here; this repo holds exactly one `backups` release tag with `.kern` artifacts and `.kern.sha256` sidecars. The F9 gate in code refuses to back up into the application repository, and this guide assumes the name is respected.
8. **Object format:** the repository will be created in **GitHub's standard format** — GitHub does not support SHA-256 object-format repositories today (UI/API/docs offer no option; see `docs/backup-sha256-repo-compatibility-2026-12-01.md`). This does **not** weaken backup integrity: authenticity comes from AES-256-GCM + per-file SHA-256 verification, not from git's object hash. Do not attempt workarounds.
9. **Membership:** only org owners/members with a need should see it. No outside collaborators. No deploy keys. No other Actions workflows may be added here (delete/disable any that appear).
10. Optional hardening: Settings → Branches → protect `main` (require PR) — prevents accidental direct commits destroying the release-less main history; low value for artifacts, owner's call.
11. Verify in an **incognito** window: `https://github.com/FEMZYKENTLTD/kerifem-backups` → expect **404**. If it renders, STOP (see Part 5.4 abort).

## Part 2 — Fine-grained personal access token (owner, browser)

1. https://github.com/settings/personal-access-tokens/new
2. **Token name:** `kerifem-backups-ci` · **Description:** `KERIFEM GrowthOS backup uploads — scope: kerifem-backups only, Contents read/write`
3. **Resource owner:** **FEMZYKENTLTD** (the org, not your personal account).
4. **Expiration:** ≤ **90 days**. Calendar the rotation date in your password manager. On expiry, backups fail at the F9 gate — loudly, not silently.
5. **Repository access:** **Only select repositories** → tick **only** `kerifem-backups`. Never "All repositories".
6. **Permissions → Repository permissions:**
   - **Contents: Read and write** (release assets are managed under contents)
   - **Metadata: Read-only** (auto-included)
   - **Everything else: No access** — explicitly: not Actions, not Workflows, not Administration, not Secrets, not Pull requests, not Issues, not Webhooks.
7. Click **Generate token**, copy it **once**, and paste it directly into the `BACKUP_GITHUB_TOKEN` secret in Part 3. Never into chat, e-mail, screenshots, `.env` files committed to git, or notes. If it was ever visible on screen-share, revoke and regenerate.
8. Why not classic: classic `repo` grants full read/write to **every repo** the account can reach — the opposite of least privilege. The code-level gate **refuses** classic PATs (`ghp_…`) and any token without the `github_pat_` prefix (F9, `assertBackupRepoSafe`).
9. Honest limitation: GitHub's API cannot introspect a fine-grained PAT's granted permissions, so the Contents-R/W + single-repo scope is enforced by the steps above (verified by the owner at creation) — the code gate enforces token _shape_ and _repository visibility_, not the grant list. The Part 5 validation proves the token can do what the backup needs — and nothing more was granted to do anything else with.

## Part 3 — Actions secrets on the APPLICATION repository (owner, browser)

Path: `FEMZYKENTLTD/KERIFEM-DIGITAL-VENTURES` → **Settings → Secrets and variables → Actions → New repository secret**. Names must match exactly (case-sensitive):

| Secret name                 | Format / value                                                                                                                                              | Purpose & custody                                                                                                                                                                                                                                 |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `BACKUP_DESTINATION`        | `github-releases`                                                                                                                                           | Explicit; the workflow falls back to this when dispatch passes nothing (F1). Not secret in content — still stored as a secret per workflow hygiene.                                                                                               |
| `BACKUP_ENVIRONMENT`        | `local` / `staging` / `production` (default `local`)                                                                                                        | Mandatory for provenance (F10): the workflow sets `production`; local runs default to `local`. Class (`test`/`production`) derives from it. Invalid values are a hard error.                                                                      |
| `BACKUP_GITHUB_REPO`        | `FEMZYKENTLTD/kerifem-backups`                                                                                                                              | owner/name only — no protocol, no trailing slash, exact case.                                                                                                                                                                                     |
| `BACKUP_GITHUB_TOKEN`       | `github_pat_…` (Part 2 PAT)                                                                                                                                 | Uploads/downloads/deletes assets. Workflow-only; never in the app bundle (build env unaffected).                                                                                                                                                  |
| `BACKUP_ENCRYPTION_KEY`     | 64 lowercase hex chars (`openssl rand -hex 32`)                                                                                                             | AES-256-GCM key for every artifact. See Part 4. **The asset whose loss = total data loss.**                                                                                                                                                       |
| `BACKUP_DATABASE_URL`       | Supabase **Session Pooler** URI, e.g. `postgresql://postgres.enhvqlqsuulfjyvmqxxv:<url-encoded-password>@aws-0-eu-west-1.pooler.supabase.com:5432/postgres` | Read path for `pg_dump` in CI. The **direct** host is IPv6-only — runners cannot route to it; use the pooler. This is a production credential: URL-encode the password; consider a dedicated read-only role (optional hardening, owner's choice). |
| `SUPABASE_URL`              | `https://enhvqlqsuulfjyvmqxxv.supabase.co`                                                                                                                  | Project URL for Storage snapshot + manifest label.                                                                                                                                                                                                |
| `SUPABASE_SERVICE_ROLE_KEY` | service-role JWT **or** `SUPABASE_SECRET_KEY` (new `sb_secret_…`)                                                                                           | Storage snapshot read; ledger writes. Full-privileged — store as secret; rotate on staff change.                                                                                                                                                  |
| `BACKUP_RUNS_REST_URL`      | `https://enhvqlqsuulfjyvmqxxv.supabase.co/rest/v1/growth_backup_runs`                                                                                       | Optional until migration 000005 is approved+applied; without it the run records `recorded: 'skipped (…)'` — backup still succeeds, ledger stays empty.                                                                                            |

Rules: GitHub never shows secret values after save; rotation = create new value → save → next run verifies itself via the F9 gate; delete old values immediately. Secrets are scoped to Actions of **this** repository only; they are not available to PRs from forks (no fork PRs exist/appear — watch for that; the backup workflow also has no `pull_request` trigger).

## Part 4 — Encryption-key custody (owner)

1. Generate on your own machine (never on CI): `openssl rand -hex 32` → 64 hex chars. Nothing else is valid; the config gate rejects other formats.
2. Store in your password manager: vault entry **"KERIFEM backup encryption key (AES-256-GCM)"** with the creation date, the purpose line above, and the rule **"KEEP until the last artifact encrypted with it is deleted"**. Optional second copy: sealed paper in a safe. Never in the repo, this chat, e-mail, screenshots, CI logs, tickets.
3. Loss = **every backup is permanently unreadable** (GCM; no recovery escrow exists by design). Suspected leak = generate a new key, re-run a backup, then treat all artifacts encrypted with the old key as plaintext-equivalent (rotate by re-backing-up; optionally delete old artifacts after verifying replacements; retention apply is a separate approval).
4. Rotation: add the new key as `BACKUP_ENCRYPTION_KEY` (overwriting the secret value), run one backup, confirm verify=true, THEN retire the old key only after old-key artifacts reach end of retention. Keep a note of which key era produced which artifact (creation date is enough).
5. The pipeline never writes the key anywhere: verified by reading every log site in `backup.mjs`/`restore.mjs` — logs carry hashes, sizes, statuses only; `backup-summary.json` (30-day artifact) carries no URLs with credentials or key material.

## Part 5 — Real-destination VALIDATION (non-production test asset ONLY)

Purpose: prove repo privacy → token → upload → read-back → decrypt → anonymous denial → retention safeguards **before** any production backup is authorised. Uses a throwaway local PG16 fixture with fake rows. **No production data, no production Storage, no production database connection.** Run on an isolated machine, not in CI.

### 5.1 Fixture database (one-time, throwaway)

```
pg_ctl … (or) python3 -m pgserver ./.pgfixture     # any local PG16
psql "$FIXTURE_URL" -f scripts/backup/test/local-pg-fixture.sql
psql "$FIXTURE_URL" -c '\dt public.*' | head
```

Use the fixture, never `enhvqlqsuulfjyvmqxxv` anywhere in this part. **Check the URL twice.**

### 5.2 Environment (private file, chmod 600, never committed)

```
export BACKUP_DATABASE_URL='postgresql://postgres@127.0.0.1:<fixture-port>/postgres'
export BACKUP_ENCRYPTION_KEY='<the Part 4 production key>'     # same key = proves your custody path; fixture data is throwaway
export BACKUP_GITHUB_REPO='FEMZYKENTLTD/kerifem-backups'
export BACKUP_GITHUB_TOKEN='github_pat_…'                       # Part 2 token
export BACKUP_DESTINATION='github-releases'
export BACKUP_ENVIRONMENT='local'                               # MANDATORY (F10): class derives to 'test'; production requires 'production' + explicit ref
export BACKUP_PROJECT_REF='fixture-local-validation'            # machine-readable, lands in the manifest provenance
env | grep -E 'enhvqlqsuulfjyvmqxxv'                             # MUST print nothing except nothing —
```

(`SUPABASE_*` left unset ⇒ Storage snapshot skipped with `--no-storage`; never point validation at production Storage.)

### 5.3 Run the validation backup

```
node scripts/backup/backup.mjs --destination github-releases --no-storage
```

**Expected output (every line matters):**

- `stage=upload repo-gate ok — FEMZYKENTLTD/kerifem-backups private (unauthenticated HTTP 404)` — if this fails: STOP. Repo not private / not reachable / token wrong / name wrong. Fix Part 1/2 and re-run; do not proceed on any other error path.
- `stage=manifest provenance — environment=local backup_class=test project_ref=fixture-local-validation migration_version=… workflow_run_id=local` — if it prints `production` here, STOP and check your env.
- `stage=upload ok` · `stage=verify ok — read-back sha256 ok; decrypt round-trip ok; manifest verified (… files)` · `stage=verify public-access probe ok — unauthenticated HTTP 404`
- `stage=retention dry-run — keep N, expire M, protected=…` and `applied: false` (deletion NEVER happens without explicit `--retention-apply`)
- Final JSON: `"ok": true, "verified": true`, artifact `kerifem-backup-<UTC>.kern`
- In the private repo → Releases → tag `backups` → two assets: `….kern` and `….kern.sha256`

### 5.4 Anonymous-access denial (owner, incognito, logged OUT of GitHub)

```
curl -s -o /dev/null -w 'repo: %{http_code}\n'        https://github.com/FEMZYKENTLTD/kerifem-backups           # expect 404
curl -s -o /dev/null -w 'release: %{http_code}\n'     https://github.com/FEMZYKENTLTD/kerifem-backups/releases/tag/backups   # expect 404
curl -s -o /dev/null -w 'asset: %{http_code}\n' -H 'Accept: application/octet-stream' \
     https://api.github.com/repos/FEMZYKENTLTD/kerifem-backups/releases/assets/<ASSET_ID>                       # expect 404
```

**Any 200/302-to-content = ABORT.** The repo/asset is exposed: make it private immediately (or delete the assets and the release), treat the artifacts as compromised, and stop — no production backup until resolved. Record the three codes.
(The workflow already enforces this probe at upload time; the incognito pass is the human gate — both are required.)

### 5.5 Independent decrypt-and-restore proof (still fixture data)

```
node scripts/backup/restore.mjs --target-url 'postgresql://…<second empty scratch db>' --confirm disposable --expect-environment local --expect-backup-class test
# (defaults accept test-class artifacts; shown explicitly. A REAL production artifact later requires:
#  --expect-environment production --expect-project-ref enhvqlqsuulfjyvmqxxv)
```

Expected: tar confinement pass → restore into EMPTY scratch DB (refuses production ref) → row counts / unicode / RLS probes pass → `recovery-report-*.md` written (contains no refs). Delete the scratch DB afterwards. **Never** point this at production — `restore.mjs` refuses the production ref; do not bypass with wipe flags.

### 5.6 Retention safeguard check (live, read-only)

Run 5.3 once more. Confirm the dry-run listing shows the fixture artifacts and prints `applied: false`; confirm the two runs both report their own artifacts as `protected` candidates. Do **not** use `--retention-apply`. If fixture artifacts must later be deleted, that is a separate explicit approval with the exact asset names copied from the runs — delete only those, plus their sidecars.

### 5.7 Record the evidence

Append to `docs/backup-acceptance-2026-12-01.md` (owner or on owner's say-so): UTC stamps, artifact names + `sha256`, `size_bytes`, gate output, incognito HTTP codes, `uuid`/run ids, who ran it, PASS/FAIL per step.

**Part 5 gate for production:** every sub-step PASS + evidence recorded. Anything less = production backup stays unauthorised.

## Part 6 — How the first PRODUCTION backup is distinguished from test backups

| Marker                                               | Test/validation artifacts                                                                      | First production backup                                                                                                             |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Manifest `project_ref` (inside encrypted bundle)     | `fixture-local-validation` (or null)                                                           | `enhvqlqsuulfjyvmqxxv` (workflow hardcodes `BACKUP_PROJECT_REF`)                                                                    |
| Manifest `provenance` (F10, format kerifem-backup/2) | `environment=local`, `backup_class=test`, `workflow_run_id=local/null`                         | `environment=production`, `backup_class=production`, `workflow_run_id=<GitHub Actions run id>` (auto from `GITHUB_RUN_ID`)          |
| Manifest `migration_version`                         | fixture last-applied version                                                                   | production live last-applied version (probed at dump time)                                                                          |
| Origin                                               | local `node scripts/backup/backup.mjs` on an isolated machine, `--no-storage`, kind=`database` | GitHub Actions dispatch of `backup.yml` on the agreed ref, kind=`full` when Storage included (else `database`)                      |
| Provenance record                                    | acceptance-doc entry from Part 5 (artifact names + sha256 + UTC)                               | first run after the owner's explicit "production backup authorised"; recorded the same way end-to-end                               |
| Ledger row (after 000005 is applied)                 | not written (local run, `BACKUP_RUNS_REST_URL` unset)                                          | one `growth_backup_runs` row, `destination=github-releases`, `status=verified` (or explicit `failed`)                               |
| Release tag assets                                   | `kerifem-backup-<UTC>.kern` + sidecar — identical naming scheme                                | identical naming scheme — the distinguishing data is in the encrypted manifest + the recorded acceptance evidence, not the filename |

Caveats, stated plainly:

- Production vs test is now **machine-readable inside the artifact** (`provenance.environment` / `backup_class` / `workflow_run_id` / `migration_version`), set deterministically from `BACKUP_ENVIRONMENT` (class = production iff environment=production; anything else ⇒ `test`). A production artifact cannot be minted by a local run (local default), and a production artifact refuses a default restore — it demands matching `--expect-environment production --expect-project-ref`. The authoritative distinguisher is therefore the encrypted manifest itself; recorded run provenance (this doc / the acceptance log) is the human cross-check; GitHub audit history shows who uploaded what, when.
- The ledger (once 000005 is applied) strengthens this: workflow runs land in `growth_backup_runs` with timestamps and hashes; local validation runs do not. But the ledger alone does **not** carry `project_ref`.
- The ledger (once 000005 is applied) records workflow production runs with timestamps and hashes; local validation runs never reach it (no `BACKUP_RUNS_REST_URL` locally). An unencrypted filename distinguisher (e.g. `kerifem-test-…` prefix) remains available as a small optional change — request it explicitly if wanted; it is a deliberate design decision, not an oversight.
- The first production backup is a separate, explicit authorisation. The cron stays suspended until: destination provisioned (Parts 1–4) → validation PASS (Part 5) → owner authorises and the backup succeeds and is verified → owner decides on cron re-enablement.

## Do-not list (until you say otherwise)

- No cron re-enablement, no production backup via the workflow, no `--retention-apply`, no deletion of any asset, no migration application, no PR #35 merge, no Vercel promotion, no repository creation by the assistant, no credential generation by the assistant.
