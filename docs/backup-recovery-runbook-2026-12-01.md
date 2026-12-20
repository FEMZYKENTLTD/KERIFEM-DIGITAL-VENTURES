# KERIFEM Backup & Recovery System — disposable-project restore runbook (2026-12-01)

**Status: PENDING — owner authorisation required.**
No disposable Supabase project has been created, no production backup has been
executed, and nothing in this document has been run against any Supabase
instance. It exists so the drill can be executed reproducibly when the owner
approves.

**Target rule (non-negotiable):** restore happens into a **separate, disposable
Supabase project** — never into production (`enhvqlqsuulfjyvmqxxv`). The restore
tool refuses the production ref outright.

## 0a. Which restore path this runbook covers — read this first

This repository contains **two** capture-and-restore implementations. They do
**not** carry the same guarantees, and this runbook covers only the first.

|                                                  | Path A — **recommended, not D7-ratified** (this runbook) | Path B — verification instrument                                               |
| ------------------------------------------------ | -------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Commands                                         | `backup.mjs` → `.kern` → `restore.mjs`                   | `logical-backup.mjs` / `dr-drill.mjs` → `replay.mjs`                           |
| Mechanism                                        | `pg_dump` custom archive, encrypted, uploaded            | catalog-driven JSON export, replayed as typed `INSERT`s                        |
| Use it for                                       | recommended recovery path, after separate authorization  | proving the schema and data are reconstructible where `pg_dump` is unavailable |
| Artifact recoverable without this repo's tooling | yes (it is a `pg_dump` archive)                          | no (it needs an external SQL channel)                                          |
| Carries `auth` surface                           | no — excluded, placeholder-first applies                 | no — same exclusion, and trigger suspension depends on it                      |

**Do not use Path B to recover a production incident.** It is a strongly
verified logical export whose own source calls it _"unsuitable as the sole
recovery point for a production incident until the pg_dump path runs"_. It has
no runbook here because it is not a recovery procedure; it is a CI
verification instrument.

Both paths were measured against different fixtures, so a number quoted from one
is not a claim about the other: Path A's drill builds the full 23-migration chain
(35 tables / 34 policies / 19 triggers), while Path B's drill builds exactly what
production has applied (28 tables / 15 policies / 5 triggers — verified live).

Full comparison and rationale: `deliverables/production-reconciliation-2026-12-12/22-restore-path-architecture.md`.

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

**Critical pre-restore step — the owner identity placeholder.** The backup
excludes `auth.users` by owner decision. The excluded `auth` surface is required
by the archived schema in **two** phases, and the first one is easy to miss:

1. **Structure phase (pre-data).** Column defaults and function bodies in the
   dump call `auth.uid()`. Into a database with no `auth` schema, `pg_restore`
   stops while creating tables with
   `ERROR: could not execute query: ERROR: schema "auth" does not exist` — before
   a single row is copied. So `auth.uid()` must exist _before_ the restore
   starts, not after it fails. (Verified: `scripts/backup/test/pg-dump-restore-gate.sh`,
   check 9b.)
2. **Data phase (COPY).** **Nine NOT NULL foreign keys** reference
   `auth.users(id)`: growth_activity.actor_id,
   growth_evidence.created_by, growth_tasks.created_by, growth_agent_runs.actor_id,
   growth_prospect_delete_audit.actor_id, growth_gmail_connection.connected_by,
   growth_gmail_connection.actor_id, hunter_discovery_limiter.actor_id,
   hunter_contacts.actor_id. Into an empty `auth.users`, the COPY phase of the
   dump restore fails for every one of those tables — the restore tool logs each
   mismatch and the row-count evidence then reports FAIL. (The local PG16 drill
   passes only because its fixture pre-seeds the same owner UUID — an accidental
   success that mirrors the correct procedure.)

Because `restore.mjs` issues more than one `pg_restore` call, a failure part-way
through can leave committed objects behind. On failure the tool now prints an
`INCOMPLETE:` line stating that the target is not in a known-good state; treat
that target as unusable and recreate it before retrying. Do not reuse a target
from a failed restore.

