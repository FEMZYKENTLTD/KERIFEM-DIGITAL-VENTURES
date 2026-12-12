# Performance and accessibility report

## Verified facts

All figures below come from committed evidence in `docs/qa-2026-12-06/`, not from memory
or estimation. The evidence files are artifacts written by CI runs.

### Performance

`docs/qa-2026-12-06/perf-results.json`, measured 2026-12-07T01:35Z.

| Profile | Route        | Load (ms) | LCP (ms) | CLS   | Requests | Total  | JS   |
| ------- | ------------ | --------- | -------- | ----- | -------- | ------ | ---- |
| desktop | `/`          | 227       | 3096     | **0** | 24       | 45 KB  | 1 KB |
| desktop | `/portfolio` | 298       | 1068     | **0** | 42       | 270 KB | 1 KB |
| desktop | `/contact`   | 202       | 1024     | **0** | 24       | 8 KB   | 1 KB |
| mobile  | `/`          | 1560      | 1984     | **0** | 21       | 15 KB  | 1 KB |
| mobile  | `/portfolio` | 2047      | 1048     | **0** | 29       | 112 KB | 1 KB |
| mobile  | `/contact`   | 1624      | 728      | **0** | 23       | 7 KB   | 1 KB |

**CLS is 0 on every measured route.** That is a real measurement recorded in the file, not
an inference.

Interpretation, stated carefully:

- **LCP range 728–3096 ms.** Every route is inside the 4 s "needs improvement" ceiling and
  most are inside the 2.5 s "good" threshold. The one outlier — desktop `/`, 3096 ms — is
  above the good threshold. It is a single configuration (desktop, `/`) and its measured
  LCP element is a `span`, not an image, so this is a layout/font/exposure issue rather
  than an oversized asset (`imageKB` is 44 of a 45 KB page).
- **JavaScript payload is 1 KB on every route.** That is unusually low and it is the
  reason the interaction budget is healthy: the site is server-rendered with minimal
  client hydration.
- **`/portfolio` is the heaviest page** at 270 KB desktop, driven by 42 requests. Still
  comfortably inside budget.

A note that belongs in the record: an earlier version of this file measured
`/services/creative-canvas`, a slug that is **not** a service page and returns 404. Those
numbers described an error page and have been removed rather than republished. The probe
now measures `/services/design` and aborts if any measured route is not HTTP 200 — a
guard against measuring the wrong thing and reporting it as good news.

### Accessibility

| Fact                       | Value            | Source                                                   |
| -------------------------- | ---------------- | -------------------------------------------------------- |
| axe-core scan, WCAG 2.2 AA | **0 violations** | CI step `axe-core accessibility scan`, run `48663091831` |
| Pages crawled              | 32               | `scripts/site/audit.cjs`                                 |
| Images checked             | 94               | same                                                     |
| Internal links checked     | 25               | same                                                     |
| External links checked     | 15               | same                                                     |
| Problems                   | **0**            | same                                                     |

The WCAG claim is bounded: axe-core automates a subset of WCAG 2.2 AA (roughly a third of
the success criteria are machine-testable). Zero axe violations means no _automatically
detectable_ barrier on the crawled pages. It does not mean the site is accessible to every
user; manual testing with assistive technology is the only way to establish that, and it
has not been done.

### Site integrity

| Fact           | Value                                            |
| -------------- | ------------------------------------------------ |
| Pages crawled  | 32                                               |
| Images         | 94                                               |
| Internal links | 25                                               |
| External links | 15                                               |
| Problems       | **0**                                            |
| Base           | `http://127.0.0.1:3400` (local production build) |

Measured after the dead-link fix (G-11). Before that fix, 2 of 9 portfolio links returned
404 — see `remediation-log.md`.

## Findings

### P-01 — Desktop LCP on `/` exceeds the "good" threshold. **P3, open.**

3096 ms against a 2500 ms good threshold. The measured LCP element is a `span`, the page
is 45 KB total with 1 KB of JS, so the cost is not payload. Most likely font swap or a
deferred render. Not investigated further because:

- the affected surface is one route in one profile,
- mobile `/` at 1984 ms is inside the good threshold, so it is not a systemic problem,
- and changing render timing to chase a single Lighthouse number risks a real regression
  for a synthetic gain.

Recorded as a recommendation with a specific next step: profile the `/` LCP element in a
Chrome trace and check `font-display` and any above-the-fold dynamic import.

### P-02 — No manual accessibility testing has been performed. **P3, open.**

axe covers what axe covers. Keyboard navigation, screen-reader announcements, focus order
and motion preference need a human with assistive technology. This has not been done and
is not claimed.

### P-03 — Performance is measured on three routes only. **P4, open.**

32 pages are crawled for correctness, but only `/`, `/portfolio` and `/contact` are timed.
A slow page elsewhere would not be caught.

## What this report does not claim

- It does not claim the site is accessible. It claims an automated scan found nothing on
  the pages crawled.
- It does not claim the site is fast everywhere. It claims six named measurements.
- CLS of 0 is a measured value at a point in time, not a guarantee.
