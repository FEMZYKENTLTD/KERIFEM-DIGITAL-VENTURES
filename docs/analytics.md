# First-party website analytics

Privacy-conscious, first-party measurement for the public site. No third-party analytics
substitute is required, and no personal data is collected. Vercel Analytics/Speed Insights
remain enabled separately (production only) for Core Web Vitals.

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

## Privacy

No IP addresses are stored. No third-party calls. Visitor id never leaves the
first-party tables. Admin reads via service role only (RLS enabled, no public policies).
Analytics events skip `/admin*` routes entirely. A Supabase migration is required
before production collects anything: `supabase/migrations/20261130000000_site_analytics.sql`.

## Reporting

`/admin/analytics` (owner-only). Date filters: Today, Yesterday, 7d, 30d, This month,
Previous month, This year, Previous year, Custom (from/to). Metrics are computed from a
bounded window of the most recent 5,000 events in range; if capped, the page says so.
Missing data renders “—”, never an estimate.
