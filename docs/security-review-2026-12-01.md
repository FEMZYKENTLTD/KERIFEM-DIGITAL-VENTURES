# KERIFEM Backup & Recovery System — Security Review & Acceptance Checklist

**Review date:** 2026-12-01 · **Branch:** `arena/5c8774ef-kerifem-digital-ventures`
**Reviewed code landed:** `6129e26` → hardened in **`df5fee8`** (2026-12-01, pushed; CI run **46752523904** = success; step 18 `Run npm run test:backup` green).
**Scope:** PR #35 backup/recovery workstream + owner-decision hardening F1–F9 (all committed in `df5fee8`).
**Verdict: NOT production-ready.** Zero bytes off-site; disposable-Supabase drill NOT authorised; migrations NOT approved; PR #35 NOT merged. Destination decisions remain the owner's.

---

## 0. Owner decisions recorded 2026-12-01 (binding)

1. **Destination:** GitHub Releases on a **new, dedicated, PRIVATE** repository — selected as intended primary, **subject to the F9 gate** (below). No repo created; no credentials provisioned (owner actions).
2. **Disposable Supabase drill:** NOT authorised. Runbook + harness continue to be prepared only.
3. **Migrations:** none approved. Per-migration impact analysis + rollback plan: **`docs/migration-decision-sheet-2026-12-01.md`** (000004 regression investigation; 000002↔000003 shared-constraint contract).
4. **CI:** `npm run test:backup` added to `verify.yml` — failures block the check (df5fee8; green in CI 46752523904).
5. **Daily cron:** SUSPENDED. `backup.yml` now has no `schedule:` trigger; manual `workflow_dispatch` retained. Re-enable only after destination + credentials + one verified off-site backup.
6. **F1–F9 + CI:** authorised, reviewed, tested, committed (`df5fee8`), pushed, CI-confirmed.
7. **Production restrictions restated:** no migrations applied, no production backups executed, no production restore, no external accounts, no credentials, no paid services, no PR merge, no Vercel promotion. PR #35 stays open.

---

## 1. Verification evidence (all this session)

| Check                              | Command                                                                                                                   | Result                                                                                                                                                           |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reconcile vs remote                | `git fetch` → local HEAD = origin before commit                                                                           | clean; only workstream changes committed                                                                                                                         |
| Fresh install                      | `npm ci`                                                                                                                  | 413 pkgs                                                                                                                                                         |
| Typecheck / Lint / Format          | `npm run typecheck` / `lint` / `format:check`                                                                             | exit 0 / exit 0 / all files clean                                                                                                                                |
| Unit suites                        | `npm run test:backup`                                                                                                     | **5/5 OK** (crypto, retention, manifest, storage, github-releases incl. 8 new F9 gate scenarios)                                                                 |
| PG16 end-to-end                    | `PGBIN=…/pginstall/bin bash scripts/backup/test/local-pg-integration.sh`                                                  | **ALL STAGES PASSED** (34/34 tables, row counts, unicode, RLS: non-owner 0 rows, anon denied) — **LOCAL only; NOT off-site, NOT Supabase, NOT production proof** |
| Full app suites (CI mirror)        | guide/assistant/dedupe/analytics/intelligence/qualify/free-analysis/osm-import/website-research/hunter/hunter-contacts-db | all PASS; `test:e2e` **111 checks, 0 failures**; `npm run build` ✓ 41/41                                                                                         |
| Migrations byte-embedded in review | python byte-compare all 5 vs review doc                                                                                   | byte-exact                                                                                                                                                       |
| CI (push to branch)                | `gh run watch 46752523904`                                                                                                | **success**; step 18 `Run npm run test:backup` ✓                                                                                                                 |
| Ledger failure path                | smoke with ledger env unset                                                                                               | exit 2 + `::error` annotation; live ledger POST still unproven                                                                                                   |

Not done / not proven: off-site anything; disposable-**Supabase** restore; placeholder auth reconstitution against a real project; migration application; DR/RPO/RTO; scale.

---

## 2. Security review by area (post-`df5fee8`)

### 2.1 Cryptography (`scripts/backup/lib/crypto.mjs`)

