# Website analytics

The public site has a consent-gated first-party analytics collector and code for optional
third-party measurement through the official Google Tag Manager container and Vercel
Analytics/Speed Insights. The first-party collector stores its own aggregate event rows. On
the canonical production origin, after explicit opt-in, the app queues a separate, smaller
sanitized GTM dataLayer payload; GA4 delivery depends on Workspace 2 being configured,
published, and verified. Internal visitor/session IDs are never added to the Google payload.

Official Google identifiers supplied by the owner:

- GTM container: `GTM-K68RVPZB` (Workspace 2, KERIFEM DIGITAL VENTURES)
- GA4 Web stream: `KERIFEM DIGITAL VENTURES` (`G-M95LVKWDYW`, stream ID `16632277151`)
- Production origin: `https://kerifem-digital-ventures.vercel.app`

The code-side consent gate and sanitized event queue are implemented. The GTM Workspace 2
Google tag, event tag, Preview/Tag Assistant, and GA4 Realtime still require verification in
the Google consoles; a successful build or Vercel preview does not prove GA4 is operational.
See [the GTM/GA4 setup and release checklist](analytics-gtm-setup.md).

## What is recorded

One row per event in `public.site_analytics_events`:

| column          | notes                                                                                                                                         |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `created_at`    | server insert time                                                                                                                            |
| `event`         | allow-list: `pageview`, `engagement`, `scroll_depth`, `cta_click`, `quote_click`, `portfolio_click`, `nav_click`, `form_start`, `form_submit` |
| `session_id`    | random, 30-minute rolling window, `sessionStorage` only                                                                                       |
| `visitor_id`    | random first-party id, `localStorage` only — no fingerprinting                                                                                |
| `path`          | pathname, no query string                                                                                                                     |
| `referrer_host` | referring hostname (never full URLs with query params)                                                                                        |
| `utm_*`         | campaign attribution from first-touch (existing attribution system)                                                                           |
| `scroll_depth`  | 25/50/75/100 milestones, once per path per session                                                                                            |
| `engagement_ms` | visible-time delta since last flush                                                                                                           |
| `service`       | `/services/<slug>` tag when applicable                                                                                                        |
| `dedupe_key`    | `session:event:path:minute` — duplicates within a minute are dropped                                                                          |

Sessions are rolled up in `public.site_analytics_sessions` (best-effort upsert per event).

## Definitions

- **Page views** — events with `event='pageview'` (one per route change).
- **Sessions** — distinct `session_id` in range (30-minute rolling inactivity window).
- **Unique visitors** — distinct `visitor_id` in range. May exceed reality if the
  visitor clears storage; this is expected and conservative.
- **Interactions** — `cta_click`, `quote_click`, `portfolio_click`, `nav_click`,
  `scroll_depth`, `form_start`, `form_submit`.
- **Conversion rate** — `form_submit` ÷ `form_start`. Starts count once per session.
- **Avg engagement / session** — summed `engagement_ms` ÷ sessions.
- **Tracking health** — `collecting` (events within 48h), `stale` (no events in 48h),
  `empty` (nothing in selected range), `unavailable` (schema/config missing).

## Bot filtering

The edge collector (`app/api/analytics/collect/route.ts`) drops requests whose
user-agent matches headless/crawler/uptime/preview patterns. Client-side and API both
silently succeed for dropped traffic — analytics never breaks the page.

## Retention

`public.purge_site_analytics('13 months')` deletes events older than the interval and
returns the number of deleted rows. Run manually or via `pg_cron`. Sessions are not
auto-purged (small table). The function exists and is verified in production (2026-11-30);
it has never been executed.

## Privacy and consent

- No analytics event, identifier, or campaign attribution is created or sent before explicit
  opt-in. Consent withdrawal disables subsequent event pushes and best-effort removes
  browser-side first-party tracking keys, queued GTM events, and known Google Analytics
  cookies/storage. It cannot recall events already received by the first-party store or Google.
- GTM is loaded dynamically only after consent, on the exact production origin above, and
  from an allowlisted public route. There is no pre-consent `gtm.js` request or `noscript`
  iframe, and the loader refuses to add a second container or coexist with a direct `gtag.js`
  implementation.
- The application pushes only the custom `kerifem_analytics_event` payload into GTM's
  dataLayer: a canonical safe path, allowlisted event name, optional known service slug,
  sanitized campaign labels, bounded engagement/scroll values, and a reduced referrer host.
  Raw query strings/fragments, form values, quote-receipt paths, and internal first-party
  visitor/session IDs are excluded. Whether a Google tag receives that event depends on the
  console-side Workspace 2 configuration, which is not yet verified.
- The Google Tag's automatic `page_view` and browser-history page-change tracking must be
  disabled in Workspace 2. A single app-driven `page_view` is emitted for each allowlisted
  App Router navigation through the custom event. Require `analytics_storage`; advertising
  consent stays denied. These console settings must be verified before GA4 is called live.
- The first-party collector continues to reject `/admin*`, unrecognized paths and budget-coded
  quote receipts; it stores no IP addresses. Admin reads use the service role only (RLS enabled,
  no public policies). A Supabase migration is required before production collects first-party
  rows: `supabase/migrations/20261130000000_site_analytics.sql`.

Google's browser tag and Vercel Analytics are separate destinations from the private
first-party collector. Do not treat container loading or a successful preview build as proof
that GA4 received a consented event.

## Reporting

`/admin/analytics` (owner-only). Date filters: Today, Yesterday, 7d, 30d, This month,
Previous month, This year, Previous year, Custom (from/to). Metrics are computed from a
bounded window of the most recent 5,000 events in range; if capped, the page says so.
Missing data renders “—”, never an estimate.
