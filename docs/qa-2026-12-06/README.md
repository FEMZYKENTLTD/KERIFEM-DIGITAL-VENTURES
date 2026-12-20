# Local browser evidence — 2026-12-06

**PARTIALLY VERIFIED.** Chromium 138.0.7204.0, local development server, 1440×900, 768×1024 and 390×844 emulated viewports; `public-results.json` records individual assertions. The scripted checks visited the home, about, services, contact, seven service detail and portfolio routes; checked HTTP status, page-wide horizontal overflow, uncaught page exceptions, 43 distinct graphics paths, lightbox opening, body lock, right-arrow navigation, Escape and backdrop closing. Motion-enabled desktop autoplay, hover pause and resume were tested separately. Reduced-motion mode was used for the three viewport passes. Images are local browser captures, not production screenshots.

Initial browser testing discovered an empty gallery (default asset registry not connected), an incorrectly targeted scrolling element / conflicting CSS animation, and the reduced-motion message collapsing the gallery viewport on mobile. These were corrected. A subsequent run passed the recorded assertions. One intermediate run timed out waiting for a stable gallery card, and a rerun after stopping a second local dev server passed; this is not proof that performance/stability issues are absent.

**Not verified:** all individual image rendering or every graphic interaction; touch swipe on a real device, focus trap/restoration and full accessibility audit; console warnings and complete network-failure inventory; contact validation and success/error/honeypot through the browser; all portfolio project pages and interactions; production, cross-browser or device QA. HTTP 200 does not prove functional completeness. The screenshots under this directory are QA evidence, not project marketing claims.

The local Market app at commit `2b07f4ebf87767b3c55077469a3686bac128aa12` served the home page and `/shop/all` with HTTP 200, using a local isolated SQLite database and randomly generated admin password. `market-listing.png` and `public/projects/femzyk-market-storefront.webp` are genuine captures. No purchase, payment, authentication, or administrative workflow was verified; a development-only password override was applied in the disposable clone and is not part of this repository. No live services or customer data were used.

Reproduction: provision Playwright Core and Sparticuz Chromium externally, and required system libraries; start the site on a local unconfigured test server, then run `BROWSER_MODULES=/absolute/path/to/node_modules LD_LIBRARY_PATH=/path/to/nss/libs node scripts/browser/public-check.cjs`. The script restricts its target to `127.0.0.1` and must never point to production. NSS/NSPR were locally built from source via the NSS gyp/ninja build because system libraries were absent; this environment is ephemeral.

## Contact flow continuation

**PARTIALLY VERIFIED:** `scripts/browser/contact-check.cjs` ran Chromium 138.0.7204.0 at 1280×900 against the local production build. Invalid fields displayed an error and focused the first invalid field without a request; a populated hidden honeypot prevented submission; an intercepted synthetic 503 retained input and displayed the unconfigured message; an intercepted synthetic success navigated to the receipt. All non-GET requests were intercepted, external origins blocked, and only synthetic data was used. No real enquiry or provider was contacted. The test does not verify server-side honeypot behavior in a browser, provider failures, all viewports or assistive technology.

## Additional route coverage

The public Chromium script now intercepts all non-GET requests and blocks external origins. A new three-viewport run visited the four project routes `knowledge-land-cbt`, `femzyk-fleet`, `resumerank` and `contact-book-pro` in addition to the prior routes; each returned 200 without page-wide horizontal overflow. Gallery and existing lightbox assertions passed; `public-results.json` contains individual results. HTTP status and overflow do not verify each project's functionality or all images. Touch/swipe, exhaustive console/network failures, external links and full accessibility remain unverified. The production build served only as a local test target.

## Market product and empty cart

In the local disposable Market clone at `2b07f4ebf87767b3c55077469a3686bac128aa12`, Chromium visited `/shop/all`, a seeded `/products/femzyk-lumora-candle-warmer` detail, `/cart` and `/checkout`. Each navigation returned HTTP 200; an empty cart caused checkout to display the empty-cart view. Captures: `market-products.png`, `market-cart.png`, and the earlier `market-listing.png`. The product detail image was resized and integrated into the portfolio. All browser non-GET requests were intercepted and external origins blocked. **Not tested:** cart mutation, checkout with items, payment, authentication or admin. Sample prices are test seed data, not a live offer or a completed purchase.

## 2026-12-06 matrix rerun (Chromium 138.0.7204.0, local production build)

`scripts/browser/public-check.cjs` result file: `docs/qa-2026-12-06/public-results.json`
— **99 checks, 99 PASS**, three viewports (1440×900 desktop, 768×1024 tablet,
390×844 mobile with touch):

- 17 routes × 3 viewports: `/`, `/about`, `/services`, all seven service pages,
  `/portfolio`, and the four portfolio case routes — HTTP 200 with zero
  horizontal overflow.
- Gallery: 43 cards, 43 distinct image paths fetched and all 200; lightbox open
  with body scroll lock, keyboard next, Escape close + scroll restore, backdrop
  close.
- Motion: autoplay advances, hover pauses, hover-exit resumes; the
  reduced-motion contexts render the static variant (`.graphics-reduced-motion`).
- Accessibility basics on `/portfolio`: exactly one `h1`, all images have `alt`,
  no nameless links, no heading-level skips (fixed in this commit by moving the
  "FEMZYK portfolio" `aside` after the page `h1`), `lang="en"`, non-trivial
  `<title>`, and Tab move to a real interactive element with a visible focus ring.
- Console: only `net::ERR_FAILED` notices from third-party fonts that the test
  harness aborts by design; no application errors, no page exceptions.
- Contact (`scripts/browser/contact-check.cjs`): invalid-submit validation and
  focus, honeypot short-circuit, intercepted 503 preserving the user's input,
  intercepted success navigation to the receipt — 1280×900.

Explicitly NOT covered by the browser matrix: real provider email delivery,
non-intercepted contact submission against a live backend, exhaustive
per-page link-crawl beyond the 17 routes, screen-reader (NVDA/VoiceOver)
walkthroughs, and cross-browser (Firefox/WebKit) execution.

## Application-layer authorization (2026-12-06)

`npm run test:admin-authorization` — **28 checks, 0 failures**. It boots the
production build against the disposable mock with bearer-token enforcement
switched on, so every backend call must present the owner token, then drives
real HTTP:

- 9 admin surfaces (`/admin`, GrowthOS home/prospects/tasks/notifications/
  projects/pipeline, `/admin/analytics`, the CSV export route) refuse an
  anonymous visitor — HTML pages redirect to `/admin/sign-in`, the export route
  answers `401`.
- The same 9 surfaces refuse a **confirmed non-owner user with a valid session**
  the same way.
- The owner reaches the workspace (200) and receives the task-creation form.
- Server-action POSTs from anonymous and non-owner sessions are redirected to
  sign-in and **store no row**; the identical POST from the owner is accepted.
- An invalid/expired bearer token is refused.

Scope limit, stated deliberately: this is the Next.js layer (session cookie →
`requireOwner` → owner email confirmation). It is **not** database RLS proof.
Database RLS and trigger authorization are proven separately by the disposable
PostgreSQL drills (`scripts/growthos/postgres-lifecycle-check.sql`,
`audit-integrity-check.sql`, `document-identity-check.sql`,
`anon-privilege-check.sql`, `analytics-purge-check.sql`), which the same CI job
now runs.

Not covered: a real hosted Supabase session (mocked GoTrue `/auth/v1/user`),
multi-manager roles (the staged permission matrix is policy-only and not wired to
sessions), and MFA/password policies.