AES-256-GCM, random 12-byte IV, 16-byte tag, `KERIFEMBK1` framing; decrypt throws on tamper; mandatory `BACKUP_ENCRYPTION_KEY`; **no plaintext fallback**. Sidecar `.sha256` is convenience only (authenticity = GCM). Residual: no key rotation/escrow; JS key in memory (no zeroization); no AAD. **Owner must hold the key in a password manager — losing it loses all backups; leaking it decrypts all of them.**

### 2.2 Destination safety gate — F9 (new, implemented & tested)

`scripts/backup/lib/destinations.mjs → assertBackupRepoSafe()`, wired fail-closed into `backup.mjs` **before any `put()`**, re-run before any retention delete, and `verifyAssetNotPublic()` after upload + read-back verification. Refuses (throws → run stops / verification revoked):

1. `BACKUP_GITHUB_REPO` aliases the application repository (`FEMZYKENTLTD/KERIFEM-DIGITAL-VENTURES` or `$GITHUB_REPOSITORY`);
2. token shaped like a classic PAT (`ghp_…`) or not a fine-grained PAT (`github_pat_…`) — heuristic; GitHub's API cannot introspect granted permissions, so the Contents:read+write/single-repo scope is enforced by the owner at token creation (documented in destinations guide + runbook);
3. authenticated repo metadata unverifiable/inaccessible (HTTP ≠ 200), `private !== true`, or `visibility` present and ≠ `private`;
4. unauthenticated `GET /repos/{repo}` returns HTTP 200;
5. **post-upload**: unauthenticated asset fetch returns HTTP 200 → backup is exposed → `verified=false`, run fails, artifact treated as compromised.
   Retention deletes re-run the same gate (fail-closed). Unit-tested against an in-process mock (8 scenarios); **never executed against a real repository — none exists yet.**

### 2.3 pg_dump / pg_restore (`backup.mjs`, `restore.mjs`)

`--exclude-schema=auth` per owner decision (remains excluded) · tar-member confinement pre-pass + `--no-same-owner` + `--single-transaction` (atomic abort, no half-restored target) · restore refuses the production ref, refuses `target == BACKUP_DATABASE_URL`, refuses non-empty target without explicit `--wipe-target`, requires `--confirm disposable`. Integrity enforced vs manifest: row counts/table/policy/function parity; **RLS-enabled-table count probed but NOT enforced** (finding A). Storage restore refuses production target (F6) and verifies object checksums post-write (F7).

### 2.4 Retention (`lib/retention.mjs`, `backup.mjs --retention-apply`)

Daily 7 / weekly 4 ISO / monthly 12; invariant throws rather than expire the newest verified; **F4:** no known-verified artifact in listing ⇒ all deletes refused. Retention also re-runs the F9 gate before deleting. Per-run verification is self-referred; cross-run state needs the ledger (000005, unapplied).

### 2.5 GitHub Actions

`permissions: contents: read`; no `pull_request` trigger on the backup workflow (cron suspended, dispatch kept); concurrency serialises, never cancels; config gate fails fast naming missing secrets; key-format gate; evidence artifact metadata-only, 30 d. **Verify now runs `test:backup` (step 18, blocking).** `github.token` unused by the adapter; adapter uses owner PAT in secrets (correct). Note: `backup.yml` hardcodes `BACKUP_PROJECT_REF: enhvqlqsuulfjyvmqxxv` as the manifest **label** only.

### 2.6 Failure handling & ledger (`backup.mjs` F3, `app/admin/backup/*`)

All failure paths exit non-zero with `::error` annotations; best-effort `growth_backup_runs` row on failure (10 s timeout, never throws). `/admin/backup`: three-state checklist (`done|pending|unknown`); GitHub-secrets row honestly `unknown`; "≥1 verified backup" bound to ledger reality; `uploaded-unverified` surfaced; degrades honestly when 000005 is absent. **"Recoverable" is not a ledger state and is never claimed.**

### 2.7 Local PG16 vs actual Supabase — standing gaps

Storage restore vs real bucket policies/ACLs · auth reconstitution (nine NOT NULL FKs; placeholder-first + Auth Admin API procedure documented; the PG16 pass pre-seeds the owner UUID — accidental success, now corrected in runbook §1b/§4) · `storage` schema DDL & `supabase_migrations` conflicts on real projects · RLS beyond probed counts · Supabase default privileges · pooler limits, dump/restore duration at scale (RPO/RTO unknown) · **zero off-site bytes today.**

