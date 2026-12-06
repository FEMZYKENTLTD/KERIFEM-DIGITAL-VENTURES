# KERIFEM DIGITAL VENTURES — Regression and Test Coverage Matrix

**Generated:** 2026-12-02 (UTC) · **Tests actually executed are labelled `[LOCAL]` and marked PASS/FAIL; everything else is `[NOT-VERIFIED]` / `[PREVIEW]` / source-mapped.** · Workstream E.

> No production runtime test has been claimed as passed. Local/PG16 results are explicitly marked local-only.

---

## 1. Test suites actually executed this session `[LOCAL]`

| Suite                             | Command                                             | Result       | Scope                                                                |
| --------------------------------- | --------------------------------------------------- | ------------ | -------------------------------------------------------------------- |
| Backup crypto                     | `node scripts/backup/test/crypto.test.mjs`          | **PASS**     | AES-256-GCM encrypt/decrypt, tamper detection, no plaintext fallback |
| Backup retention                  | `node scripts/backup/test/retention.test.mjs`       | **PASS**     | Daily 7 / weekly 4 / monthly 12 invariants; F4 gate                  |
| Backup manifest                   | `node scripts/backup/test/manifest.test.mjs`        | **PASS**     | Manifest provenance                                                  |
| Backup storage                    | `node scripts/backup/test/storage.test.mjs`         | **PASS**     | Storage object handling                                              |
| Backup provenance                 | `node scripts/backup/test/provenance.test.mjs`      | **PASS**     | Provenance / F9 gate scenarios (8)                                   |
| Backup github-releases            | `node scripts/backup/test/github-releases.test.mjs` | **PASS**     | Destination safety gate (mocked — no real repo)                      |
| **`npm run test:backup` (all 6)** | —                                                   | **6/6 PASS** | Local only; not off-site, not Supabase, not production               |

**Not executed locally:** `test:e2e`, `test:integration`, `test:growthos`, full CI matrix (require network/preview/supabase; some blocked by entitlement). Prior session evidence (docs/security-review): mocked e2e **111/111**, `npm run build` **41/41**, CI run **46752523904 success**, PG16 end-to-end **ALL STAGES PASSED (34/34 tables, RLS non-owner 0 rows, anon denied)** — **LOCAL only, not off-site.**

---

## 2. Coverage matrix: GrowthOS module → tests → status

| Module                                                                                                             | Unit / script                                | E2E (mocked)                          | Real integration                             | Browser QA               | Status                                                                         |
| ------------------------------------------------------------------------------------------------------------------ | -------------------------------------------- | ------------------------------------- | -------------------------------------------- | ------------------------ | ------------------------------------------------------------------------------ |
| Backup (crypto/retention/manifest/storage/provenance/github-releases)                                              | `scripts/backup/test/*.test.mjs`             | —                                     | local PG16 drill                             | —                        | **[LOCAL] 6/6 PASS**                                                           |
| Public pages (19 routes × 2 viewports + reduced-motion)                                                            | —                                            | —                                     | —                                            | `scripts/e2e`/browser QA | **[LOCAL] PASS (results.json)** — 1 Google Fonts console error (environmental) |
| Admin route protection (9 URLs → sign-in)                                                                          | —                                            | —                                     | —                                            | browser QA               | **[LOCAL] PASS (results.json)**                                                |
| Prospects / tasks / notifications / documents logic                                                                | —                                            | `scripts/e2e/full-workflow-check.mjs` | Blocked (Supabase branching 402)             | **Not executed**         | Mocked e2e **111/111** `[PREVIEW-equivalent]` — **not integration**            |
| Authenticated admin UI visual pass                                                                                 | —                                            | —                                     | —                                            | **Not executed**         | `[NOT-VERIFIED]` — requires owner credentials in browser                       |
| GrowthOS intelligence / deduplicate / qualify / osm-import / analytics / free-analysis / hunter / website-research | `scripts/*-check.ts`                         | —                                     | —                                            | —                        | `[LOCAL] all PASS` (prior session)                                             |
| Admin permissions (rbac)                                                                                           | `scripts/admin-permissions-check.ts`         | —                                     | —                                            | —                        | `[LOCAL] PASS` (prior session)                                                 |
| Supabase config                                                                                                    | `scripts/supabase-config-check.ts`           | —                                     | —                                            | —                        | `[LOCAL] PASS` (prior session)                                                 |
| Real-preview integration (`test:integration`)                                                                      | `scripts/integration/real-preview-check.mjs` | —                                     | Refuses production ref; needs preview branch | —                        | `[NOT-VERIFIED]` — blocked by entitlement                                      |

