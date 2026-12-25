# Project Screenshot Manifest — current portfolio

**Snapshot:** 2026-12-06
**Project registry:** `lib/corporate.ts` and `lib/screenshots.ts`
**Current portfolio:** 13 projects · 32 genuine project captures referenced · 0 placeholder images
**Image directory:** `public/projects/`
**Provenance:** `public/projects/README.txt`

This manifest replaces the earlier placeholder-era inventory. Historical reports
remain useful for context, but this file and the current registries describe the
assets in use now.

## Current project imagery

| Project                             | Screenshots in use                                                                          | Count | Verification / notes                                                                                                                                                                                        |
| ----------------------------------- | ------------------------------------------------------------------------------------------- | ----: | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Knowledge Land CBT Suite            | `klc-splash.png`, `klc-1.webp`–`klc-5.webp`                                                 |     6 | Application captures; original repository paths are documented in `public/projects/README.txt`.                                                                                                             |
| FEMZYK Fleet & Transport Management | `fleet-1.webp`, `fleet-2.webp`, `fleet-web-dashboard.webp`                                  |     3 | Separate Java Desktop Edition and Web Edition galleries; two desktop captures and one browser dashboard capture. The reports screenshot was excluded because it displays unverified driver/licence details. |
| ResumeRank                          | `resumerank.webp`                                                                           |     1 | Cropped dashboard capture from the public source repository; see provenance note.                                                                                                                           |
| Contact Book Pro                    | `contacts-1.webp`, `contacts-2.webp`                                                        |     2 | Contact-entry and recycle-bin captures from the public source repository.                                                                                                                                   |
| Stock Analysis JavaFX App           | `stock-1.webp`–`stock-5.webp`                                                               |     5 | Five source-repository UI captures.                                                                                                                                                                         |
| FEMZYK E-Commerce System            | `femzyk-ecommerce-gui.png`, `femzyk-ecommerce-validation.png`                               |     2 | Exact binary matches for the current source repository's `screenshot-gui.png` and `screenshot-gui-validation.png`.                                                                                          |
| Airline & WhatsApp AI Bot           | **No image**                                                                                |     0 | The repository has no genuine screenshot. Do not substitute the portfolio case-page capture or generated artwork.                                                                                           |
| FEMZYK Chat Application             | `femzyk-chat-multiclient.png`, `femzyk-chat-client.png`                                     |     2 | Exact binary matches for the current source repository's multi-client and client screenshots.                                                                                                               |
| FEMZYK MARKET                       | `femzyk-market-storefront.webp`, `femzyk-market-catalog.webp`, `femzyk-market-product.webp` |     3 | Local application captures using sample data. The new catalog view is sourced from `docs/qa-2026-12-06/market-listing.png`; it is not a production capture.                                                 |
| Civic Relay                         | `civic-relay-observatory.webp`                                                              |     1 | Source-repository UI capture of a synthetic morning-surge scenario; no live traffic is shown.                                                                                                               |
| Northline Contact Kit               | `northline-contact-desk.webp`, `northline-embed-studio.webp`                                |     2 | Source-repository captures of a fictional contact desk and embed configurator; no real contact data or message delivery.                                                                                    |
| Reflow Lab                          | `reflow-lab-cover.webp`, `reflow-lab-wide.webp`, `reflow-lab-narrow.webp`                   |     3 | Source-repository captures of an original responsive lesson prototype, including wide and narrow layouts.                                                                                                   |
| FEMZYK Weather                      | `femzyk-weather-newyork-day.webp`, `femzyk-weather-tokyo-night.webp`                        |     2 | Source-repository captures from an educational JavaFX project; the displayed weather values are dated UI captures, not current conditions.                                                                  |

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

## Source freshness audit

The accessible source repositories were checked at the immutable revisions below, including their screenshot-file histories and applicable release assets. Eligibility is edition- and screen-specific: a newer image for a separately linked application is not a replacement for the desktop UI shown by a case study. This audit checks repository artifacts, not whether any deployment is live.

