# Post-PR #36 progress — 2026-12-06

This is an interim milestone, not production acceptance. PR #36 was merged as
`89ae1e5e9578f35aecaba11b8aafb7613e570764`; the current branch started there,
which matched `origin/main` when checked.

## Gallery

- **Implemented but not independently verified in a browser:** remove conflicting
  width/height props from `fill` images, accumulate fractional auto-scroll
  increments, react to motion-preference changes, avoid smooth scrolling with
  reduced motion, scope gallery arrow keys to gallery focus, and allow backdrop
  clicks to close the lightbox. Touch, focus management, autoplay and responsive
  rendering still require real-browser verification.
- **Verified by file/registry inspection:** 43 gallery files and 43 registry
  entries, no missing, unmapped or duplicate paths. This does not verify the
  provenance, dimensions or rendering of the images.

## Baseline checks

- Typecheck, lint, format check and build passed before the gallery changes;
  typecheck and lint also passed after them.
- All six backup unit suites passed. `test:backup:pg` exited 42: `initdb` is
  unavailable. No restoration was demonstrated in this environment.
- `test:growthos` passed its in-memory database and mock checks;
  `test:admin-permissions` passed its staged matrix. Neither establishes a
  complete end-to-end production workflow or production authorization.
- Production dependency audit reported two high and one moderate issue,
  including Next.js's nested PostCSS and Zod. Suggested forced upgrades are
  breaking changes and have not been applied.

## Read-only production observations

Supabase migration history returned 17 entries. Some historical versions have
names corresponding to local migrations but different version numbers; do not
blindly replay or repair migration history. The live `growth_is_owner` function
checks `auth.uid()` against a confirmed owner email with an empty search path.
This observation alone does not prove that all routes and policies enforce it.
No database, configuration or production deployment was changed.

## Outstanding

Genuine airline and market screenshots, complete real-browser QA, full GrowthOS
lifecycle verification and remediation, production-schema reconciliation and
isolated migration testing, real PostgreSQL backup/restore, upload and metadata
recovery verification, security remediation, and full acceptance evidence all
remain outstanding. Production migrations, repairs, deployments, infrastructure
changes and other restricted operations require explicit owner approval. Do not
request approval for execution based on this interim milestone.

## Continuation milestone — dependency and recovery work

- **Verified in an isolated local PostgreSQL 16.2 cluster:** `test:backup:pg`
  completed. It applied the repository SQL to a synthetic source, backed up
  and read back an encrypted artifact, checked SHA-256, authenticated
  decryption and a six-file manifest, and restored into a second database
  with a Supabase-compatible fixture. Source and target each had 34 public
  tables, 34 policies and 15 functions; probed row counts matched, four
  prospects and tricky values survived, and owner/non-owner RLS checks passed.
  This test uses `--no-storage` and does not establish uploaded-file recovery,
  off-site availability, live Supabase compatibility, all relationship
  semantics, or production recovery. Auth schema is intentionally excluded.
  Reproduce using a disposable environment with PostgreSQL binaries on PATH or
  `PGBIN`; the test script cleans up its local cluster.
- **Dependency remediation:** PostCSS 8.5.34 is pinned and overridden for
  Next.js 15.5.29, whose production dependency was pinned to 8.4.31. Clean
  `npm ci` and `npm ls postcss` confirm the actual resolved version. This
  addresses the reported PostCSS advisories including high-severity source-map
  path traversal/disclosure and moderate CSS stringify XSS. The override is a
  compatibility deviation from Next's exact dependency and must continue to be
  regression-tested. Formatting, typecheck, lint, build, backup, GrowthOS,
  permissions, assistant, qualification, dedupe, guide, Hunter mock,
  free-analysis, analytics and intelligence checks passed after the update.
- **Still high severity:** production dependency Zod 3.25.76 is affected by
  GHSA-mrhx-c7xc-m3w5 (oversized constrained collections). `npm audit
--omit=dev` reports one high issue after the PostCSS fix. The advisory lists
  versions below 4.6.6 as affected; 4.6.7 is available, but is a major upgrade.
  Bounded array schemas are present in GrowthOS; exposure and mitigations need
  individual review, and the advisory is not suppressed. Do not treat the
  passing tests as proof that the Zod upgrade or runtime exposure is safe.

