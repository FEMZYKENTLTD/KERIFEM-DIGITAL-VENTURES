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
