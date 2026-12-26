# GA4 through Google Tag Manager

## Owner-provided identifiers

- Website: `https://kerifem-digital-ventures.vercel.app`
- GTM container: `GTM-K68RVPZB`
- GTM workspace: `Workspace 2` (`KERIFEM DIGITAL VENTURES`)
- GA4 stream: `KERIFEM DIGITAL VENTURES` (stream ID `16632277151`)
- GA4 Measurement ID: `G-M95LVKWDYW`

## Status and boundary

The application-side loader and sanitized dataLayer event bridge are implemented in the root
layout. The official GTM script is requested only after an explicit analytics opt-in, on the
exact production origin, and from an allowlisted public route. There is no pre-consent GTM
request, `noscript` iframe, direct `gtag.js` script, or GA4 Measurement ID embedded in the
application. Local and Vercel Preview origins intentionally do not load the production
container, to avoid sending test activity into the owner's production stream.

The Google Analytics connector is not supported in this Arena workspace. The provided
container and Measurement IDs identify the resources, but do not grant console access. I
could not inspect or modify Workspace 2, publish its tags, open Tag Assistant Preview, or
observe GA4 Realtime. **Do not call GA4 operational until the console configuration below is
completed and verified.** No GTM workspace or production GA4 data was changed by this code
work.

## Application event contract

After acceptance, the loader queues Consent Mode defaults (`analytics_storage` and all ad
consent signals denied), updates only `analytics_storage` to granted, queues the GTM start
marker, and then inserts `https://www.googletagmanager.com/gtm.js?id=GTM-K68RVPZB`. On
withdrawal, it updates analytics consent to denied, stops subsequent application event pushes,
and best-effort clears browser-side app tracking storage, queued KERIFEM GTM events, and known
Google Analytics cookies/storage. Ad consent remains denied. This client-side action cannot
recall events already received by the first-party store or Google.

The application pushes one `kerifem_analytics_event` for each consented, allowlisted event.
The payload contains only screened fields: `analytics_event`, `page_location`, `page_path`,
`page_referrer`, `referrer_host`, optional `campaign_source`, `campaign_medium`,
`campaign_name`, `campaign_content`, `campaign_term`, `service`, `scroll_depth`, and
`engagement_time_msec`. `page_location` is the production origin plus a canonical allowlisted
pathname; it never contains a query string or fragment. Campaign labels are screened
slug-shaped values. Internal first-party session/visitor IDs and enquiry values are not
included. `pageview` is mapped to the GA4 event name `page_view`; other allowlisted event names
are passed through.

Admin routes, unknown paths, and `/contact/thank-you/*` budget-coded receipts are excluded.
On an SPA transition to an excluded route, no KERIFEM event is pushed and GTM analytics
consent is set to denied until a safe route is active again. The first-party collector remains
separate and continues to apply its own server-side allowlist and sanitizers.

## Required Workspace 2 configuration

After confirming Workspace 2 is the intended production container:

1. Add one Google tag with Measurement ID `G-M95LVKWDYW`. Use the **Initialization – All Pages**
   trigger; GTM is not inserted until consent and a safe public route, so this trigger runs only
   in that permitted context.
2. Turn off the Google tag's automatic `page_view` on configuration load (`send_page_view` /
   “Send a page view event when this configuration loads”). Do not add a direct `gtag.js` tag
   to the site. The application emits the single sanitized `page_view` for each eligible App
   Router navigation.
3. Require consent `analytics_storage` for the Google tag and every GA4 event tag. Keep
   `ad_storage`, `ad_user_data`, and `ad_personalization` denied. Do not add advertising,
   remarketing, profiling, user-ID, or cross-device tags to this container without a separate
   privacy review.
4. Add one GA4 Event tag with a Custom Event trigger named exactly
   `kerifem_analytics_event`. Set its Event Name from a Data Layer Variable named
   `analytics_event`. Map event parameters from Data Layer Variables with the same names:
   `page_location`, `page_path`, `page_referrer`, `referrer_host`, `campaign_source`,
   `campaign_medium`, `campaign_name`, `campaign_content`, `campaign_term`, `service`,
   `scroll_depth`, and `engagement_time_msec`. Do not use GTM's built-in Page URL, Page Path,
   or Referrer variables for these event parameters; those can contain unscreened query data.
5. In GA4 Enhanced Measurement, disable automatic page-view-on-browser-history changes and
   any automatic collection that is not explicitly approved (including automatic scroll,
   site-search, outbound-click, file-download, and video events). Keep the app's custom event
   as the only source for the page views and interactions described above.
6. If the campaign parameters need to appear as named fields in GA4 reports, register the
   corresponding event-scoped custom dimensions in GA4. Their values are screened labels, not
   raw landing-page query parameters.

Do not submit or publish Workspace 2 until the owner has confirmed the container contents and
approved the planned tags. A workspace preview is not a production publish.

## Verification checklist (requires Google console access)

Run this only after Workspace 2 is configured and the site deployment has separate production
approval. Do not use the official production stream for unapproved preview or synthetic traffic.

1. **Tag Assistant / GTM Preview, before consent:** open the official site in a clean session.
   Confirm the GTM script is absent, no Google tag fires, no KERIFEM identifiers/attribution
   are stored, and no analytics event is sent.
2. **Accept:** confirm the consent default is denied before container initialization and the
   update grants only `analytics_storage`. Confirm one Google tag initializes and exactly one
   `page_view` is sent for the current allowlisted path.
3. **SPA navigation:** navigate to another allowlisted page. Confirm exactly one new
   `page_view`, with a sanitized `page_location` containing only origin + pathname. Confirm no
   automatic browser-history page view duplicates it.
4. **Campaign attribution:** use a harmless short-label test campaign after obtaining approval
   for production test traffic. Confirm the event includes only the screened campaign fields;
   the browser URL query/fragment, email/phone-like values, UUID/token-like values, and raw
   referrer URLs must not appear in the tag payload.
5. **Excluded paths:** confirm no page-view or interaction event is emitted for admin routes,
   unknown routes, or budget-coded quote receipts. On an SPA transition to a receipt path,
   confirm analytics consent is denied for that route and restored only on a later safe route.
6. **Decline/withdraw:** confirm no tag fires before acceptance, and after withdrawal no new
   events are sent. Confirm first-party keys, queued app GTM events, and visible `_ga*` / `_gid`
   cookies are removed where the browser permits deletion; the enquiry form still works.
7. **GA4 Realtime:** only after the Tag Assistant checks pass, confirm the expected `page_view`
   and custom events appear once, with safe page/campaign parameters, and no event before
   acceptance or after withdrawal.

Until these checks are completed, record GTM Preview/Tag Assistant and GA4 Realtime as
**not verified**. The Vercel Preview is intentionally excluded from the production GTM origin
allowlist and can verify only the code-side privacy/consent behavior, not actual GA4 delivery.