| Project                             | Checked repository revision                                                                                      | Audit result                                                                                                                                                                                                                   |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Knowledge Land CBT Suite            | `klc-exam-portal`: unavailable (GitHub API and Git returned 403)                                                 | Existing six captures retained; freshness could not be rechecked.                                                                                                                                                              |
| FEMZYK Fleet & Transport Management | `FEMZYK-Enterprise-Fleet-and-Transport-Management-System` (publicly readable; see pinned source revisions below) | Java desktop release captures remain the latest matching desktop UI; separate browser captures from `screenshots/v2/` now appear in their own Web Edition gallery. Full source paths, revisions and descriptions follow below. |
| ResumeRank                          | `Resume-Screening-Classifier` `d467b864b7e96538e144321fc8a69964d30758be`                                         | `resumerank.webp` remains a crop of the source `docs/images/DASHBOARD.png`; no later dashboard image was present at the checked revision.                                                                                      |
| Contact Book Pro                    | `Contact_Book_Pro` `a75e2983c6c3617dd50d1b2e892719578fcf4fde`                                                    | Current Add Contact and recycle-bin captures match source files present at this revision; all source screenshots were added in the same screenshot commit, with no newer versions.                                             |
| Stock Analysis JavaFX App           | `stock-analysis-javafx` `58c69cf548a8cd60ba43f4a41d1fd8908c222ac5`                                               | All five source `assets/asset1.png`–`asset5.png` captures remain current; no later screenshot revisions were present.                                                                                                          |
| FEMZYK E-Commerce System            | `FEMZYK-ECommerceSystem` `32db2091a3a49e07176ef1b0aca8a02b3a7681b1`                                              | Both current PNGs are exact source-file matches; the two other source captures are from the same screenshot commit, not newer replacements.                                                                                    |
| Airline & WhatsApp AI Bot           | `AIRLINE-SCRAPING-WHATSAPP-BOT` `778d32c6a3c796bcb6aeeb5bd7b40cc2d788b52b`                                       | No image files in the checked source tree; the portfolio remains unpictured.                                                                                                                                                   |
| FEMZYK Chat Application             | `FEMZYK-ChatApplication` `853a9be94a68e636f17466734c5d5b3808041e24`                                              | Both current PNGs are exact source-file matches; no later screenshot revisions were present.                                                                                                                                   |
| FEMZYK MARKET                       | `FeMzYK-MARKET` `2b07f4ebf87767b3c55077469a3686bac128aa12`                                                       | Source contains product photography, not application screenshots; the local sample-data captures remain, with their existing limitations.                                                                                      |
| Civic Relay                         | `Civic-Relay` `86bbe67c84d1050bb2f3fdeb64cc21f125d87e72`                                                         | The current observatory capture is the only source screenshot at the checked revision.                                                                                                                                         |
| Northline Contact Kit               | `Northline-Contact-Kit` `535aab61de1c41933a065bd0b8d207055a57bbc8`                                               | Both current documentation screenshots remain the latest source captures.                                                                                                                                                      |
| Reflow Lab                          | `Reflow-Lab` `e73904b25ddedeb7438d99981ca213ddd9a0047f`                                                          | Current cover and wide/narrow lesson captures are the latest documentation screenshots; other image files are lesson content assets.                                                                                           |
| FEMZYK Weather                      | `FEMZYK-WeatherApp` `8316eac52362d97b8e24ee80e5ebc041988b4c27`                                                   | Current New York day and Tokyo night captures remain current; the other same-commit images show different weather/error states, not newer versions.                                                                            |

### Fleet source follow-up

- Inspected source `main` at `bdc4c2ed4570f4de2d54e51d767f3e0e523b569c` and Arena branch `arena/d6dc5785-femzyk-enterprise-fleet-and-tr` at `266f3dd8ecd041dfad56541e078eea04bde374d3`.
- The latest matching Java desktop captures are `release/screenshots/dashboard.png` (dashboard) and `release/screenshots/reports.png` (reporting workspace), both last changed at `459a022f140ee16b150ebd4296bdb593bf837669`. Each is byte-for-byte identical to the corresponding PNG in `downloads/femzyk-fleet-desktop-2.0.0.zip`; the portfolio WebPs are faithful re-encodes of these 1140×760 captures.
- The default-branch browser captures are now added as separate Web Edition assets; they do not replace the Java Desktop Edition images. The source Arena branch still has the desktop captures at the `screenshots/v2/` paths, so the path alone is not sufficient to identify an edition.

| Web Edition asset          | Exact source path and image commit                                           | Description                                                                                                           |
| -------------------------- | ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `fleet-web-dashboard.webp` | `screenshots/v2/dashboard.png` at `7e7c2fb297abfd5584c5911c389edc0225e41d61` | Browser dashboard with fleet navigation, executive overview, fleet readiness/utilization and operating-spend summary. |

The dashboard source path was checked in `main` at `bdc4c2ed4570f4de2d54e51d767f3e0e523b569c`. This genuine browser capture was visually inspected and re-encoded as a 1200px-wide WebP without replacing the Java desktop assets. It contains browser chrome and a Vercel address; it is a static repository capture and does not verify a current public deployment.

The separate source `screenshots/v2/reports.png` at `73af2b2126f20f9951f6b8b1d5d7b57f70767261` was also visually inspected. Its Drivers & licences table shows names and licence numbers whose synthetic status could not be confirmed. The public derivative `fleet-web-reports.webp` was removed from the portfolio and service site; no version of that table is exposed.

- The v3.0.0 tag has no associated GitHub Release; the checked web ZIP has no dashboard/report screenshot files. Neither repository screenshots nor release assets establish that a web deployment is live.

The Web Edition remains in its own gallery with the dashboard capture; the Java Desktop Edition retains its two separate screenshots. The KLC source repository remains inaccessible (403), so its freshness is still unverified.

## Outstanding image gap

The Airline & WhatsApp AI Bot remains the only current project without an
application screenshot. Its source repository contains no screenshots, and the
.NET build could not be run in this environment because the SDK/NuGet endpoints
were unavailable. Keep the image slot empty until a genuine capture can be made;
do not generate a mock image or reuse a screenshot of the portfolio page.