---

## 3. Untested application/database dependencies (gaps)

| Dependency                                               | Why untested                                                    | Risk                          |
| -------------------------------------------------------- | --------------------------------------------------------------- | ----------------------------- |
| `growth_activity` INSERT via owner JWT (000006 question) | No INSERT policy remotely; no test writes through owner session | Silent audit loss (J-01/J-02) |
| 13 lifecycle tables owner visibility (000004)            | Zero policies remotely                                          | Silent-empty screens          |
| Task `in_progress`/`cancelled` + `closed_at` (000002)    | Columns/check absent remotely                                   | `notice=failed`               |
| Document upload → signed URL → download (000003)         | Bucket absent remotely                                          | Documents unavailable         |
| Backup ledger writes via service key (000005)            | Table absent remotely                                           | `/admin/backup` empty         |
| Real Supabase persistence + RLS                          | Branching entitlement 402                                       | `[NOT-VERIFIED]`              |
| Authenticated admin UI with owner session                | Credentials not used in browser                                 | `[NOT-VERIFIED]`              |

---

## 4. Tests to prepare (review only — do not apply)

1. Owner vs non-owner `growth_activity` INSERT: assert owner JWT INSERT succeeds after 000006 policy; non-owner INSERT denied. `[PREPARE]`
2. Task status transitions: `open → in_progress → done → cancelled`; `closed_at` set on close; `assignee`/`priority` persisted. `[PREPARE]`
3. Lifecycle reads: owner `SELECT count(*) > 0` on 13 tables after 000004; unrelated identity → 0 rows / 42501. `[PREPARE]`
4. Document flow: upload metadata → `growth_document_events.uploaded`; signed-URL download → `downloaded` event; soft-delete → `deleted` + `deleted_at` set, row not destroyed. `[PREPARE]`
5. Notification preferences: `email_digest` stays false; toggles honored; in-app insert succeeds only when `in_app_enabled`. `[PREPARE]`
6. Silent-failure regression: `growth_activity` insert with disallowed event (e.g. `crm_xxx` pre-widening) → error surfaced, not swallowed (assert tests fail loud, not try/catch-swallowed). `[PREPARE]`
7. Backup ledger: service-key INSERT succeeds; authenticated INSERT denied; anon denied. `[PREPARE]`

---

## 5. CI workflow review `[SRC: .github/workflows/verify.yml, backup.yml]`

- `verify.yml`: runs `quality` job (typecheck/lint/format) + `npm run test:backup` (step 18, **blocking**, added in `df5fee8`, green in CI 46752523904). `permissions: contents: read`. No `pull_request` trigger on backup workflow.
- `backup.yml`: cron **suspended** (no `schedule:`); `workflow_dispatch` retained; concurrency serialises (never cancels); config gate fails fast on missing secrets; F9 gate fail-closed; `github.token` unused by adapter (owner PAT in secrets).
- Gaps: no production-deploy approval gate in workflows; merge to `main` = automatic production build + promotion (no `ignoreCommand`/`vercel.json`/`.vercelignore`); `test:integration` not run in CI (blocked by entitlement). `[SRC: vercel trigger evidence — no ignore mechanism anywhere]`
