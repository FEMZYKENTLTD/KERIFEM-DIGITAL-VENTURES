# Final acceptance matrix — expanded owner mandate (2026-11-30)

_Honesty contract: no green tick without evidence. "Verified (harness)" = exercised by the local
e2e harness against a disposable in-memory Supabase mock — it proves server logic, routing,
server actions and auth guards, never pixels. There is no browser in this environment; all visual
verification belongs to the owner on the deployed preview._

Evidence commands available to anyone with the repo:

```bash
npm ci && npm run lint && npm run typecheck && npm run build
npm run test:analytics   # 34
npm run test:dedupe      # 21
npm run test:qualify     # 21
npm run test:assistant   # 119
npm run test:guide       # 20
npm run test:intelligence# 39
npm run test:e2e         # 84 checks — full visitor→…→retention pipeline
```

## P1 — Complete end-to-end verification

| Step                                                                          | Status                | Evidence                                                                                                        |
| ----------------------------------------------------------------------------- | --------------------- | --------------------------------------------------------------------------------------------------------------- |
| 1. Visitor → analytics events collect                                         | ✅ Verified (harness) | full-workflow-check.mjs §1 — 7 events accepted, UTM persisted, minute-dedupe suppresses repeat                  |
| 2. Owner analytics dashboard reports real records                             | ✅ Verified (harness) | §2 — KPI/report/tracking-health/acquisition · anonymous access redirected                                       |
| 3. Public enquiry accepted & stored                                           | ✅ Verified (harness) | §3 — POST /api/enquiry to mock (never production: no Brevo send)                                                |
| 4. Admin inbox & enquiry detail                                               | ✅ Verified (harness) | §4                                                                                                              |
| 5. Promote enquiry → prospect (attribution travels)                           | ✅ Verified (harness) | §5 — first-touch UTM lands in prospect notes                                                                    |
| 6. CRM contact & opportunity                                                  | ✅ Verified (harness) | §6                                                                                                              |
| 7. Pipeline (probability-weighted)                                            | ✅ Verified (harness) | §7                                                                                                              |
| 8. Proposal create → send → accept + revision history                         | ✅ Verified (harness) | §8 — version bumps and ≥2 revision rows; proposal detail + print views render                                   |
| 9. Accepted proposal → delivery project + onboarding auto-seed                | ✅ Verified (harness) | §9                                                                                                              |
| 10. Milestones, tasks, onboarding, progress                                   | ✅ Verified (harness) | §10 — progress persisted (35%)                                                                                  |
| 11. Retention review recorded                                                 | ✅ Verified (harness) | §11                                                                                                             |
| 12. BI: growth analytics, attribution, dashboard counts, deterministic panels | ✅ Verified (harness) | §12 — e2e_launch attribution surfaced; analysis + summary panels render                                         |
| 13. Additional routes (public + owner-only)                                   | ✅ Verified (harness) | §13 — 10 admin/public routes + CSV export (owner-only)                                                          |
| Production enquiry flow                                                       | ⛔ Not run            | Would send owner email (external communication). Deliberately not executed; needs owner approval of a live test |
| Browser-rendered pixels / console / reduced-motion / mobile                   | ⛔ Impossible here    | No browser in sandbox. Owner spot-check required                                                                |
| Disposable records                                                            | ✅                    | All harness records exist only in the in-memory mock; production untouched; nothing to clean up                 |

## P2 — Analytics finish line

| Requirement                              | Status                                                                                   |
| ---------------------------------------- | ---------------------------------------------------------------------------------------- |
| Daily / monthly / yearly / custom ranges | ✅ Implemented (today…prev_year + custom date form) — `lib/analytics/aggregate.ts`       |
| Session calculation                      | ✅ sessions counted; separate from page views and unique visitors                        |
| Engagement estimates                     | ✅ avg engagement seconds; visible-time heartbeats; never estimated beyond recorded data |
| Page interactions                        | ✅ CTA/nav/portfolio/quote clicks, scroll depth, form start/submit                       |
| Campaign attribution                     | ✅ UTM capture + first-touch propagation enquiries → prospects                           |
| Conversion reporting                     | ✅ form funnel + conversion rate; missing data renders "—"                               |
| Production data                          | ⚠️ Zero events in prod until merge + promotion + traffic                                 |

## P3 — Deterministic GrowthOS intelligence

