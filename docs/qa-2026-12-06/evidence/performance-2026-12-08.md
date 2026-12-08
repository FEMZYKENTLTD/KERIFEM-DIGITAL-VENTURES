# Performance results — measured on CI, not in the sandbox

All numbers below were produced by `.github/workflows/verify.yml` on commit
`d15050f` (run 48015101609), Chromium, against a production build served by
`next start`. They are read from the run's check-run annotations, which the harness
emits so the figures are visible without downloading artifacts.

## Core Web Vitals by route and profile

Mobile is throttled (CPU + network emulation); desktop is unthrottled.

| Profile | Route              | Load    | LCP    | INP          | CLS       | Requests | Transfer |
| ------- | ------------------ | ------- | ------ | ------------ | --------- | -------- | -------- |
| mobile  | `/`                | 1548 ms | 567 ms | 64 ms        | **0.028** | 26       | 916 KB   |
| mobile  | `/contact`         | 1576 ms | 491 ms | not measured | **0.005** | 32       | 1051 KB  |
| mobile  | `/portfolio`       | 1998 ms | 827 ms | 32 ms        | **0.000** | 34       | 1091 KB  |
| mobile  | `/services/design` | 1427 ms | 490 ms | 56 ms        | **0.000** | 30       | 1011 KB  |
| desktop | `/`                | 194 ms  | 365 ms | 40 ms        | **0.000** | 29       | 945 KB   |
| desktop | `/contact`         | 165 ms  | 236 ms | not measured | **0.001** | 37       | 1185 KB  |
| desktop | `/portfolio`       | 222 ms  | 230 ms | 24 ms        | **0.001** | 47       | 1248 KB  |
| desktop | `/services/design` | 125 ms  | 186 ms | 16 ms        | **0.000** | 33       | 1099 KB  |

Every route is inside the "good" thresholds for all three metrics (LCP < 2500 ms,
INP < 200 ms, CLS < 0.1). The worst value is CLS 0.028 on mobile `/`, with a
"good" ceiling of 0.1.

`INP not measured` on `/contact` is honest, not a zero: the harness drives one real
interaction and `/contact` contains no `main a`/`main button` in its initial
viewport, so no interaction timing was recorded. It is reported as null rather than
as a perfect score.

## How the CLS numbers got here

The first CI run of this harness reported CLS 0.171 (mobile `/`), 0.149
(`/contact`), 0.018 (`/services/design`). The sandbox had measured 0 for the same
routes, so the sandbox figure was wrong — it has no browser and was measuring
something else. Correcting that took four measurement steps, and three of them
proved a theory wrong:

1. **Attribution.** Every large shift landed at ~2.1–2.2 s, after load. Sources were
   `div.studio-aurora`, `b` (inside `immersive-fallback`) and `div.kv-contact`.
2. **Font readiness.** Recorded `document.fonts.status`, loaded families and hidden
   reveal targets: fonts loaded, zero `[data-reveal]` targets still hidden. That
   removed the reveal animation as a candidate but still pointed at fonts.
3. **Metric-matched fallbacks (first attempt).** Added `@font-face` rules computed
   from real font tables. **CLS did not move.** The rules used `local('Arial')` and
   `local('Georgia')`; the Linux runner has neither, and a `@font-face` with no
   resolvable source is skipped silently. The fix looked correct and did nothing.
4. **Geometry diff.** Snapshotting every element's rect before and after settling
   showed the _document grows_ by 114–387 px and everything below moves down. The
   aurora/beam layers never moved; they were listed as shift sources because they
   sit in the affected region.
5. **Height trace.** Sampling every 250 ms showed the grids flat, then one jump
   between 2089 ms and 2339 ms (`ol.kv-grid` +115 px, `div.kv-grid` +122 px), then
   flat again. One reflow event, at the moment of the font swap.
6. **Fallback sources corrected.** Liberation Sans / Liberation Serif / Tinos
   instead of Arial / Georgia, with the Playfair metrics recomputed against Tinos.
   Result: the jump disappeared, and CLS fell from 0.149 to 0.005 on `/contact`,
   0.171 to 0.028 on `/`, 0.018 to 0.000 on `/services/design`.

The `fonts loaded [Playfair Display Fallback/Poppins Fallback/Playfair Display/
Poppins]` line in the final run is the direct evidence the fallback faces are now
actually in use.

## What was assumed wrong, and corrected

- The sandbox's "CLS 0" was not evidence. It came from an environment without a
  browser and has been replaced by CI measurements.
- The first hypothesis (deferred webfonts reflowing text) was right; the first fix
  (fallback faces) was wrong, because its font sources did not exist on the target
  machine. Both facts are recorded here rather than only the one that worked.
- Premium visuals were not modified. No colour, gradient, blur or animation was
  changed in any of these commits — the fix is `@font-face` metric overrides and
  font-stack ordering.

## Layout-shift risk, verified independently

- No placeholder artwork: images that failed to load would have been another source
  of shift, and none were added.
- `fill` images (29 usages) sit inside aspect-ratio containers (`.kv-project-image`
  is `aspect-ratio: 2/1`), so image arrival cannot grow them.
- `.kv-grid` is 3 columns above 760 px, 2 columns to 480 px, 1 column below — checked
  because a 3-column grid at 390 px would have been a defect in its own right.

## Residual, honest

- Mobile `/` still shifts 0.028: `figure.studio-image-frame` grows 28 px as the
  hero figure settles. It is an order of magnitude under the "good" threshold and
  comes from the hero's staged layout, so it is left alone rather than re-laid-out on
  a 28 px measurement.
- The hero's cost in the sandbox (`~3.5 s LCP` in earlier software-rasterised runs)
  was environmental. On CI, with a real GPU-less but hardware-path Chromium, hero
  LCP is 365–567 ms and the hero is not the slowest page.
- `/contact` has no measurable INP because it has no in-viewport interactive element
  at load. Adding one to satisfy a metric would be the wrong fix.