## Additional read-only production observations

- Production still shows the lifecycle tables with RLS enabled but zero
  policies for contacts, opportunities, communications, notes, tags, prospect
  tags, proposals, proposal revisions, projects, milestones, project tasks,
  onboarding and retention. This can block owner JWT reads and writes.
- `growth_activity` has an authenticated owner SELECT policy but no INSERT
  policy; its CHECK admits only the eight original events. `growth_tasks`
  status is limited to `open` and `done` and the assignee, priority and
  closed-at columns were not found. Audit writes and newer task workflows
  therefore require careful reconciliation; do not assert they work.
- The attribution view exists; task assignment, notification, document and
  backup-ledger tables checked were absent. The pending 000001–000005 file
  hashes still match the existing migration decision sheet. The isolated
  backup drill applied repository migrations to a synthetic fixture, **not** a
  production schema clone; it is not a production-diff or execution-package
  verification. Proposed 000006 is described in the prior deliverables but no
  migration file was found. Full index/function/trigger/grant comparison,
  conflict analysis and safe executable package remain outstanding.
- These observations were SELECT-only. Production was not modified.

## Portfolio and browser progress

- Inspected repository roots and READMEs at Market commit
  `2b07f4ebf87767b3c55077469a3686bac128aa12` and Airline commit
  `778d32c6a3c796bcb6aeeb5bd7b40cc2d788b52b`. Market is a Next.js/SQLite
  storefront with mock payments in development; Airline is an ASP.NET Core
  service with a JWT admin API and Swagger, not an established graphical
  dashboard. No screenshots or application workflow claims have been made.
- A headless Chromium attempt failed at launch because the environment lacks
  `libnspr4.so`, `libnss3.so` and `libnssutil3.so`. No browser QA was completed
  by this attempt. Provision suitable browser libraries and rerun actual
  desktop/tablet/mobile tests, including all gallery interactions and images.

## Consolidated continuation: security and synthetic storage drill

This section supersedes earlier notes about the unresolved Zod advisory and
storage being excluded from every drill. It is not a release acceptance report.

### Security — implemented and regression-tested

- Direct Zod 3.25.76 was in the affected range `<4.6.6` for
  GHSA-mrhx-c7xc-m3w5. Upgraded to 4.6.7. The incompatible one-argument
  `z.record` in the OpenStreetMap importer was changed to use a string key
  schema; importer tests pass. Bounded collections are used in intelligence,
  Hunter and OSM validation. The upgrade remediates the reported package
  advisory, not every possible application-level denial-of-service risk.
- Contact form resolver 4.1.3 expected `ZodError.errors`, which Zod 4 does not
  expose. Upgraded `@hookform/resolvers` to 5.2.2 (compatible with the installed
  React Hook Form 7.92.0). `test:zod-resolver` checks real enquiry schema valid,
  invalid and honeypot paths and is in CI. Browser validation is still untested.
- `npm ci` succeeded; `npm ls` confirms Zod 4.6.7, resolver 5.2.2, PostCSS
  8.5.34 and cross-spawn 7.1.2. `npm audit --omit=dev` reports **0** findings.
  Full `npm audit` still reports five moderate development dependency findings:
  GHSA-c6wh-w8c3-cv3g via ESLint 8 → file-entry-cache → flat-cache → rimraf →
  glob 7.2.3. A fix suggested by npm requires a major ESLint upgrade and remains
  outstanding. Prior critical development cross-spawn findings were addressed
  by lockfile update to 7.1.2; the audit fix also updated typescript-eslint
  8.72.2 → 8.74.0 and its minimatch dependency 10.2.6 → 11.0.10. These changes
  were checked with Node 22 and the combined checks below.
- Passed after clean install: typecheck, lint, format check, build, resolver,
  OSM, backup unit, GrowthOS mock/in-memory, assistant, qualification, guide,
  dedupe, analytics, intelligence, free-analysis, website-research, Hunter
  mock, Hunter database mock and `test:e2e`. The last ran 111 checks using a
  mock Supabase service; it exercises a connected simulated lifecycle but does
  **not** verify hosted RLS, real integrations, or browser interactions.