| Capability                    | Status                      | Implementation                                                                  |
| ----------------------------- | --------------------------- | ------------------------------------------------------------------------------- |
| Research summaries            | ✅ Existed + tested         | `lib/growth/research/analysis.ts` (reviewWebsiteFindings)                       |
| Prospect intelligence         | ✅ Existed                  | evidence + qualification scorecard + match UI                                   |
| Service matching              | ✅ Existed (paid-gated)     | OpenAI behind explicit flag + free-only default; manual review always available |
| Qualification explanations    | ✅ Existed                  | reasons/checklist, deterministic                                                |
| Proposal drafting outline     | ✅ Existed                  | `lib/growth/proposal.ts` — draft only, owner edits, never sent                  |
| Campaign performance analysis | ✅ New, tested              | `analyzeCampaignPerformance` — attribution insights with confidence levels      |
| Follow-up recommendations     | ✅ New, tested, in UI       | `recommendFollowUps` — tasks/proposals/retention reviews, evidence-cited        |
| Business performance summary  | ✅ New, tested, in UI + CSV | `buildBusinessPerformanceSummary` — honest "not measured" gaps                  |
| Paid APIs / external calls    | ✅ None added               | Zero-budget preserved; determinism unit-tested (39 assertions)                  |

## P4 — Visual & motion mandate

| Requirement                         | Status                                                                                                                     |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Typography everywhere               | ✅ Existed (Playfair Display + Poppins sitewide)                                                                           |
| Coordinated animated backgrounds    | ✅ New — global fixed aurora + gold engineering grid (`body::before/after`), reduced-motion safe, adaptive grid density    |
| Per-page motion                     | ✅ Existed (Reveal route-aware + service motifs + hero scene)                                                              |
| Service pages as conversion funnels | ✅ Existed (funnel sections, motifs, themes, CTAs) — verified rendering by harness; pixels not verifiable                  |
| Admin command-centre polish         | ✅ New — hover/focus sheen + lift on stat/destination cards; earlier waves removed invented emblems, added system diagrams |
| Technical visuals                   | ✅ Service motifs (SVG), studio hero art, command-core blueprint                                                           |
| Desktop/tablet/mobile               | ⚠️ CSS is responsive; unverifiable without browser — owner must check                                                      |
| prefers-reduced-motion              | ⚠️ Honoured in code (backdrop, motifs, reveal, sheen); visual confirmation needs owner                                     |

## P5 — Delivery capability

| Requirement                            | Status                                                                                                                                                                                                |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PDF proposal export                    | ✅ Print-styled proposal page → browser "Save as PDF" (owner-only)                                                                                                                                    |
| Revision history UI                    | ✅ Proposal detail page — versioned timeline + print view                                                                                                                                             |
| Client-facing project updates          | ✅ Print-styled status document (`/projects/[id]/print`) — owner shares manually; no public link                                                                                                      |
| Task assignment + notifications        | ⛔ Blocked — `growth_tasks` has no assignee column; assignment needs an additive migration and notifications need a delivery channel decision (Brevo/email = external comms). Awaiting owner approval |
| Document management                    | ⛔ Blocked — needs storage bucket/RLS + size-limit decisions; printable documents cover export needs today                                                                                            |
| Project completion records             | ✅ Completion panel on delivered/closed projects — computed from recorded rows                                                                                                                        |
| Retention reminders                    | ✅ In-app — surfaced in recommended actions + due-count in business summary; email/push reminders need approval                                                                                       |
| Exportable reports                     | ✅ `/admin/export/business-summary` CSV — owner-only, no-store, 401 for anonymous                                                                                                                     |
| Integration health monitoring          | ✅ Settings → Integration health — presence booleans only, never secret values                                                                                                                        |
| Backup/recovery verification           | ⛔ Not verifiable from repo/DB — dashboard-only; requested from owner (see P6 doc §6)                                                                                                                 |
| Business-performance summary generator | ✅ Same engine as P3 (panel + CSV)                                                                                                                                                                    |

## P6 — Production schema report

See `docs/production-schema-review-2026-11-30.md`. Highlights:

- ✅ 16 new relations documented: migration history, RLS (15/15 tables enabled, zero policies →
  deny-by-default), indexes, grants, row counts (all lifecycle tables empty), rollback SQL.
- ⚠️ **Finding A (needs owner approval):** `growth_campaign_attribution` view is anonymously
  readable. One-statement fix proposed (`security_invoker=on`) — **not applied**.
- ⚠️ Finding B (informational): default PUBLIC grants on new tables; neutralised by RLS.
- ⛔ Backups cannot be verified from here; owner must confirm in dashboard.

## Owner actions required (in priority order)

1. Approve or reject the attribution-view fix (Finding A) — additive one-liner.
2. Confirm backup status in Supabase dashboard (P6 §6).
3. Merge PR #35 when satisfied → promotion is a separate, explicit approval.
4. After promotion: spot-check homepage, one service page, /admin and ContactForm on mobile.
5. Decide on task assignment/notifications and document management (P5 blockers).
6. Approve a live enquiry test (would send you a real email) or continue without one.
