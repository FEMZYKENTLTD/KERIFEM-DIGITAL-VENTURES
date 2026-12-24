# Integration testing — mocked vs real (2026-12-01)

Two distinct suites exist. They are **not** interchangeable and are never silently swapped.

## 1. MOCKED end-to-end — `npm run test:e2e` (runs in CI, PR #35)

`scripts/e2e/full-workflow-check.mjs` boots the production build against
`scripts/e2e/mock-supabase.mjs`, an in-memory PostgREST/GoTrue/Storage stand-in.

- **Proves**: every app code path — pages, server actions, redirects, auth gating, form wiring, attribution math, notifications, document flows — behaves correctly and consistently.
- **Does NOT prove**: real row-level security, real Postgres constraints, real privileges, real storage, or that migrations apply cleanly.
- Current size: **111 checks, 0 failures** (baseline was 86 before the 2026-12-01 work).
- Never touches production; no network calls leave the sandbox.

## 2. REAL integration — `npm run test:integration` (manual, owner-run)

`scripts/integration/real-preview-check.mjs` exercises a **disposable preview**
Supabase project/branch with the service role:

1. Insert an enquiry tagged `integration-test` → read it back → transition `workflow_status` → verify persisted.
2. Ingest a tagged `site_analytics_events` probe row (then deleted).
3. Read `growth_campaign_attribution` via the service role.
4. Soft-delete the test enquiry; delete the analytics probe. No customer data is created, modified, emailed or exposed. Brevo is never called.

**Hard gates** (no override): refuses to run without explicit env; **refuses to run against the production ref** `enhvqlqsuulfjyvmqxxv`; exits non-zero on any failure.

### Status: ⛔ BLOCKED — not run

- Supabase **branching is unavailable on the current plan** (HTTP 402 `entitlement_required`, verified 2026-11-30 via the connector). A subsequent read-only branch listing still showed only the production project's default `main`; no Preview branch exists.
- No owner-approved Preview target or authorization to create one is recorded here. The production project must not be used as a test sandbox, and no real customer communications may be sent.
- **Owner action to unblock** (choose one and explicitly approve it): enable branching on a plan that supports it, or provision a separate disposable Preview project. Do not create a branch/project or use production credentials without that approval. Then run
  `KERIFEM_PREVIEW_SUPABASE_URL=… KERIFEM_PREVIEW_SUPABASE_SECRET_KEY=… npm run test:integration`
  with ALL migrations (including the four pending PR #35 migrations, if approved) applied.

Until that runs, every “database-persisted” claim in this release rests on the mocked suite plus the read-only production probes recorded in `docs/production-schema-review-2026-11-30.md` and `docs/cto-handover-2026-11-30.md`. Real persistence/RLS verification is **not independently verified**.

## CI

`.github/workflows/verify.yml` runs the mocked suite (`test:e2e`) on every PR and push to main. The real suite is deliberately **not** in CI: it needs a preview project and credentials that must never be written into the repo or CI logs without owner approval.

## Rules

- Never run the integration script with production env vars.
- Never point it at real customer enquiries; the tag `integration-test` marks everything it creates.
- Any failure is a release blocker for the affected workflow until triaged.