### Recovery — isolated DB plus mock storage passed

`PGBIN=<PostgreSQL binary directory> npm run test:backup:full` uses two
loopback-only mock Storage REST services and a disposable PostgreSQL 16.2
cluster with synthetic records only. It strips inherited credentials from the
child environment. The drill created an encrypted artifact, read it back,
verified its manifest and SHA-256, restored to a second database and uploaded a
21-byte synthetic document to the empty target mock. The restored database
record contained `synthetic/brief.txt`, matching the restored mock object, whose
independently calculated SHA-256 was
`e4877630426660dcda040084341d5374a3cc19a091f16b0956a6cf6555f48383`.
The eight-file bundle included the database dump and storage manifest/object;
34 tables, 34 policies and 15 functions matched the test's structural probes,
with four prospect records and owner/non-owner prospect RLS checks passing.

The restore previously exited successfully even if a storage upload or
read-back checksum failed; it now reports failure and exits nonzero. Bucket
creation failures also fail the restore, and a full backup without a storage
manifest is rejected. Tests cover verification-result logic; additional
process-level failure-injection tests remain desirable. The mock storage test
is not a hosted Supabase drill. It does not cover every object, missing/orphan
reconciliation, duplicate collisions, concurrent writes, ACL semantics,
off-site recovery, auth users or production credentials. Existing uploads are
upserted by restore: use a disposable target and never rely on this test as
permission to overwrite files.

### Database and product status

A fresh read-only history check still returned 17 entries. For the complete
historical mapping and caveat that names alone cannot prove SQL equivalence,
see `deliverables/05-historical-migration-reconciliation-strategy.md`. The
production catalog count returned 55 GrowthOS indexes, five non-internal
triggers, 13 GrowthOS-named functions and 34 foreign keys; counts are not a
schema diff. The synthetic migration application in the recovery drill is not a
verified production starting schema, does not test a complete migration package
or 000006, and does not establish production owner audit/task workflows.
Comprehensive object-by-object comparison, migration sequence validation and
rollback planning remain outstanding. No production changes were made.

Browser QA and both genuine screenshots remain blocked by missing Chromium NSS
libraries and, for Airline, the unavailable .NET SDK. No browser-based pass is
claimed. Provision compatible offline/approved browser dependencies and .NET,
then run the actual applications with isolated data. Production migrations,
repairs, storage/infrastructure changes, deployment, destructive operations,
paid services and PR merge remain subject to separate explicit owner approval.

## Six-priority continuation — partial engineering milestone

This entry supersedes the earlier statement that the development audit still
reports the ESLint/glob advisory. The six-priority assignment is **not
complete**.

### Dependency security

`GHSA-c6wh-w8c3-cv3g` affected transitive `glob` through ESLint 8.57.1 →
file-entry-cache 6.0.1 → flat-cache 3.2.0 → rimraf 3.0.2 → glob 7.2.3; npm
reported five moderate package findings for that one underlying advisory.
ESLint 9.39.5 uses file-entry-cache 8.0.0 → flat-cache 4.0.1 without that
rimraf/glob path. Next's ESLint configuration declares ESLint 9 compatible.
Both `npm audit` and `npm audit --omit=dev` reported zero findings after a clean
`npm ci`. Lint, typecheck, format, build and the tests listed below passed.
The version upgrade is a major change: ESLint 9's legacy-config mode is
explicitly enabled for the existing `.eslintrc.json`; ESLint warns that this
mode is deprecated and npm warns that this ESLint version is unsupported.
Migration to a supported flat-config toolchain remains a maintenance task.
This is not evidence that all other security risks are resolved.

### Recovery negative tests

Manifest verification now rejects invalid/missing sizes or SHA-256, duplicate
and unsafe artifact paths, a missing database dump declaration, and a full
backup without a declared storage manifest. This stricter validation applies
to legacy format-1 manifests as well; incomplete legacy backups may now be
rejected and require careful investigation, not an integrity bypass. Failed
restores now clean their temporary staging directory on normal exceptions unless
`--keep-staging` is explicitly requested. Forced termination (such as SIGKILL)
cannot be guaranteed to clean temporary files.

