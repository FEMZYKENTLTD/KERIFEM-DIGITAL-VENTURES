# Deployment readiness — KERIFEM DIGITAL VENTURES / GrowthOS

Last updated: 2026-11-28 · Branch: `arena/5c8774ef-kerifem-digital-ventures` · PR: #32

Honesty note: this checklist records what was actually verified. "Untested" means nobody has
checked it, not that it works.

## Verified locally and in CI

- [x] `npm run build` — 40/40 static pages, production build passes
- [x] `npx tsc --noEmit` — clean
- [x] `npm run lint` (in CI) — passes
- [x] `npm run format:check` (in CI) — passes
- [x] `npm run test:guide` — all 20 public pages, sample searches, unknown query
- [x] `npm run test:assistant` — 107 assertions
- [x] `npm run test:dedupe` — 21 assertions
- [x] `npm run test:smoke` — public routes, 404, enquiry rejection paths (against unconfigured local dev server)
- [x] GitHub Actions "Verify" on PR #32 — **success** (run 46183342015)

## Database (Supabase project `enhvqlqsuulfjyvmqxxv`, "Kerifem Enquiries")

- [x] `growth_campaigns` table applied as additive migration (`supabase/migrations/20261128090000_growthos_campaigns.sql`); owner-only RLS mirroring `growth_is_owner()`; `service_role` revoked; no existing tables altered.
- [ ] Enquiry → campaign join has not been run against real data (no attributed enquiries recorded yet).
- [ ] `supabase/enquiry-metrics.sql` — charts function is staged in-repo; not confirmed applied to production.

## Production environment (Vercel project `kerifem-digital-ventures`)

Reported state at time of writing — **not modified by this work**:

- Production currently serves a promoted redeploy of `arena/e019e19a-kerifem-digital-ventures` (the Houston pilot branch, commit e9727fe), NOT `main` (a707f8f) and NOT this branch.
- Domains `kerifem-digital-ventures.app` and `kerifem-digital-ventures.vercel.app` are verified and attached.
- Hobby plan (`plan: "hobby"`), Web Analytics + Speed Insights enabled, Node 22.x.
- Production env var key names seen (values never read): `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_JWT_SECRET`, `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, `ENQUIRY_ADMIN_PASSWORD`, `ENQUIRY_TO_EMAIL`, `WEB3FORMS_ACCESS_KEY`, plus integration-linked Postgres/Supabase keys. One `SUPABASE_PUBLISHABLE_KEY` exists only on a branch-scoped Preview entry.

## Not verified / owner decisions required before promoting

- [ ] **Visual verification** of the luminous hero, assistant UI and admin restyle — no screenshot tooling was available on this machine; CI cannot check appearance.
- [ ] **Enquiry → GrowthOS promotion** — button renders but has never been used in production; test on a Preview deployment with a synthetic enquiry first.
- [ ] **Duplicate guard** — behaviour verified by unit tests only; never triggered in the live admin.
- [ ] **Budget bands** — new options render but have not been exercised end-to-end with a stored legacy value.
- [ ] **Attribution panels** — no real UTM-tagged enquiry has been submitted yet; verify one on Preview.
- [ ] **Houston pilot** — still unvalidated; production should not be promoted on its account.
- [ ] Promote `main` to production only after: PR #32 merge → `verify.yml` green on `main` → Preview review of the pages above → explicit owner approval.
- [ ] Rotate any credentials that have left your control before go-live (never pasted into chat/Git).
- [ ] Legal drafts (privacy/terms/cookies) and screenshot permissions need owner review before advertising claims of compliance.
- [ ] Backup/export of the production database before any future migration beyond additive DDL.

## Rollback path

- Vercel instant rollback to the current production deployment (`isRollbackCandidate: true`) if an owner promotes and reverts.
- `growth_campaigns` is additive; removing owners' data does nothing to existing flows. To roll back fully: `drop table public.growth_campaigns;` after exporting any rows, and revert the merge commit.
