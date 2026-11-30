# CTO mandate handover — 2026-11-30

> **Update (2026-12-01, migration review package):** the 7-item release-readiness directive is executed as far as
> possible without owner approval. **Read `docs/migration-review-2026-12-01.md` first** —
> complete technical review of the four pending migrations (exact SQL, rollbacks, dependencies,
> live-database evidence, security analysis, owner decision sheet). Migrations remain NOT
> applied; nothing merges/promotes/applies without owner approval. Current, authoritative statuses:
> `docs/acceptance-matrix-2026-12-01.md` (supersedes the 2026-11-30 matrix) ·
> `docs/qa-2026-12-01.md` (real-browser QA) · `docs/integration-testing.md` (mocked vs REAL,
> real suite blocked: HTTP 402 branching unavailable) · `docs/production-recovery-2026-12-01.md`
> (evidence-backed, NO backup claims). Four additive migrations are prepared but **not
> applied** — `supabase/migrations/20261201000001` attribution service-role hardening,
> `…000002` task assignment + in-app notifications, `…000003` private document management,
> `…000004` lifecycle owner policies (owner JWT currently sees 0 rows, silently — Finding B).
> E2E suite is now 111 checks (was 86), 0 failures, mocked. Nothing was merged, deployed,
> emailed or applied to production. The live enquiry test remains un-run by design.

> **Update (later on 2026-11-30):** the owner expanded the mandate (P1–P6); see the 2026-12-01
> banner above for current truth (it supersedes this one).

Scope of this change wave: first-party analytics, admin command-centre hero rebuild,
GrowthOS CRM/delivery lifecycle (data layer + owner UI). Companion doc: `docs/analytics.md`.

## Architecture at a glance

```
Public site (Next.js App Router, static + RSC)
  └─ <AnalyticsTracker/> (client, in root layout)
       ├─ pageview / scroll_depth / engagement heartbeats / pagehide flush
       └─ delegated click tracking: [data-analytics] attr wins;
          else #contact→cta_click, /portfolio*→portfolio_click, /services/*→nav_click
  └─ components/ContactForm → form_start (first focus) / form_submit (success)
  └─ POST /api/analytics/collect  (edge: bot-drop, allow-list, 4 KB cap, minute dedupe, 204 always)
       └─ Supabase REST (service role, never exposed to browser)
            ├─ site_analytics_events   (RLS on, no public policies)
            └─ site_analytics_sessions (RLS on, no public policies)
Owner workspace /admin/* (Supabase Auth, owner-only: femzykenterprisesltd@gmail.com)
  ├─ /admin/analytics          first-party report (server-rendered, CSS charts)
  └─ /admin/growth-os/*        discovery · prospects · pipeline · tasks · campaigns
                               analytics (stage + campaign attribution) · proposals
                               projects · settings
```

## Schema (this wave, additive only)

`supabase/migrations/20261130000000_site_analytics.sql` — applied 2026-11-30 (owner approved)
`supabase/migrations/20261130000001_growthos_lifecycle.sql` — applied 2026-11-30 (owner approved)

New relations: `site_analytics_events`, `site_analytics_sessions`, `growth_contacts`,
`growth_opportunities`, `growth_communications`, `growth_notes`, `growth_tags`,
`growth_prospect_tags`, `growth_proposals`, `growth_proposal_revisions`, `growth_projects`,
`growth_milestones`, `growth_project_tasks`, `growth_onboarding_checklist`,
`growth_retention_reviews`, view `growth_campaign_attribution` (verified 2026-12-01 via connector: `security_invoker=true`,
but granted to anon/authenticated — Finding A in `docs/production-schema-review-2026-11-30.md`;
fix prepared, held for owner approval),
function `purge_site_analytics(interval)`.

All new tables have RLS enabled and no public/anon policies — owner reads/writes go
through the authenticated owner session (SSR client) or the server-side service role,
exactly as the existing `growth_*` tables behave. `/admin*` routes are skipped by the
tracker; Vercel Analytics/Speed Insights (production only) remain separate.

Rollback (never run on prod without owner approval):
`drop table` statements listed at the top of each migration file. Nothing in this wave
alters or deletes existing tables/data.

## Environment variables (names only — values live in Vercel/Supabase, never in git)