`npm run test:backup` passed, including process-level checks that a bad sidecar,
wrong key, altered ciphertext, missing artifact digest and incomplete full
manifest fail before database interaction, retain the original input artifact,
and clean staging. Mock-storage unit tests also detect corrupted read-back and
bucket-creation failure. `test:backup:full` passed again with PostgreSQL 16.2
and one synthetic object. **Not yet covered end-to-end:** missing referenced
files, duplicate target paths, orphan detection, interrupted restores and real
hosted/off-site storage. The current storage restore uses upsert and does not
establish safe collision handling. A complete disaster-recovery acceptance is
not claimed.

### Regression, PR and remaining work

Clean install, full and production audits, lint, typecheck, format, build,
backup, Zod resolver, GrowthOS in-memory/mock and the 111-check mock lifecycle
passed locally. These do not substitute for a real browser or hosted
integration. Before this continuation, PR #37 pointed to this branch and its
quality and Vercel preview checks passed; Supabase preview was skipped without
an identified reason. PR #36 was the merged predecessor on the earlier branch;
PR #37 is based on its merge commit, not a renamed PR #36 branch.

A fresh read-only migration-history check in this continuation again returned
17 entries, matching the previously documented list.

The comprehensive production schema inventory and safe migration package,
browser and accessibility QA, the two genuine portfolio screenshots, full
isolated GrowthOS authorization/lifecycle testing and all remaining recovery
failure cases are still outstanding. No production operation or paid service was
used. All production changes, deployment and merge remain subject to separate
explicit owner approval.

### Additional isolated lifecycle and browser milestone

- **PARTIALLY VERIFIED:** `GROWTHOS_DB_DRILL=1` with `npm run test:backup:pg` executed synthetic linked lifecycle inserts and owner/non-owner RLS against disposable PostgreSQL 16.2, checked invalid task status and missing foreign key rejection and task trigger audit rows. Direct owner insertion into activity was denied, confirming the existing audit policy gap. This does not verify API authorization, sessions, UI workflows, or production behavior. The SQL transaction rolls back.
- **PARTIALLY VERIFIED:** Real Chromium browser QA now runs; see `docs/qa-2026-12-06/README.md` and machine-readable results for scope and limitations. Fixed a previously empty gallery, scrolling target/animation conflict and reduced-motion mobile collapse. Accessibility, contact browser flows and complete project coverage remain outstanding.
- **PARTIALLY VERIFIED:** Real local FEMZYK MARKET homepage and listing served with synthetic local data; a genuine homepage capture replaces its placeholder in the portfolio. No checkout, admin, payment or hosted system validated. Airline .NET execution and genuine captures remain blocked by missing SDK/runtime and external dependencies.
- Migration reconciliation/approval package, individual remaining recovery failures, server authorization, and complete latest-head CI remain outstanding. No production migration, repair, data change, deployment or restore is authorized by these isolated tests; separate written owner approval remains required.

### Defect-closure continuation — partial, not final

- **PARTIALLY VERIFIED / critical unresolved:** Fresh production read-only metadata confirms `growth_activity` is SELECT-only for authenticated with only owner SELECT policy. Application actions silently ignore Supabase insert error results; CRM event names are also absent from the repository event check. Do not add a broad INSERT policy. See `docs/qa-2026-12-06/activity-audit-assessment.md`. A proposed task-assignment trigger was applied twice and tested only in a rolled-back synthetic PostgreSQL 16.2 transaction; CRM and document audit paths are not corrected. Production has not been modified.
- **PARTIALLY VERIFIED:** Storage restore now rejects duplicate manifest targets before Storage API mutation; mock-level test covers rejection and corrected retry. This does not prevent overwrites of existing target files, nor revert a database restored earlier in the pipeline. See `docs/qa-2026-12-06/recovery-failure-matrix.md` for individual gaps.
- **VERIFIED read-only history:** The connector again returned 17 entries. Production task activity is SELECT-only; contacts has RLS enabled but no policies. See the historical strategy for the version/name matrix; catalog equivalence and an execution-ready migration package remain unverified.
- **BLOCKED Airline:** Repository targets .NET 8; `dotnet` is absent and this sandbox cannot reach the official SDK host or NuGet endpoint (TLS connection failure). NuGet restore/build/run and real UI screenshots were not performed. No fake image was substituted.
- **VERIFIED narrow security checks:** `npm audit` and `npm audit --omit=dev` both report zero; effective ESLint configuration still sets `@next/next/no-img-element` and `jsx-a11y/alt-text` to error. Legacy eslintrc mode remains deprecated. Full clean-install regression and latest-head CI must be checked separately.
- No parallel agent-delegation tool is available in this environment; work was performed sequentially. Production migrations, repairs, storage/infrastructure changes, deployment, destructive operations, paid commitments, merge and marking ready remain **REQUIRES OWNER APPROVAL** and were not performed.
- **VERIFIED selected local regression:** clean `npm ci`, format, lint, typecheck, production build, Zod resolver, GrowthOS checks, staged admin-permission matrix, mock lifecycle (111 checks), backup suite and both audits passed after these edits. This is not the full requested browser, migration, recovery or hosted integration regression; lint still emits legacy-config deprecation.

