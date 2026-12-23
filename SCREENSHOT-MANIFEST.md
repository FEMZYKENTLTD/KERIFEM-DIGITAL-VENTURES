# Project Screenshot Manifest — current portfolio

**Snapshot:** 2026-12-06
**Project registry:** `lib/corporate.ts` and `lib/screenshots.ts`
**Current portfolio:** 13 projects · 31 genuine project captures referenced · 0 placeholder images
**Image directory:** `public/projects/`
**Provenance:** `public/projects/README.txt`

This manifest replaces the earlier placeholder-era inventory. Historical reports
remain useful for context, but this file and the current registries describe the
assets in use now.

## Current project imagery

| Project                             | Screenshots in use                                                                          | Count | Verification / notes                                                                                                                                        |
| ----------------------------------- | ------------------------------------------------------------------------------------------- | ----: | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Knowledge Land CBT Suite            | `klc-splash.png`, `klc-1.webp`–`klc-5.webp`                                                 |     6 | Application captures; original repository paths are documented in `public/projects/README.txt`.                                                             |
| FEMZYK Fleet & Transport Management | `fleet-1.webp`, `fleet-2.webp`                                                              |     2 | Genuine dashboard and reporting captures of the desktop edition. The web edition is linked from its case study; no web screenshot is claimed.               |
| ResumeRank                          | `resumerank.webp`                                                                           |     1 | Cropped dashboard capture from the public source repository; see provenance note.                                                                           |
| Contact Book Pro                    | `contacts-1.webp`, `contacts-2.webp`                                                        |     2 | Contact-entry and recycle-bin captures from the public source repository.                                                                                   |
| Stock Analysis JavaFX App           | `stock-1.webp`–`stock-5.webp`                                                               |     5 | Five source-repository UI captures.                                                                                                                         |
| FEMZYK E-Commerce System            | `femzyk-ecommerce-gui.png`, `femzyk-ecommerce-validation.png`                               |     2 | Exact binary matches for the current source repository's `screenshot-gui.png` and `screenshot-gui-validation.png`.                                          |
| Airline & WhatsApp AI Bot           | **No image**                                                                                |     0 | The repository has no genuine screenshot. Do not substitute the portfolio case-page capture or generated artwork.                                           |
| FEMZYK Chat Application             | `femzyk-chat-multiclient.png`, `femzyk-chat-client.png`                                     |     2 | Exact binary matches for the current source repository's multi-client and client screenshots.                                                               |
| FEMZYK MARKET                       | `femzyk-market-storefront.webp`, `femzyk-market-catalog.webp`, `femzyk-market-product.webp` |     3 | Local application captures using sample data. The new catalog view is sourced from `docs/qa-2026-12-06/market-listing.png`; it is not a production capture. |
| Civic Relay                         | `civic-relay-observatory.webp`                                                              |     1 | Source-repository UI capture of a synthetic morning-surge scenario; no live traffic is shown.                                                               |
| Northline Contact Kit               | `northline-contact-desk.webp`, `northline-embed-studio.webp`                                |     2 | Source-repository captures of a fictional contact desk and embed configurator; no real contact data or message delivery.                                    |
| Reflow Lab                          | `reflow-lab-cover.webp`, `reflow-lab-wide.webp`, `reflow-lab-narrow.webp`                   |     3 | Source-repository captures of an original responsive lesson prototype, including wide and narrow layouts.                                                   |
| FEMZYK Weather                      | `femzyk-weather-newyork-day.webp`, `femzyk-weather-tokyo-night.webp`                        |     2 | Source-repository captures from an educational JavaFX project; the displayed weather values are dated UI captures, not current conditions.                  |

All referenced paths are local, exist, and are recorded in the project registries.
The previous four project placeholder SVGs were removed on 2026-12-06.

## Latest Market catalog capture

`public/projects/femzyk-market-catalog.webp` is an optimized 1200×750 WebP of the
1440×900 local Chromium capture at `docs/qa-2026-12-06/market-listing.png`. The
source QA record identifies the disposable local clone and application commit
`2b07f4ebf87767b3c55077469a3686bac128aa12`. The screenshot displays the sample
catalog; it does **not** establish that purchasing, payments, authentication, or
admin workflows were verified. Detailed limits are recorded in
`docs/qa-2026-12-06/README.md`.

## New source-captured project imagery

The Civic Relay, Northline Contact Kit, Reflow Lab and FEMZYK Weather images were
retrieved from their public source repositories at the commits recorded in
`public/projects/README.txt`. Each was visually checked, resized without
upscaling, stripped of metadata and re-encoded as WebP. Repository file paths and
SHA-pinned provenance are recorded there. These are source-repository captures,
not claims that the referenced demos are currently live.

## Outstanding image gap

The Airline & WhatsApp AI Bot remains the only current project without an
application screenshot. Its source repository contains no screenshots, and the
.NET build could not be run in this environment because the SDK/NuGet endpoints
were unavailable. Keep the image slot empty until a genuine capture can be made;
do not generate a mock image or reuse a screenshot of the portfolio page.