`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`,
`NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY`,
`SUPABASE_SERVICE_ROLE_KEY`, `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, `ENQUIRY_TO_EMAIL`,
`NEXT_PUBLIC_SITE_URL`, `GROWTHOS_GOOGLE_CLIENT_ID`, `GROWTHOS_GOOGLE_CLIENT_SECRET`,
`GROWTHOS_GMAIL_ENCRYPTION_KEY`, `GROWTHOS_GMAIL_REDIRECT_URI`, `OPENAI_API_KEY`,
`GROWTHOS_OPENAI_MODEL`, `HUNTER_API_KEY`, `HUNTER_FREE_DISCOVERY_ENABLED`, `VERCEL_ENV`.

## Integrations and their status

- GitHub — branch/PR workflow only; this wave ships as a PR, owner merges.
- Vercel — production alias kerifem-digital-ventures.vercel.app; preview per PR; promotion = owner action.
- Supabase — Auth (owner-only gate), Postgres (13 → 29 tables), RLS (all tables),
  service-role REST layer (`lib/enquiry-store.ts`), Storage not yet used.
- Brevo — enquiry notification email (existing; not re-verified this wave — send test
  to the owner's address is an external action, needs approval).
- Vercel Analytics + Speed Insights — kept, production only, admin paths stripped.

## GrowthOS user guide (owner)

1. Enquiry inbox (`/admin/enquiries`) — submissions arrive from the site form; status,
   notification outcome and notes are all recorded; nothing is emailed without the existing
   (already live) Brevo notification path.
2. Prospects — add manually or via Company discovery (free, OpenStreetMap-based, zero-budget).
   Duplicates are flagged, never merged automatically.
3. Intelligence tab on each prospect — sourced evidence, AI-assisted service matching with
   confidence; recommendations are labelled as such and never auto-applied.
4. CRM (new) — on each prospect page: contacts (source + confidence), communication log,
   notes, opportunities (indicative budget ranges — never fixed quotes — with probability),
   proposals (draft → sent → accepted/declined/expired, versioned revisions).
5. Pipeline — two views: prospect stages (manually assigned) and the opportunity deal
   pipeline with probability-weighted value (indicative).
6. Projects — accepted proposals convert to delivery projects (“Create delivery project”):
   onboarding checklist (auto-seeded), milestones, tasks with dependencies, progress
   (set by you), retention reviews after delivery.
7. Campaigns — UTM-stamped links; enquiries attribute via first-touch UTM; the
   `growth_campaign_attribution` view reports enquiries per campaign from real records.
8. AI assistance — service matching, qualification and free analysis are deterministic/
   heuristic unless OPENAI_API_KEY is configured; outputs distinguish sourced facts from
   recommendations and require owner approval for consequential actions. No outreach is
   ever sent automatically.

## Security model

Owner-only admin behind Supabase Auth (`email + email_confirmed_at` + hard-coded owner
email). RLS on every table; no public policies anywhere in growth*\* or site_analytics*_.
Analytics collector: allow-list events, 4 KB bodies, cross-site POST rejection, bot UA
drop, minute-level duplicate suppression. No IP storage. Secrets only in Vercel/Supabase.
`.env_` files are not committed.

## Backup & recovery

Supabase daily backups (plan-dependent — dashboard confirmation requested from owner; see
P6 review §6) plus additive-only migrations with documented
rollback. Vercel keeps immutable deployments; rollback to a previous production deployment
is a promotion action (owner-approved). Enquiry records are never hard-deleted except via
the deliberate, audited recycle-bin flow.

## Deployment instructions

1. Merge this PR (owner action). 2. Vercel builds main; promotion to production = owner action.
2. Supabase migrations were already applied (2026-11-30, additive) — no post-merge DB step.
3. First-party analytics begin collecting automatically after promotion; verify
   `/admin/analytics` shows “Tracking health: collecting” within minutes of real traffic.

## Test evidence (2026-11-30, local + CI)

- `npm run build` — exit 0 (all routes incl. /admin/analytics, /admin/growth-os/projects,
  /admin/growth-os/proposals)
- `npm run lint` — 0 errors · `npm run format:check` — clean · `npx tsc --noEmit` — clean
- `npm run test:analytics` — 34 checks · `test:dedupe` — 21 · `test:qualify` — 21
- `npm run test:assistant` — 119 · `npm run test:guide` — 20 pages
- `npm run test:intelligence` — 39 · `npm run test:e2e` — 84→86 checks (visitor→analytics→enquiry→promote→CRM→pipeline→proposal→accept→project→retention→BI)
- Supabase (production project enhvqlqsuulfjyvmqxxv): migration 1+2 applied; tables,
  indexes, view and function verified via information_schema/pg_proc; synthetic
  11-insert lifecycle chain executed and rolled back (zero residue); analytics
  insert + dedupe verified with a probe row that was then deleted.
- NO BROWSER AVAILABLE in the build sandbox — pixel/visual behaviour, client-side
  navigation, animation rendering and mobile layouts were NOT verified by me.
  A server-side E2E harness now exists (`npm run test:e2e`, 86 checks) covering
  visitor→…→retention flows against a disposable in-memory mock — but pixels remain
  unverified. Owner must spot-check on the deployed preview. Print/PDF export of
  proposals and client status updates IS wired (browser print → Save as PDF).

## Completion matrix

| Area                                                                                   | Status                                                                                                                                                                                                                                | Notes                                                         |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Website routes & incident fix                                                          | Implemented & verified (content-level) / visually UNVERIFIED (no browser)                                                                                                                                                             | prior incident PR #34                                         |
| First-party analytics (collect → store → report)                                       | Implemented; verified DB+unit+harness (84→86 e2e checks incl. report rendering); still zero production data until promotion + traffic                                                                                                 | owner applies nothing — live after promotion                  |
| Admin analytics dashboard + date filters                                               | Implemented & verified (build/lint/types); visual UNVERIFIED                                                                                                                                                                          |                                                               |
| Admin command centre (no invented logo)                                                | Implemented: letter-K emblems removed, technical blueprint/SVG system diagrams                                                                                                                                                        | approved-asset logo still doesn't exist — owner to supply one |
| Typography audit / motion system per page                                              | PARTIAL — Lumina system retained; new coordinated global backdrop (all public pages), route-aware reveal, admin command-centre sheen; per-page personality tuning + reduced-motion pixel audit still need a browser (owner)           |                                                               |
| 7 service pages (independent positioning)                                              | PARTIAL — pages exist with real copy; full marketable depth (process/evidence/FAQs/SEO per page) outstanding                                                                                                                          |                                                               |
| GrowthOS discovery (zero-budget, OSM)                                                  | Implemented (existing, CI-tested)                                                                                                                                                                                                     | no live discovery run performed                               |
| CRM depth (contacts/comms/notes/opportunities/proposals/projects/onboarding/retention) | Implemented & verified at DB layer; UI build-clean; save-flows UNVERIFIED in browser                                                                                                                                                  |                                                               |
| Pipeline (prospects + opportunities + weighted value)                                  | Implemented                                                                                                                                                                                                                           |                                                               |
| Campaign attribution (real records)                                                    | Implemented (view + GrowthOS analytics panel)                                                                                                                                                                                         | needs UTM-tagged traffic to show data                         |
| Client onboarding / delivery / retention                                               | Implemented (onboarding checklist auto-seeded from accepted proposals)                                                                                                                                                                |                                                               |
| Business-intelligence dashboards                                                       | PARTIAL — stage counts, weighted pipeline, analytics, attribution; revenue/quotation BI not possible (no revenue records exist)                                                                                                       |                                                               |
| AI assistance throughout                                                               | Deterministic layer complete (campaign analysis, follow-up recommendations, business performance summary — tested, 39 assertions, in UI + CSV) alongside existing qualification/match/research tooling; paid models remain flag-gated | no paid-model dependency                                      |
| Enquiry → Brevo notification                                                           | Implemented (existing); not re-verified this wave                                                                                                                                                                                     | test send needs owner approval                                |
| Gmail/OAuth connections (GrowthOS)                                                     | Implemented (existing); not re-verified                                                                                                                                                                                               |                                                               |
| PDF export of proposals                                                                | Implemented — print-styled proposal document (browser Save-as-PDF, owner-only) + client status update print view                                                                                                                      |                                                               |
| Email campaigns / outreach sending                                                     | NOT implemented (by design until owner approves)                                                                                                                                                                                      |                                                               |
| Browser-based E2E QA (routes, funnels, mobile, reduced-motion)                         | PARTIAL — automated server-side harness green (86 checks); pixel/mobile/reduced-motion QA BLOCKED — no browser                                                                                                                        | owner verification required                                   |
| Multi-user ownership/assignment                                                        | NOT implemented — single-owner model by design                                                                                                                                                                                        |                                                               |

Legend: verified = executed and passing in this environment; unverified = built and
build/type/lint-clean but not exercised end-to-end; NOT implemented = scoped but not built.