### Audit architecture and recovery continuation — partial

- **PARTIALLY VERIFIED:** `docs/qa-2026-12-06/activity-event-coverage.md` inventories the current task, CRM, proposal, document and lifecycle write paths, event names, actor sources and transaction boundaries. The task-trigger candidate remains the only proposed/tested SQL; CRM and document audit correction, application cutover and durable cross-service handling are not implemented. Do not grant direct activity INSERT. Existing document events and onboarding inserts also ignore returned errors.
- **PARTIALLY VERIFIED:** Storage manifest references, duplicates, unsafe paths, size and checksum are now preflighted against declared bundle bytes before connecting to the target DB. Process tests exercised missing/duplicate/unsafe/inconsistent synthetic references and preserved backup input and staging cleanup; the full synthetic PostgreSQL + mock Storage recovery passed after the change. This does not establish DB-to-Storage reference reconciliation, cross-service atomicity or hosted recovery; see `docs/qa-2026-12-06/recovery-failure-matrix.md`.
- **PARTIALLY VERIFIED:** Chromium 138.0.7204.0 tested synthetic contact invalid/focus, hidden honeypot, intercepted unconfigured error and intercepted success navigation at desktop viewport; all non-GET requests were intercepted and external origins blocked. It is not a live-provider or complete accessibility test. See `scripts/browser/contact-check.cjs` and `docs/qa-2026-12-06/README.md`.
- The Supabase Preview check remains skipped; repository workflows do not identify the reason. No provider-side cause was confirmed and skipped is not a pass. The migration reconciliation matrix, complete audit implementation, real hosted recovery, broader browser/device QA and Airline execution remain incomplete. Production changes, deployment, merge, marking ready, infrastructure modifications and paid actions require separate owner approval and were not performed.

### Completion execution continuation

- **PARTIALLY VERIFIED / critical unresolved:** a new CRM and prospect-document activity trigger candidate and expanded event allowlist were exercised in rolled-back disposable PostgreSQL, alongside the earlier task candidate; see `docs/qa-2026-12-06/activity-audit-assessment.md`. The test also reproduced a distinct actor-forgery vulnerability in the existing `growth_document_events` owner INSERT path. The candidates do not fix that path, project documents, app error handling or external Storage atomicity and must not be deployed as a complete fix.
- **PARTIALLY VERIFIED:** `test:backup:full` now injects an object-upload 503 after a real synthetic PostgreSQL restore, verifies nonzero exit and backup preservation, then explicitly wipes and retries the disposable target successfully. Cross-service atomicity, interruption, orphan and hosted scenarios remain unverified.
- **PARTIALLY VERIFIED:** a real Chromium run added all four project routes at three viewports with all non-GET requests intercepted and external origins blocked. See `docs/qa-2026-12-06/public-results.json`; no broad accessibility or application workflow claim.
- **VERIFIED at pre-continuation head `0578f18`:** quality and Vercel succeeded. The actual Supabase Preview check output states: “This git branch is not associated with any Supabase Branch.” Creating a branch was not attempted because infrastructure changes and paid commitments are not authorized. Latest-head checks after later commits must be inspected separately.
- **PARTIALLY VERIFIED Market:** local seeded product detail and empty cart were captured; checkout with an empty cart displayed that same cart view. Product detail is integrated as a genuine sample-data screenshot. Cart mutation, non-empty checkout, payment, admin and account flows remain untested; no real purchase or non-GET request was sent.
- **VERIFIED mock-only existing-target behavior:** restore upserts and overwrites a preexisting synthetic Storage object. This is not safe for production and does not establish collision protection.
- **VERIFIED read-only metadata:** a fresh connector history listing still contains 17 versions. It does not prove migration SQL equivalence; the detailed production-to-repository schema reconciliation remains incomplete.
- **VERIFIED selected clean regression after integration:** `npm ci`, format, lint, typecheck, build, Zod resolver, backup suite, GrowthOS tests, staged admin permissions, mock lifecycle (111 checks), and full/production-only npm audits passed. ESLint continues to warn about legacy configuration. Fixture PostgreSQL and loopback Storage failure drill commands and scope are documented in the QA evidence. These checks do not prove the critical audit defect closed.

