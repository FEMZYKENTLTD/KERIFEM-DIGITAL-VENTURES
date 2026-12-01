# KERIFEM Backup & Recovery System — disposable-project restore runbook (2026-12-01)

**Status: PENDING — owner authorisation required.**
No disposable Supabase project has been created, no production backup has been
executed, and nothing in this document has been run against any Supabase
instance. It exists so the drill can be executed reproducibly when the owner
approves.

**Target rule (non-negotiable):** restore happens into a **separate, disposable
Supabase project** — never into production (`enhvqlqsuulfjyvmqxxv`). The restore
tool refuses the production ref outright.

## 0. What this verifies

- the encrypted artifact decrypts with `BACKUP_ENCRYPTION_KEY`;
- the manifest’s sizes/SHA-256s match the payload;
- the dump restores: tables, indexes, constraints, triggers, functions, RLS,
  grants, migration history;
- row counts match source evidence for every probed table;
- Storage bytes return with matching checksums;
- GrowthOS is actually usable on the restored instance (owner smoke test);
- the auth re-onboarding step works (owner creates the owner account again).

**What it is not:** it is not a production restore, and passing it is not
proof that any _particular_ production backup is good until that backup has
been read back and verified.

## 1. Prerequisites (owner actions)

1. Decision on off-site destination (see
   `docs/backup-destinations-2026-12-01.md`) and its secrets in GitHub.
2. One scheduled or manual workflow run to produce a **verified** artifact
   (dashboard → “Dispatch backup workflow”, or Actions tab).
3. Create a **new** Supabase project (e.g. `kerifem-restore-drill-2026-12`) in
   the same org. Free tier is sufficient. Do not reuse any real project.
4. Note its ref: `<drill-ref>`. Do NOT save it in git or chat.
5. `BACKUP_ENCRYPTION_KEY` available locally on the operator machine
   (`openssl rand` copy from the password manager). **Never paste it into
   tickets, PRs, or chat.**

## 2. Drill steps

All commands run on the operator’s machine from the repo root.

```bash
# 0) Artifact: download the verified .kern (+ .sha256) from the destination
#    (e.g. GH release asset) to ./drill/ — keep it out of git.
mkdir -p drill && mv ~/Downloads/kerifem-backup-*.kern* drill/

# 1) Session-pooler URL of the DRILL project (Settings → Database)
export DRILL_URL='postgresql://postgres.<drill-ref>:<password>@aws-0-eu-central-1.pooler.supabase.com:5432/postgres'
export BACKUP_ENCRYPTION_KEY='<64-hex>'   # from password manager, this shell only

# 2) Restore (refuses production ref and non-throwaway targets)
node scripts/backup/restore.mjs \
  --artifact drill/kerifem-backup-<stamp>.kern \
  --target-url "$DRILL_URL" \
  --confirm disposable --wipe-target --skip-storage
```

Expected console evidence (also written to `recovery-report-<stamp>.md`,
which is **git-ignored by design**):

- `artifact sha256 verified against ….sha256`
- `bundle decrypted and verified (N files, backup_id=…)`
- `database restored via pg_restore (schema=public)`
- `tables: source=34 target=34; policies: source=… target=…; functions: source=… target=…`
- `row counts match the backup evidence for every probed table`

3. **Storage restore.** Point the Storage API client at the drill project:
   ```bash
   export BACKUP_STORAGE_BASE_URL='https://<drill-ref>.supabase.co'
   export BACKUP_STORAGE_SERVICE_KEY='<drill service/secret key>'
   node scripts/backup/restore.mjs --artifact drill/<artifact>.kern \
     --target-url "$DRILL_URL" --confirm disposable --skip-storage=false
   ```
   (restore.mjs performs the Storage phase automatically when
   `storage/storage-manifest.json` is present in the bundle and Storage env is
   configured; `--skip-storage` skips only that phase.)
4. **Verification battery** (runbook §3) — all inside the drill project.
5. **Auth re-onboarding** (§4).
6. **Cleanup** (§5) — delete the drill project.

## 3. Post-restore verification battery (drill project)

