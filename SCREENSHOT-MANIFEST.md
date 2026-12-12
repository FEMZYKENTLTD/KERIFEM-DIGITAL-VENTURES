# Project Screenshot Manifest

**Source of truth:** `lib/corporate.ts` — `work` array (10 projects total, 4 newly added)
**Target directory:** `public/projects/` (exists, contains real screenshots for 6 existing projects)
**Placeholder SVGs:** 4 files for newly added projects (clearly marked as pending replacement)

---

## Existing Projects — Real Screenshots (from `public/projects/`)

| Project                  | Screenshot Files                 | Source Repository                                       | Caption                                                                                          |
| ------------------------ | -------------------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Knowledge Land CBT Suite | klc-splash.png, klc-1..5.webp    | klc-exam-portal                                         | Startup screen, question importer, exam manager, grading scale, practice exam, student interface |
| FEMZYK Fleet & Transport | fleet-1.webp, fleet-2.webp       | FEMZYK-Enterprise-Fleet-and-Transport-Management-System | Dashboard, reporting workspace                                                                   |
| Contact Book Pro         | contacts-1.webp, contacts-2.webp | Contact_Book_Pro                                        | New contact form, recycle bin                                                                    |
| Stock Analysis JavaFX    | stock-1..5.webp                  | stock-analysis-javafx                                   | Workspace, average, maximum, occurrence, cumulative sum                                          |
| ResumeRank               | resumerank.webp                  | Resume-Screening-Classifier                             | Document screening dashboard                                                                     |

**Evidence:** `public/projects/README.txt` documents each screenshot's source repository and original file path.

---

## Newly Added Projects — Capture Status

| Project                   | Placeholder File                       | Real Screenshot Needed?                        | Repository                                                    |
| ------------------------- | -------------------------------------- | ---------------------------------------------- | ------------------------------------------------------------- |
| FEMZYK E-Commerce System  | `femzyk-ecommerce-placeholder.svg`     | ✅ Yes                                         | https://github.com/FEMZYKENTLTD/FEMZYK-ECommerceSystem        |
| Airline & WhatsApp AI Bot | `airline-whatsapp-bot-placeholder.svg` | ✅ Yes                                         | https://github.com/FEMZYKENTLTD/AIRLINE-SCRAPING-WHATSAPP-BOT |
| FEMZYK Chat Application   | `femzyk-chat-placeholder.svg`          | ✅ Yes                                         | https://github.com/FEMZYKENTLTD/FEMZYK-ChatApplication        |
| FEMZYK MARKET             | `femzyk-market-storefront.webp`        | Homepage captured locally; other views pending | https://github.com/FEMZYKENTLTD/FeMzYK-MARKET                 |

---

## Screenshot Recommendations for New Projects

### 1. FEMZYK E-Commerce System (Java/JavaFX)

**Suggested captures:**

- Main product catalog window
- Shopping cart view
- Order placement dialog
- Input validation error state

**Where to find:** Check `FEMZYK-ECommerceSystem` repo for `docs/screenshots/` or `assets/` directories. If none exist, capture from a local build.

### 2. Airline & WhatsApp AI Bot (.NET 8)

**Suggested captures:**

- WhatsApp/Telegram chat interface
- Flight search results
- Admin API dashboard
- Azure OpenAI conversation

**Where to find:** Check `AIRLINE-SCRAPING-WHATSAPP-BOT` repo for `docs/screenshots/` or `assets/` directories. If none exist, capture from a local build or deployment.

### 3. FEMZYK Chat Application (Java Sockets)

**Suggested captures:**

- Chat server console
- Client chat window
- Multiple concurrent clients
- User ID assignment

**Where to find:** Check `FEMZYK-ChatApplication` repo for `docs/screenshots/` or `assets/` directories.

### 4. FEMZYK MARKET (Next.js 15)

**Suggested captures:**

- Storefront homepage
- Customer account page
- Admin console
- Support ticket interface

**Where to find:** Check `FeMzYK-MARKET` repo for `docs/screenshots/` or `public/` screenshots. May also have a live demo at the Vercel URL if deployed.

---

## How to Integrate Screenshots

1. **Capture** screenshots from the actual running application or repository docs
2. **Optimize** (WebP recommended, max width 1200px)
3. **Place** in `public/projects/` with descriptive filename (e.g., `femzyk-ecommerce-catalog.webp`)
4. **Update** `lib/corporate.ts` — replace the placeholder SVG path with the real screenshot path and update the caption
5. **Update** `lib/cases.ts` — optionally add a `live` or `screenshot` field if needed

### Local Market storefront capture (2026-12-06)

`public/projects/femzyk-market-storefront.webp` is a Chromium capture of the actual local storefront at repository commit `2b07f4ebf87767b3c55077469a3686bac128aa12`. It was re-encoded as WebP, without metadata. The app used an isolated local SQLite database; no live payments or customer records were used. This image shows only the homepage, not evidence of checkout or admin functionality. The original placeholder remains in the repository.

`public/projects/femzyk-market-product.webp` shows a real local product detail view using the Market application's sample data, not a real purchase or verification of cart/checkout. Captured at repository commit `2b07f4ebf87767b3c55077469a3686bac128aa12`, then resized to 1200px and re-encoded as WebP.