### Document identity remediation — isolated only

- **PARTIALLY VERIFIED:** migration `20261201000006_document_event_identity.sql` removes authenticated direct writes to `growth_document_events`, derives actors in owner-checked security-definer triggers/RPC, and fails document upload/delete closed if audit readiness is absent. Download audit represents authorization, not confirmed bytes. Disposable PostgreSQL tested owner, non-owner, missing/invalid session, anon, service, direct write, spoofed actors and injected audit rollback. This migration has **not** been executed in production and real Supabase session verification is outstanding.
- **PARTIALLY VERIFIED:** in-memory E2E exercises returned-error handling for readiness and access authorization; mock is not RLS evidence. Task and CRM activity remain unresolved, and old prospect-document `growth_activity` events are not implemented by this document-event correction. Storage/DB cross-service atomicity, project subject lifecycle and privileged/cascade immutability remain risks. See `docs/qa-2026-12-06/activity-audit-assessment.md` for rollout/rollback requirements and precise scope.
- **VERIFIED selected regression on the integrated working tree:** clean `npm ci`, format, lint, typecheck, production build, Zod resolver, backup tests, GrowthOS tests, staged permissions, 114-check mock lifecycle, both dependency audits and a mocked Chromium contact check passed. `test:backup:full` passed with synthetic Storage failure/retry. ESLint legacy-config deprecation remains. Subsequent SQL-only hardening was rerun in the disposable PostgreSQL identity drill; these results do not establish production or hosted authorization.

### Audit integrity closure (repository implementation, disposable-verified)

- **VERIFIED on a disposable PostgreSQL 16.2 fixture (not production):** `supabase/migrations/20261201000007_audit_event_integrity.sql` derives every task, CRM, project/milestone/delivery, onboarding, retention, prospect-document and assignment audit row from an owner-session `security definer` trigger in the same statement as the business change, and revokes all client audit write privileges. `scripts/growthos/audit-integrity-check.sql` proves: 17 events with the correct session actor, no event for no-op updates, forged/impersonated/absent-actor/direct/update/delete audit writes denied, non-owner and sessionless privileged writes denied, injected audit failure rolls back the business row, no arbitrary-activity RPC exists, migrations idempotent.
- **VERIFIED (contract level, mock backend):** the previous silent-failure defect is removed — CRM and task actions no longer write `growth_activity` directly and no longer ignore returned errors; they call `growth_lifecycle_audit_ready()` and fail closed with `notice=audit-unavailable` when the migration is absent. `npm run test:e2e` = 145 checks, including a refused CRM mutation that stored no row, every derived event present with the session actor, the document upload gate and the signed-URL gate. Full contract: `docs/qa-2026-12-06/audit-event-contract.md`.
- **Removed as superseded:** `docs/proposals/{task-assignment-audit,crm-document-activity}.sql` and their two test-only checks; the real migration replaces them.
- **Known remaining limits (documented, not claimed fixed):** privileged/superuser audit mutation, nullable `growth_projects.prospect_id` (project-scoped events without a prospect are not attributed), cascade deletion of prospect audit rows, download authorization ≠ confirmed bytes, Storage/DB non-atomicity, and real Supabase JWT verification (mocked locally). No production migration has been applied.
