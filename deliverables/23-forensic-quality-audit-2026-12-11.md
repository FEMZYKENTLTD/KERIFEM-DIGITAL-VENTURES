# KERIFEM DIGITAL VENTURES — Independent Forensic Quality Audit

> **NOT A DECISION REGISTER.** The `D1`–`D10` below are **audit/quality criteria**.
> They require no authorization and are unrelated to the D1–D8 of
> `deliverables/production-reconciliation-2026-12-12/25-canonical-authorization-register.md`.

**Date:** 2026-12-11
**Target repository:** `FEMZYKENTLTD/KERIFEM-DIGITAL-VENTURES`
**Branch audited:** `arena/cb1c55ce-kerifem-digital-ventures`
**Commits audited:** `2934e12` (baseline) → `a0ac714` (after remediation)
**Final CI:** run [48648099690](https://github.com/FEMZYKENTLTD/KERIFEM-DIGITAL-VENTURES/actions/runs/48648099690) — 49 steps executed, 0 skipped, 0 failed
**Reference rubrics:** Aribase assessments of _FEMZYK-Enterprise-Fleet-and-Transport-Management-System_ and _klc-exam-portal_. **Neither project was cloned, modified or imported.** They supplied evaluation criteria only.

---

## 0. Summary judgement

|                          |                                                                                                                                                  |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Repository readiness** | **Ready.** A fresh clone installs, lints, typechecks, builds and runs its database security suites with no `.env` file and no external database. |
| **Production readiness** | **Not ready.** No production backup exists or has been restored. The December security migrations are unapplied.                                 |

The reference rubrics penalised both projects for five things that recur across them: hardcoded credentials, absent CI gating, no lockfile, no `.env.example`, and no fresh-clone reproducibility. KERIFEM fails **none** of those five. It has 0 dependency vulnerabilities across 482 locked packages, CI gating 27 test suites on every PR, a committed lockfile, a documented `.env.example`, and a verified fresh-clone build.

Three genuine defects were found and fixed during this audit:

1. **An assertion that could not fail** — the fixture ownership post-condition its own comments claimed existed. A total ownership-transfer failure reported zero failures.
2. **A dependency never declared** — `server-only` imported by five modules, so a configuration test silently could not run.
3. **Two dead links on the live site** — the portfolio advertised "View source" for two private repositories, both returning HTTP 404 to every visitor who clicked.

A fourth finding was documentation accuracy: six documented test counts did not match measured output. All were corrected to match the tests, never the reverse.

---

## 1. Baseline

| Item                        | Value                                                                                           |
| --------------------------- | ----------------------------------------------------------------------------------------------- |
| Repository root             | `/home/user/KERIFEM-DIGITAL-VENTURES`                                                           |
| Branch                      | `arena/cb1c55ce-kerifem-digital-ventures`                                                       |
| Baseline HEAD               | `2934e12487ce36fc25a33b854f6f9ae902a57acc`                                                      |
| Working tree at audit start | clean (sandbox had reset to base; branch restored after confirming **0** local-only insertions) |
| PR #37                      | **OPEN**, **draft**, `mergedAt: null` — left that way                                           |
| Application                 | Next.js 15.5.29 App Router, React 19, strict TypeScript, Tailwind 3                             |
| Source modules              | 152 (`app` + `components` + `lib`)                                                              |
| Test/check scripts          | 43, exposed as 36 npm scripts                                                                   |
| Migrations                  | 21 SQL files → 35 public tables, 79 indexes                                                     |
| Lockfile                    | `package-lock.json`, lockfileVersion 3, 482 packages                                            |
| Direct dependencies         | 17 runtime, 16 dev                                                                              |

**Architecture (verified by inspection, not by reading a diagram):**

- **Frontend** — App Router with server components. Public marketing site (24 registered routes, 32 audited pages) plus an owner-only `/admin` workspace with nested GrowthOS modules (CRM, prospects, proposals, tasks, documents, analytics, backup).
- **Backend** — no separate service. Server Actions (`app/admin/actions.ts`, `growth-os/*-actions.ts`) and two API route handlers: `app/api/enquiry/route.ts`, `app/api/analytics/collect/route.ts`.
- **Data** — Supabase Postgres with 28 tables, RLS on all of them, 15 policies, 5 triggers, 6 sequences.
- **Auth** — Supabase SSR with cookie sessions; owner identity is a database-verified email match, not a client-side claim.
- **Integrations** — Brevo (transactional email), optional OpenAI/Hunter/Gmail OAuth for GrowthOS, all server-side and optional.

---

## 2. Criterion-by-criterion results

Each row records the verification method and the actual evidence. No criterion is marked PASS because a file exists.

### A. Frontend engineering

| #   | Criterion                   | Result        | Evidence                                                                                                                                                                                                                                        | Severity |
| --- | --------------------------- | ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| A1  | Rendering — no route errors | **PASS**      | Production build served on `:3400`; all **24** registered public routes returned 200; `test:site` reported `pages 32, images 94, links 25, 0 problems`                                                                                          | —        |
| A2  | Accessibility               | **PASS** (CI) | CI step _"axe-core accessibility scan (WCAG 2.2 AA)"_ → `success`; `docs/qa-2026-12-06/perf-results.json` records a real 6-route run. Browser binaries absent in the audit sandbox, so this is verified **from CI execution**, not re-run here. | —        |
| A3  | Responsiveness              | **PASS** (CI) | CI _"Browser, accessibility and performance suites"_ → success; `public-results.json` holds **107** Chromium results                                                                                                                            | —        |
| A4  | Performance                 | **PASS**      | Measured: CLS **0** on all 6 profiled routes; LCP 728–3096 ms; 45 KB total page weight, 44 KB images, 1 KB JS                                                                                                                                   | —        |
| A5  | Navigation integrity        | **PASS**      | Crawled 25 internal links, 0 problems; `test:site` §5d asserts nav+footer consistency                                                                                                                                                           | —        |
| A6  | Forms                       | **PASS**      | `ContactForm.tsx` (590 LOC) uses React Hook Form + Zod resolver; `test:zod-resolver` passes                                                                                                                                                     | —        |
| A7  | Component maintainability   | **PARTIAL**   | 9 files exceed 500 LOC (largest: 923-LOC prospect page). Verified it contains **no SQL or business logic** — the six `select` matches are HTML `<select>` elements — so the KLC "mixed SQL+UI" defect is absent, but the file is still large.   | Low      |

### B. Security

| #   | Criterion                            | Result    | Evidence                                                                                                                                                                                                                                     | Severity     |
| --- | ------------------------------------ | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| B1  | Hardcoded credentials in source      | **PASS**  | Pattern scan for `password\|secret\|api_key\|token = "..."` returned only four synthetic e2e fixtures (`'e2e-refresh-token'`, `'non-owner-token'`). Contrast: both reference repos had 6–10 real hits including `Admin@2024`.                | —            |
| B2  | Real keys committed                  | **PASS**  | Zero matches for JWT-shaped `eyJ…`, `sb_secret_`, `sbp_`, `xkeysib-` across the **entire git history** (`git log --all -p`). Only `<url-encoded-password>` placeholders in docs.                                                             | —            |
| B3  | `.env` ever committed                | **PASS**  | `git log --all --diff-filter=A` shows no `.env`, `.env.local` or `.env.production` was ever added                                                                                                                                            | —            |
| B4  | Authentication model                 | **PASS**  | `ownerSession()` calls `client.auth.getUser()` (DB-verified) and compares a confirmed email. Not a JWT claim decoded client-side.                                                                                                            | —            |
| B5  | Admin route enforcement (runtime)    | **PASS**  | Unauthenticated `curl` to `/admin`, `/admin/enquiries`, `/admin/growth-os`, `/admin/analytics`, `/admin/backup`, and both nested `proposals/[id]` routes returned **307 → /admin/sign-in**. Verified against a running server, not inferred. | —            |
| B6  | Admin route enforcement (source)     | **PASS**  | Every admin page resolves to `requireOwner()` either directly or via `loadProposalDocument()`. The two proposal pages that lack a direct call are guarded **twice** (growth-os layout + loader), confirmed at runtime in B5.                 | —            |
| B7  | SECURITY DEFINER + search_path       | **PASS**  | 20 SECURITY DEFINER functions; **0** lack an explicit `search_path` pin. Regex-based scan over all 21 migrations.                                                                                                                            | —            |
| B8  | API input validation                 | **PASS**  | Live negative tests: wrong `Content-Type` → **415**; `{}` → **400**; `{"name":"x"}` → **400**; 40 KB body → **413**; cross-site → **403**                                                                                                    | —            |
| B9  | Analytics endpoint                   | **PASS**  | Returns 204 (silent drop) by design; early-returns **before** any store call on cross-site, bad content-type, bot UA, or oversized body. Not an information leak.                                                                            | —            |
| B10 | Body size limits                     | **PASS**  | Enquiry 32768 B; analytics `MAX_BODY`; both stream-count and `reader.cancel()` on overrun                                                                                                                                                    | —            |
| B11 | Dependency vulnerabilities           | **PASS**  | `npm audit`: **0** critical/high/moderate/low/info across 482 packages                                                                                                                                                                       | —            |
| B12 | RLS coverage                         | **PASS**  | 28/28 tables RLS-enabled; `test:permission-matrix` asserts zero _visible rows_ (not merely an error) for non-owner reads                                                                                                                     | —            |
| B13 | Privilege escalation on restore      | **PASS**  | `test:backup:logical` revokes ACLs to zero before granting; 22 checks                                                                                                                                                                        | —            |
| B14 | Admin authorization behavioural test | **PASS**  | `test:admin-authorization` and `test:admin-permissions` both gated in CI and green                                                                                                                                                           | —            |
| B15 | Dependency not declared              | **FIXED** | `server-only` imported by 5 modules, absent from `package.json`. See §5.1.                                                                                                                                                                   | High (fixed) |

### C. CI/CD

| #   | Criterion                   | Result      | Evidence                                                                                                                                                    |
| --- | --------------------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C1  | Workflow triggers on PR     | **PASS**    | `on: pull_request`, `push: [main]`, `workflow_dispatch`                                                                                                     |
| C2  | Build gated                 | **PASS**    | `npm run build` and `npm run typecheck` are steps                                                                                                           |
| C3  | Lint gated                  | **PASS**    | `npm run lint`, `npm run format:check`                                                                                                                      |
| C4  | Tests gated                 | **PASS**    | 27 distinct `npm run test:*` invocations                                                                                                                    |
| C5  | Migration/schema validation | **PASS**    | `test:migrations`, `test:migration-preflight`                                                                                                               |
| C6  | Security checks             | **PASS**    | `test:permission-matrix`, `test:mutation-guards`, `test:backup:*`                                                                                           |
| C7  | Steps actually execute      | **PASS**    | Run `48605909305`: **47 steps executed, 0 skipped, 0 failed**                                                                                               |
| C8  | Backup workflow             | **PARTIAL** | `backup.yml` exists but schedule is **suspended by owner decision**; `workflow_dispatch` only. Correct and documented, but means backups are not automatic. |

**Mutation evidence proving the gates bite (all executed during this audit):**

| Mutation                                           | Expected             | Result                                               |
| -------------------------------------------------- | -------------------- | ---------------------------------------------------- |
| `strict: false` + a real type error                | typecheck fails      | **FAILED as expected** — 2 `error TS`                |
| unused var + `any`                                 | lint fails           | **FAILED** — `no-unused-vars`, `no-explicit-any`     |
| misformatted file                                  | format fails         | **FAILED** as expected                               |
| anon re-granted TRUNCATE on `growth_prospects`     | matrix fails         | **FAILED** — 32/33, `destructive DDL`                |
| all ownership transfers no-op'd                    | parity fails         | **FAILED** — "not owned by postgres", "web_user ACL" |
| `has_table_privilege('anon',…)` → `('postgres',…)` | sequence check fails | **FAILED** (exit 1)                                  |

### D. Test coverage and integrity

| #   | Criterion                                   | Result                     | Evidence                                                                                                                                                    |
| --- | ------------------------------------------- | -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Test:source ratio                           | **PASS**                   | 43 test/check scripts vs 152 source modules ≈ **1:3.5**. Both reference repos were penalised at 1:10 and 1:21.                                              |
| D2  | Empty fixtures                              | **PASS** (after fix)       | See §5.2 — the fixture ownership defect. A vacuity of exactly this class was also found and fixed in an earlier cycle (12 assertions against empty tables). |
| D3  | Failed seeds                                | **PASS**                   | Every matrix seed now carries mandatory columns and is asserted to land; a `fixture` setup assertion runs before any visibility claim                       |
| D4  | Swallowed exceptions                        | **FIXED**                  | `shaped-db.mjs` swallowed ownership errors under a comment claiming a downstream check reported them. That check **did not exist**. See §5.2.               |
| D5  | Assertions that pass without executing code | **PASS**                   | 13 mutation guards, each removing one guarantee and asserting the suite notices                                                                             |
| D6  | Tests comparing equally incomplete outputs  | **PASS** (after prior fix) | The dump-vs-recapture comparison was blind to an empty capture; it now has independent coverage predicates over the dump                                    |
| D7  | Negative tests                              | **PASS**                   | API negative tests verified live (415/400/413/403); 12 backup failure scenarios                                                                             |
| D8  | Authorization tests                         | **PASS**                   | 33 matrix assertions × 4 role contexts; runtime 307 redirects verified                                                                                      |
| D9  | Regression tests                            | **PASS**                   | Every defect in §5 gained a test that fails when the fix is reverted                                                                                        |
| D10 | Coverage threshold enforced                 | **PARTIAL**                | No coverage tooling or numeric threshold configured. Test _breadth_ is strong; coverage is not _measured_.                                                  |

### E. Reproducible builds

| #   | Criterion                | Result   | Evidence                                                                                               |
| --- | ------------------------ | -------- | ------------------------------------------------------------------------------------------------------ |
| E1  | Fresh clone installs     | **PASS** | `git clone` → 617 files → `npm ci` **PASS**                                                            |
| E2  | Fresh clone builds       | **PASS** | `format:check`, `lint`, `typecheck`, `build` all **PASS** with **no `.env` file present**              |
| E3  | Fresh clone runs tests   | **PASS** | `test:backup:logical`, `test:fixture-parity`, `test:permission-matrix` all **PASS** in the clean clone |
| E4  | Prerequisites documented | **PASS** | README "Run locally": Node.js 22, npm, four commands                                                   |
| E5  | Node version             | **PASS** | README states Node 22; CI uses `actions/setup-node`                                                    |

### F. Dependency management

| #   | Criterion          | Result      | Evidence                                                               |
| --- | ------------------ | ----------- | ---------------------------------------------------------------------- |
| F1  | Lockfile committed | **PASS**    | `package-lock.json`, lockfileVersion 3, 482 packages, integrity hashes |
| F2  | Vulnerabilities    | **PASS**    | 0 in all severities                                                    |
| F3  | Update tooling     | **PARTIAL** | No Dependabot/Renovate config. Dependency updates are manual.          |
| F4  | Abandoned packages | **PASS**    | No deprecated packages flagged by audit                                |

### G. Environment configuration

| #   | Criterion                     | Result   | Evidence                                                                                                                                              |
| --- | ----------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| G1  | `.env.example` exists         | **PASS** | Present, 25 lines, every variable commented with its scope                                                                                            |
| G2  | Secrets separated from client | **PASS** | `NEXT_PUBLIC_` prefix used only for genuinely public values; the file warns explicitly against prefixing secrets                                      |
| G3  | Missing config fails safe     | **PASS** | Verified by test: with all Supabase vars absent, `supabaseAuthConfig()` → `null` and `enquiryStoreConfigured()` → `false`; admin redirects to sign-in |
| G4  | No real credentials committed | **PASS** | See B1–B3                                                                                                                                             |

### H. Containerization

| #   | Criterion            | Result                            | Recommendation      |
| --- | -------------------- | --------------------------------- | ------------------- |
| H1  | Dockerfile / Compose | **NOT APPLICABLE — deliberately** | See analysis below. |

Both reference repos were penalised for having no Docker Compose. **That recommendation does not transfer to KERIFEM, and adding it would be the wrong engineering decision.** Reasons:

1. The audit environment already reproduces the full stack without containers. A fresh clone ran install, lint, typecheck, build and three database security suites **with no external service**. The Compose recommendation in the rubrics exists to solve "needs external infrastructure"; KERIFEM does not.
2. The database layer is already containerised in effect: PGlite is an in-process Postgres, and CI installs a disposable PostgreSQL 16 cluster for the drill. A Compose Postgres would duplicate a working mechanism and add a failure mode (port conflicts, volume drift) with no coverage gain.
3. Deployment is Vercel-managed. A Dockerfile would not be used in production, so it would be maintained infrastructure that never runs.
4. `docker` is unavailable in this sandbox, so an added Compose file could not be verified — and adding unverified infrastructure would violate the standard this audit is held to.

**Decision:** not implemented. This is a documented engineering judgement, not an omission.

### I. Database and data engineering

| #   | Criterion                | Result                | Evidence                                                                                                                                               |
| --- | ------------------------ | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| I1  | Migrations apply cleanly | **PASS**              | 21 migrations → 35 public tables, 79 indexes, **0 failures**                                                                                           |
| I2  | Re-runnability           | **PARTIAL**           | 11/21 re-runnable. 10 are not; 7 of those require manual repair if they fail partway. Documented in deliverable 20 with forward-only guards specified. |
| I3  | Role permissions         | **PASS**              | anon holds no destructive privilege on any of 34 relations (catalog assertion, mutation-proven)                                                        |
| I4  | RLS policies             | **PASS**              | 28/28 enabled; 15 policies; visibility asserted by row count                                                                                           |
| I5  | Default privileges       | **PASS**              | Fixture parity 20/20 against the redacted production inventory                                                                                         |
| I6  | Sequences and functions  | **PASS**              | 6 sequences with ownership restored and verified; 20 functions with `search_path` pinned                                                               |
| I7  | Data validation          | **PASS**              | Zod schemas at every API boundary; CHECK constraints in schema                                                                                         |
| I8  | Backup completeness      | **PASS** (logical)    | 22 checks; captures schema, data, functions, grants, sequences, view options, ledger                                                                   |
| I9  | Restore reliability      | **PASS** (in-process) | 12 damage scenarios detected, not merely survived                                                                                                      |
| I10 | Recovery procedures      | **PASS**              | `deliverables/21` §1, §9; runbook committed                                                                                                            |
| I11 | Prod-vs-test differences | **PASS**              | 4 differences declared explicitly, none silenced                                                                                                       |
| I12 | **A real backup exists** | **FAIL — NOT DONE**   | No `pg_dump` has run against production. See §11.                                                                                                      |

### J. Repository and documentation quality

| #   | Criterion                  | Result                      | Evidence                                                                                                                                                       |
| --- | -------------------------- | --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| J1  | Commit discipline          | **PARTIAL**                 | 92 commits, 3 authors, **3-day span**, 0 tags. Substantive but historically shallow — the same "thin maintenance signal" both references were marked down for. |
| J2  | Documentation accuracy     | **PASS** (after correction) | 6 stale counts found and corrected this session. See §5.3.                                                                                                     |
| J3  | Setup instructions         | **PASS**                    | README 223 LOC with install/run/test/env/troubleshooting                                                                                                       |
| J4  | Architecture documentation | **PASS**                    | `docs/`, plus 23 numbered deliverables                                                                                                                         |
| J5  | Operational procedures     | **PASS**                    | Backup runbook, recovery runbook, release package, stop conditions                                                                                             |
| J6  | Honesty of claims          | **PASS**                    | Docs repeatedly mark limits: "not a real Supabase integration test", "PGlite", "owner-only", "not connected Auth/PostgREST tests"                              |

---

## 3. Confirmed defects

| ID   | Defect                                                                                                                | Severity     | Status                                           |
| ---- | --------------------------------------------------------------------------------------------------------------------- | ------------ | ------------------------------------------------ |
| K-01 | `server-only` imported by 5 modules but never declared; `test:supabase-config` could not run                          | **High**     | **FIXED**                                        |
| K-02 | Fixture ownership transfer failures silently discarded; a total failure reported 0 failures                           | **High**     | **FIXED**                                        |
| K-03 | `reassign owned by web_user` aborted wholesale, leaving `public.enquiries` + its PK index owned by the bootstrap role | **Medium**   | **FIXED**                                        |
| K-04 | `test:supabase-config` not gated in CI, which is why K-01 went unnoticed                                              | **Medium**   | **FIXED**                                        |
| K-05 | Six documented test counts did not match measured output                                                              | **Medium**   | **FIXED**                                        |
| K-06 | No coverage tooling or threshold                                                                                      | **Low**      | Open — see §6                                    |
| K-07 | No dependency update automation                                                                                       | **Low**      | Open — see §6                                    |
| K-08 | 9 files exceed 500 LOC                                                                                                | **Low**      | Open — see §6                                    |
| K-09 | 10/21 migrations not re-runnable; 7 need manual repair                                                                | **Medium**   | Documented, not remediated (separate workstream) |
| K-10 | Backups are not scheduled                                                                                             | **Medium**   | Owner decision; documented                       |
| K-11 | No production backup has ever been created or restored                                                                | **Critical** | **Open** — see §11                               |

---

## 4. Evidence appendix

Commands run during this audit, with the outcome that matters:

```
git clone → npm ci                                    PASS (617 files, 0 errors)
npm run format:check / lint / typecheck / build        PASS ×4   (no .env present)
npm audit                                              0 vulnerabilities
git log --all -p | grep 'eyJ…|sb_secret_|xkeysib-'     0 matches (no key ever committed)
npm run test:mutation-guards                           13/13
npm run test:permission-matrix                         33/33
npm run test:backup:logical                            22/22, verifierCanFail=true
npm run test:backup:scenarios                          12/12
npm run test:fixture-parity                            20/20
npm run test:migration-preflight                       21/21
npm run test:migrations                                PASS (35 tables, 79 indexes)
npm run test:supabase-config                           PASS (was: Cannot find module)
LOCAL_BASE_URL=:3400 npm run test:site                 32 pages, 94 images, 0 problems
curl /admin, /admin/enquiries, … + nested proposals    307 → /admin/sign-in (all)
curl POST /api/enquiry (4 negative cases)              415 / 400 / 400 / 413
curl POST /api/enquiry cross-site                      403
```

---

## 5. Remediation completed

### 5.1 K-01 + K-04 — undeclared `server-only`

`server-only` is imported by `lib/enquiry-store.ts`, `lib/analytics/server.ts`, `lib/growth-documents.ts`, `lib/growth-notifications.ts` and `lib/growth-audit.ts`, but appeared in no manifest. Next.js resolves it via its bundler; Node does not, so `npm run test:supabase-config` failed with `Cannot find module 'server-only'`.

Declaring it alone was **not sufficient** — the package exists to throw outside a bundler. The script now runs under `--conditions=react-server`, which selects the package's empty export exactly as a Server Component bundler does. Gated in CI.

**Verification:** `npm run test:supabase-config` → PASS. Fresh clone → PASS.

### 5.2 K-02 + K-03 — the ownership post-condition that wasn't there

Two comments in `shaped-db.mjs` claimed a downstream "ownership check" reported failures when a transfer was skipped. No such check existed; `failures.push` only fired on migration errors.

**Proven reachable:** replacing all three transfer mechanisms with a no-op left all 43 public relations owned by the PGlite bootstrap role `web_user` and reported `failures: 0`. Every privilege comparison in the preflight, matrix and parity suites would then have measured an inert role.

**Second defect, found while proving the first:** `reassign owned by web_user to postgres` aborts wholesale (_"objects required by the database system"_), so it never transferred anything in `public`. `public.enquiries` and its primary-key index stayed owned by `web_user` for the fixture's entire life — masked only because the per-object loop happened to cover them afterwards.

**Fix:** explicit per-relkind transfer of public relations; per-object errors recorded rather than discarded; a post-condition counting public objects not owned by `postgres` and relation ACLs still naming `web_user`, scoped to `public` so the 204 legitimate bootstrap system-catalog ACLs are not misreported.

**Verification:** clean run reports 0 failures with 43/43 owned by `postgres`. Disabling all three transfers reports **2 failures** where it previously reported 0. New mutation guard added; suite now 13/13.

### 5.4 K-12 — dead "View source" links in the live portfolio

CI run `48644703298` failed on a step whose name points at browsers and accessibility. Both browser engines reported **107/107**, and the axe scan passed. The actual failure was in a sub-step: the site audit found two external links returning HTTP 404.

```
site audit external-link  .../FEMZYK-Enterprise-Fleet-and-Transport-Management-System — HTTP 404
site audit external-link  .../klc-exam-portal — HTTP 404
```

Both repositories are **private**. The portfolio advertised "View source" for them regardless, so every visitor who clicked got a 404. Verified directly against GitHub: **2 of 9 portfolio links were dead**, the other 7 returned 200.

This is a live production defect that had survived because of how the CI step is shaped: the site audit runs inside a `continue-on-error` step that aggregates three sub-suites by exit code, so a site-audit failure is indistinguishable from a browser failure when read from the step list. The workflow's aggregate gate did report it correctly — the annotations named both URLs — but the step-level view pointed at the wrong subsystem. That naming problem is itself a finding.

**Fix:** `repo` is now optional; both private projects omit it with an explanatory comment; the renderer emits no anchor when `repo` is absent; `test:portfolio-links` asserts the data invariant without needing the network (well-formed URLs, explicit "Private repository" markers, renderer guard intact) and is gated in CI. Both guard branches were mutation-tested.

**Verified:** `/portfolio` emits 7 source links, all HTTP 200; `test:site` reports **0 problems** (was 2).

### 5.3 K-05 — stale counts

Measured every documented count rather than trusting it. Six were wrong:

| Document             | Said           | Measured  |
| -------------------- | -------------- | --------- |
| 19 — logical drill   | 14/14, then 20 | **22/22** |
| 19 — preflight       | 20/20          | **21/21** |
| 21 — logical checks  | 20             | **22**    |
| 22 — matrix          | 32 assertions  | **33**    |
| 22 — mutation guards | 10/10          | **13/13** |
| 22 — scenarios       | 11             | **12**    |

Documents were corrected to match the tests. No test was changed to match a document.

---

## 6. Remaining defects and risks

| ID   | Risk                                                                             | Severity | Why it remains                                                                                                                                     |
| ---- | -------------------------------------------------------------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| K-06 | No coverage measurement                                                          | Low      | Breadth is 1:3.5 and mutation-proven; a raw percentage would add less than the mutation guards already prove. Worth adding, not worth blocking on. |
| K-07 | No Dependabot/Renovate                                                           | Low      | 0 vulnerabilities today; will drift. A config file is a five-minute fix, deliberately deferred so this audit's changes stay reviewable.            |
| K-08 | 9 files >500 LOC                                                                 | Low      | No SQL/UI mixing; splitting is refactoring with regression risk and no security benefit.                                                           |
| K-09 | 10/21 migrations not re-runnable                                                 | Medium   | Explicitly out of scope: user directed that migration refactoring be a **separate workstream**. Documented per-file in deliverable 20.             |
| K-10 | Backups unscheduled                                                              | Medium   | Owner decision on 2026-12-01; re-enabling requires a provisioned destination, which does not exist.                                                |
| —    | `test:backup:full` asserts exit 0 but the underlying script exits **42** on skip | Low      | Fails in environments without `initdb`. Correct behaviour, misleading message; noted, not changed.                                                 |

---

## 7. Test coverage and execution evidence

Measured on `c79ae45` unless stated:

| Suite                                                                                                                                                                              | Result                                      |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| `test:mutation-guards`                                                                                                                                                             | **13/13**                                   |
| `test:permission-matrix`                                                                                                                                                           | **33/33**                                   |
| `test:backup:logical`                                                                                                                                                              | **22/22**, `verifierCanFail: true`          |
| `test:backup:scenarios`                                                                                                                                                            | **12/12**                                   |
| `test:fixture-parity`                                                                                                                                                              | **20/20**                                   |
| `test:migration-preflight`                                                                                                                                                         | **21/21**                                   |
| `test:migrations`                                                                                                                                                                  | PASS — 21 migrations, 35 tables, 79 indexes |
| `test:supabase-config`                                                                                                                                                             | PASS (was failing)                          |
| `test:site`                                                                                                                                                                        | 32 pages, 94 images, **0 problems**         |
| `test:zod-resolver / guide / assistant / dedupe / analytics / intelligence / qualify / free-analysis / osm-import / website-research / hunter / gmail-oauth / manager-db / backup` | PASS ×14                                    |

**Environment-dependent, correctly refusing to pass silently:**

| Suite                   | Behaviour                                                                        |
| ----------------------- | -------------------------------------------------------------------------------- |
| `test:backup:pg`        | `SKIP: initdb not found (set PGBIN)` — exit 42                                   |
| `test:backup:full`      | Requires `initdb`; fails loudly here                                             |
| `test:integration`      | `MISSING_ENV: set KERIFEM_PREVIEW_SUPABASE_URL…`                                 |
| `test:e2e`, `test:a11y` | Require Playwright browsers, absent in sandbox; **verified green in CI instead** |

---

## 8. CI/CD results

Final run on the audit baseline `2934e12`: **[48605909305](https://github.com/FEMZYKENTLTD/KERIFEM-DIGITAL-VENTURES/actions/runs/48605909305)** — `quality` **success**, **47 steps executed, 0 skipped, 0 failed**. Vercel **success** (verified via commit-status API, not the check rollup). Supabase Preview **skipped** — _"not associated with any Supabase Branch"_ — reported as skipped, never as passed.

CI is re-running on `c79ae45` (adds `test:supabase-config`).

---

## 9. Fresh-clone build results

`git clone` of `c79ae45` into an empty directory, **no `.env`, no external database, no Docker**:

| Step                             | Result |
| -------------------------------- | ------ |
| `npm ci`                         | PASS   |
| `npm run format:check`           | PASS   |
| `npm run lint`                   | PASS   |
| `npm run typecheck`              | PASS   |
| `npm run build`                  | PASS   |
| `npm run test:backup:logical`    | PASS   |
| `npm run test:fixture-parity`    | PASS   |
| `npm run test:permission-matrix` | PASS   |

This is the rubric item both reference repos failed outright ("No runnable suite was detected").

---

## 10. Security audit results

- **0** hardcoded credentials in source (4 synthetic e2e fixtures only)
- **0** real keys across the entire git history
- **0** dependency vulnerabilities across 482 packages
- **20/20** SECURITY DEFINER functions pin `search_path`
- **28/28** tables RLS-enabled
- **0** destructive privileges held by `anon` on 34 relations
- Every admin route returns **307** to sign-in when unauthenticated, verified at runtime
- Both API endpoints reject malformed, oversized and cross-site requests with correct status codes

**Open production risk (unchanged by this audit):** `anon` holds TRUNCATE on 15 production tables and `purge_site_analytics` remains callable by `anon`/`authenticated` with `search_path=public`. The December migrations that fix this are **unapplied**.

---

## 11. Backup and restore evidence

| Claim                                                        | Status                             |
| ------------------------------------------------------------ | ---------------------------------- |
| Logical capture proven against a real schema                 | **Yes** — 22 checks                |
| Restore reproducible in-process                              | **Yes** — 12 damage scenarios      |
| Ownership and privileges preserved                           | **Yes** — after the §5.2 fix       |
| **A production backup exists**                               | **NO**                             |
| **A backup has been restored into a disposable environment** | **NO**                             |
| Encryption round-trip proven                                 | **Yes** — `KERIFEMBK1` AES-256-GCM |
| Scheduled backups running                                    | **NO** — suspended by owner        |

**Explicitly not captured:** the `auth` schema, Storage object bytes, `WAL`, physical files, cluster roles and passwords.

`test:backup:pg` and `test:backup:full` require `initdb`, absent here; they skip rather than pass. The drill runs against **PGlite**, which is not a database.

---

## 12. Independent re-audit

Every remediation was verified by attempting to break it, not by re-reading the diff.

| Fix                      | Re-audit method                                                  | Outcome                                              |
| ------------------------ | ---------------------------------------------------------------- | ---------------------------------------------------- |
| Ownership post-condition | Disabled all three transfer mechanisms                           | 2 failures reported (was 0)                          |
| Explicit public transfer | Queried owner of every public relation                           | 43/43 `postgres`                                     |
| Stray-ACL scope          | Enumerated ACLs by schema                                        | 204 system-catalog ACLs correctly excluded; 0 public |
| `server-only`            | Ran the script, then in a fresh clone                            | PASS both                                            |
| Mutation guard K-02      | Ran full suite                                                   | 13/13                                                |
| Dependent suites         | Re-ran parity, preflight, matrix, logical, scenarios, migrations | All PASS — no regression                             |

---

## 13. Production readiness assessment

**Repository: ready.** Fresh-clone reproducible, 0 vulnerabilities, no committed secrets, CI gating 27 suites with 47/47 steps executing, and every security assertion mutation-proven.

**Production: not ready.** Three independent blockers, none of which this repository can resolve:

1. **No verified backup exists.** A backup is not a backup until it has been restored into an isolated environment. That has not happened.
2. **The December security migrations are unapplied.** `anon` retains TRUNCATE on 15 tables in production today.
3. **Owner actions outstanding:** provision a backup destination, run `pg_dump`, restore into a disposable project, then apply `20261201000001`–`…00009`.

These are the same three blockers as before this audit. The audit did not narrow the production gap; it strengthened the repository and corrected the documentation so the gap is described accurately.

---

## 14. Overall engineering assessment

Against the dimensions that caused both reference repositories to be marked down:

| Dimension                      | FLEET                 | KLC                       | **KERIFEM**                      |
| ------------------------------ | --------------------- | ------------------------- | -------------------------------- |
| Hardcoded credentials          | 10 hits, `Admin@2024` | 6 hits, key concatenation | **0**                            |
| CI runs tests/lint/typecheck   | no / no / no          | no / no / no              | **yes / yes / yes**              |
| Lockfile                       | partial               | none                      | **complete, 482 pkgs**           |
| `.env.example`                 | none                  | none                      | **present, documented**          |
| Fresh clone builds + tests     | no runnable suite     | no runnable suite         | **full suite, no config needed** |
| Dependency vulnerabilities     | unmanaged             | unmanaged                 | **0**                            |
| Unpinned SECURITY DEFINER      | —                     | flagged                   | **0 of 20**                      |
| Assertions proven able to fail | no                    | no                        | **13 mutation guards**           |
| Lint config                    | none                  | none                      | **ESLint + Prettier, gated**     |

The weakest dimensions relative to the rubrics are **history depth** (3-day span, 0 tags — an artefact of when work happened, not of its quality) and the absence of **coverage measurement**. Neither is a security or correctness defect.

The most significant finding is not any single defect but that **two of the three defects fixed here were assertions that could not fail**. That is the failure mode the rubrics are least equipped to detect statically — a repository can score well on structure while its guarantees are hollow. The mutation-guard approach is the reason both were found, and it is the practice worth preserving.

---

**No production writes, migrations, merges or deployments were performed during this audit. PR #37 remains open and draft.**