### 2.8 Open findings

- **A.** Restore treats RLS-enabled-table count as log-only — make it enforced, or accept silent RLS loss on restored targets.
- **B.** `pg_dump` without `--no-owner/--no-privileges` (restore mitigates; hygiene).
- **C.** `releaseId()` falls back to create-on-any-error (not 404-only) — noisy, still fails loudly.
- **D.** Daily failure notifications will resume if cron is re-enabled prematurely — keep suspended until G5.
- **E.** No key-rotation automation; PAT expiry calendar reminder is owner action.
- **F.** Fine-grained PAT scope cannot be introspected by API — F9 enforces shape, docs enforce procedure; incognito verification after first upload is mandatory.

---

## 3. Acceptance checklist — gates and current state

**P0 — destination & CI (done where marked)**

- [x] **G1 (owner)** Destination SELECTED: GitHub Releases on a new dedicated PRIVATE repo — **provisioning still pending (owner)**: create repo (no forks), fine-grained PAT (Contents: read+write, this repo only, ≤90 d expiry), set secrets (`BACKUP_GITHUB_REPO`, `BACKUP_GITHUB_TOKEN`, `BACKUP_DESTINATION`), incognito check of repo + asset URLs after first upload. **PENDING (owner action).**
- [x] **F9 gate** fail-closed destination verification implemented + unit-tested (`df5fee8`).
- [x] **G4** `npm run test:backup` in `verify.yml`, blocking; green in CI 46752523904.
- [x] **G9** Daily cron SUSPENDED (`df5fee8`); re-enable only after G5 + owner decision.

**P1 — first real backup (all PENDING owner)**

- [ ] **G2** Disposable Supabase drill authorisation (~2 h) — Google-independent; local PG16 ≠ this gate. **PENDING owner.**
- [ ] **G3** Migration **000005** approved & applied (owner) → one real end-to-end off-site backup → ledger row = `verified`. **PENDING owner.**
- [ ] **G5** One off-site **verified** backup (write + read-back decrypt of the stored artifact) **and** one documented restore into a disposable Supabase project incl. placeholder-first auth + FK-integrity check (runbook §3.13). **PENDING owner.**
- [ ] **G6** Key in owner's password manager; PAT expiry + repo-visibility re-check calendared; token scope recorded. **PENDING owner.**

**P2 — migrations & release (all PENDING owner; see decision sheet)**

- [ ] **G7** Per-migration decision on 000001–000005 (000002/000003 as a pair): `docs/migration-decision-sheet-2026-12-01.md`. **PENDING owner.**
- [ ] **G8** Post-000004 smoke of every owner `authenticated` path (delete paths must not exist; in-repo evidence: zero DELETE call sites on the 13 tables; `requireOwner()` = authenticated JWT via SSR client). **PENDING owner.**
- [ ] **G10** **PR #35 remains unmerged** until explicit owner approval — and not before 000002/000003/000004 decisions, since merged code without them ships broken tasks/documents and empty lifecycle screens. **PENDING owner.**
- [ ] **G11 (new)** After any approved migration: re-run PG16 drill + unit suites; record evidence in `docs/backup-acceptance-2026-12-01.md`. **PENDING owner.**

**Standing honesty gate:** no "backed up / DR-ready / production-ready" claim until **G5** is evidenced in writing. Today: **NOT production-ready. Zero off-site bytes.**

---

## 4. Decisions required from the owner (in order)

1. Provision the destination (repo + PAT + secrets + incognito check) — or decline.
2. Authorise the disposable-Supabase drill (G2).
3. Per-migration decisions 000001–000005 (decision sheet; 000002+000003 as a pair).
4. Re-enable cron? (only post-G5; default NO).
5. Merge PR #35? (only after G7/G8; default NO).

Nothing in this review or its artifacts applies migrations, provisions services, executes backups, or contacts external systems.

_Method note: every command above was run this session; quoting "CI green" refers to run 46752523904 (df5fee8, branch push)._