| #    | Check                 | How                                                                        | Pass criteria                              |
| ---- | --------------------- | -------------------------------------------------------------------------- | ------------------------------------------ | --- | --- | ---------------------------------------------------------------------- | ---------------------------- |
| 3.1  | Table inventory       | `select table_schema                                                       |                                            | '.' |     | table_name from information_schema.tables where table_schema='public'` | matches source evidence list |
| 3.2  | Row counts            | per-table counts vs backup evidence                                        | equal                                      |
| 3.3  | RLS enabled           | `select count(*) from pg_class c join pg_namespace n on … relrowsecurity`  | equal to source count                      |
| 3.4  | Policies              | `select count(*) from pg_policies where schemaname='public'`               | equal                                      |
| 3.5  | Functions             | `select count(*) from pg_proc … nspname='public'`                          | equal                                      |
| 3.6  | Indexes / constraints | counts vs evidence                                                         | equal                                      |
| 3.7  | Migration history     | `select count(*), max(version) from supabase_migrations.schema_migrations` | ≥ source count, same max                   |
| 3.8  | Extensions            | `select extname from pg_extension`                                         | same set                                   |
| 3.9  | GrowthOS smoke        | sign in as owner; open pipeline, a proposal, a project, documents          | all load                                   |
| 3.10 | Document download     | open a restored GrowthOS document                                          | bytes hash matches `storage-manifest.json` |
| 3.11 | Owner-only guard      | signed-out access to /admin                                                | redirect to sign-in                        |
| 3.12 | Trigger sanity        | create a test prospect, delete it via UI                                   | audit rows appear/disappear as designed    |

Attach query outputs to the drill report; record timings (restore duration)
for the RPO/RTO estimate.

## 4. Auth re-onboarding (required — auth schema is excluded)

The backup deliberately carries **no** auth users. After the DB restore:

1. In the drill project: Authentication → Users → **Add user** →
   `femzykenterprisesltd@gmail.com` with a strong temporary password,
   _Auto Confirm User_ enabled.
2. Sign in to the drill project’s deployment (or temporarily point the
   drill’s env at it — never the production Vercel env vars).
3. Confirm `growth_is_owner()` gates pass (owner pages render).
4. Rotate/destroy the temporary password after the drill.

**Production implication:** in a real disaster, losing the project means
recreating the owner account exactly this way. The data belongs to the user;
the auth identity is small and intentionally reproducible.

## 5. Cleanup

1. Delete objects in the drill Storage buckets (if any were restored).
2. Delete the drill project entirely (Settings → General → Delete project).
3. `rm -rf drill/` and clear shell history entries containing `DRILL_URL` /
   `BACKUP_ENCRYPTION_KEY` (`history -c` or delete the line).
4. Record the drill outcome in `docs/backup-acceptance-2026-12-01.md` —
   **do not** claim recovery capability until every check in §3 passes and
   §4 is done.

## 6. Expected evidence pack

- `recovery-report-<stamp>.md` (git-ignored): artifact hash, manifest hash,
  restore log, table/policy/function/row-count comparisons, RLS probe
  results, storage object checksum comparison, smoke-test notes, drill
  duration, cleanup confirmation, date, operator.
- Link to the GitHub Actions run that produced the verified artifact.

## 7. Failure handling during the drill

- Artifact won’t decrypt → wrong key or corrupt artifact; fetch again from
  destination; if still failing, that backup is **not** usable — treat as a
  failed backup drill and open an incident review (no papering over).
- pg_restore errors with “already exists” on storage schema → expected when
  the target has native Storage; the tool only restores `--schema=public` —
  ensure you did not bypass that.
- Row-count mismatch → capture both counts; do not delete the drill project;
  compare against a second artifact if one exists; escalate to code review of
  the dump selection before any reliance.
- Storage upload fails on MIME/policy → record; storage restore must be
  re-tested independently; do not sign off the drill.

## 8. Cost

Free-tier Supabase project + GitHub runner minutes + local bandwidth:
**₦0 expected.** If the drill project must be upgraded for any reason, stop
and get owner approval first.