```bash
# 0) Artifact: download the verified .kern (+ .sha256) from the destination
#    (e.g. GH release asset) to ./drill/ — keep it out of git.
mkdir -p drill && mv ~/Downloads/kerifem-backup-*.kern* drill/

# 1) Session-pooler URL of the DRILL project (Settings → Database)
export DRILL_URL='postgresql://postgres.<drill-ref>:<password>@aws-0-eu-central-1.pooler.supabase.com:5432/postgres'
export BACKUP_ENCRYPTION_KEY='<64-hex>'   # from password manager, this shell only

# 1b) PLACEHOLDER: insert the owner identity shell into the DRILL project's
#     auth.users (SQL editor of the drill project; runs as postgres).
#     The UUID is the production owner's — required for the FK COPY phase.
#     No password is set or copied — auth credentials are excluded from the
#     backup by design. This is a non-functional identity shell, converted
#     into a usable account in step 3.
insert into auth.users (
  id, aud, role, email, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values (
  'c4bc43b2-d5bd-448e-bac8-02f87df9dcc8', 'authenticated', 'authenticated',
  'femzykenterprisesltd@gmail.com', now(),
  '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()
);
-- Columns vary across Supabase versions — if this errors, inspect the drill
-- project's actual shape with `\d auth.users` and adjust column list.

# 2) Restore (refuses production ref and non-throwaway targets).
#    --single-transaction: any FK/type/schema mismatch aborts atomically
#    instead of leaving a half-restored target.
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
5. **Convert the placeholder into a signable account** (§4).
6. **Cleanup** (§5) — delete the drill project.

## 2a. Which artifact am I holding? (F10 provenance gate)

Every backup since `kerifem-backup/2` carries a `provenance` block
(`environment`, `backup_class`, `project_ref`, `workflow_run_id`,
`migration_version`). Default restores accept **test-class** artifacts only;
a **production-class** artifact is refused without:

    --expect-environment production --expect-project-ref enhvqlqsuulfjyvmqxxv

(matching the manifest exactly). Legacy artifacts without provenance need
`--allow-legacy-manifest`. The target must still be disposable — the gate
never relaxes target checks.

## 3. Post-restore verification battery (drill project)

| #    | Check                 | How                                                                                                            | Pass criteria                              |
| ---- | --------------------- | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------ | --- | --- | ---------------------------------------------------------------------- | ---------------------------- |
| 3.1  | Table inventory       | `select table_schema                                                                                           |                                            | '.' |     | table_name from information_schema.tables where table_schema='public'` | matches source evidence list |
| 3.2  | Row counts            | per-table counts vs backup evidence                                                                            | equal                                      |
| 3.3  | RLS enabled           | `select count(*) from pg_class c join pg_namespace n on … relrowsecurity`                                      | equal to source count                      |
| 3.4  | Policies              | `select count(*) from pg_policies where schemaname='public'`                                                   | equal                                      |
| 3.5  | Functions             | `select count(*) from pg_proc … nspname='public'`                                                              | equal                                      |
| 3.6  | Indexes / constraints | counts vs evidence                                                                                             | equal                                      |
| 3.7  | Migration history     | `select count(*), max(version) from supabase_migrations.schema_migrations`                                     | ≥ source count, same max                   |
| 3.8  | Extensions            | `select extname from pg_extension`                                                                             | same set                                   |
| 3.9  | GrowthOS smoke        | sign in as owner; open pipeline, a proposal, a project, documents                                              | all load                                   |
| 3.10 | Document download     | open a restored GrowthOS document                                                                              | bytes hash matches `storage-manifest.json` |
| 3.11 | Owner-only guard      | signed-out access to /admin                                                                                    | redirect to sign-in                        |
| 3.12 | Trigger sanity        | create a test prospect, delete it via UI                                                                       | audit rows appear/disappear as designed    |
| 3.13 | FK integrity          | `select count(*) from public.growth_activity g left join auth.users u on u.id = g.actor_id where u.id is null` | 0 orphans (placeholder present)            |

Attach query outputs to the drill report; record timings (restore duration)
for the RPO/RTO estimate.

## 4. Convert the placeholder into a signable account (auth schema is excluded)

The backup deliberately carries **no** auth users, **no** password hashes and
**no** sessions. The placeholder from step 1b makes the restore's FK layer
whole; it is not a working login. To sign in for drill verification:

1. Set a temporary password on the placeholder via the drill project's
   **Auth Admin API** (service key; **no email is sent**):
   ```bash
   curl -X PUT "https://<drill-ref>.supabase.co/auth/v1/admin/users/c4bc43b2-d5bd-448e-bac8-02f87df9dcc8" \
     -H "apikey: $DRILL_SERVICE_KEY" \
     -H "Authorization: Bearer $DRILL_SERVICE_KEY" \
     -H "Content-Type: application/json" \
     -d '{"password":"'"$DRILL_TEMP_PASSWORD"'"}'
   ```
   (`$DRILL_SERVICE_KEY` / `$DRILL_TEMP_PASSWORD` from your password manager /
   shell env — keep them out of this file and out of shell history. A
   `crypt()`-based SQL update is an alternative if pgcrypto exists on the
   drill project; test with `select gen_salt('bf')` first. Any email-based
   reset sends a real email to the owner inbox — that is out of scope for
   this runbook and needs separate approval.)
2. Sign in with `femzykenterprisesltd@gmail.com` + the temporary password.
3. Confirm `growth_is_owner()` gates pass (owner pages render).
4. **Immediately set a new password** via account settings — or skip this by
   deleting the drill project outright, which is the expected drill ending.
5. Record in the drill report that the placeholder was drill-only and is
   destroyed with the project.

**Production implication:** in a real disaster, this procedure preserves the
owner identity UUID itself — every row referencing `auth.users(id)` stays
referentially valid with zero data loss. The cost of the auth-exclusion
decision is exactly one extra step (the placeholder), not a new account and
not orphaned audit history. **Never** run the placeholder INSERT on production.

## 5. Cleanup

1. Delete objects in the drill Storage buckets (if any were restored).
2. Delete the drill project entirely (Settings → General → Delete project).
3. `rm -rf drill/` and clear shell history entries containing `DRILL_URL` /
   `BACKUP_ENCRYPTION_KEY` (`history -c` or delete the line).
4. Record the drill outcome in `docs/backup-acceptance-2026-12-01.md` —
   **do not** claim recovery capability until every check in §3 passes and
   §4 is done.

## 4a. Why this order (verified 2026-12-01)

The policy claim "auth excluded, re-create the owner account" is **insufficient**
as previously written: an account created fresh in the drill would carry a NEW
auth UUID, while nine NOT NULL foreign keys reference the OLD one — the COPY
phase of the dump would fail before you ever reached sign-in. FKs were
inventoried with `grep -rn "references auth.users" supabase/` (nine NOT NULL
occurrences; see growth_activity, growth_evidence, growth_tasks,
growth_agent_runs, delete_prospect audit, gmail connection + events, hunter
discovery limiter, hunter contacts). The PG16 integration fixture pre-seeds the
synthetic owner into `auth.users` — that is why it passes, and it is now
documented as a requirement, not a coincidence.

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
