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
