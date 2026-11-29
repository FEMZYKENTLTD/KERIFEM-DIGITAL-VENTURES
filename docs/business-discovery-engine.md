# Zero-cost-first business discovery engine — investigation

Goal: an owned, local-first system that helps the owner find candidate businesses worth
reviewing — without paid subscriptions, uncontrolled scraping, or invented "leads."
No part of this is switched on automatically.

## Principles

- Public data only, under a licence we can honour (attribution recorded).
- Missing data is unknown — never "this business has no website / is in trouble."
- Local indexing + caching; external calls are bounded, rate-limited, and logged.
- Human review and owner approval before anything is sent. Suppression always wins.
- No fabricated prospects, metrics, or outcomes — ever.

## Candidate sources (all verified or ruled out)

| Source                                                               | Cost           | Licence/terms                                       | Use                                                                                  |
| -------------------------------------------------------------------- | -------------- | --------------------------------------------------- | ------------------------------------------------------------------------------------ |
| OpenStreetMap via Overpass API                                       | Free           | ODbL + attribution                                  | Name/category/address/phone where tagged; good for hypothesis lists; patchy for SMBs |
| City of Houston Office of Business Opportunity open data             | Free           | Open Data Commons Attribution (per catalogue)       | Business registry; needs dataset-specific review + one manual verification pull      |
| Other city/county open-business registries (Lagos/Abuja, EU portals) | Free           | Varies — review per dataset                         | Nigeria-first alignment with KERIFEM's proof; reuse the same importer pattern        |
| UK Companies House API                                               | Free key       | Public data; rate-limited; no personal contact data | Entity existence/type/status in the UK; not a contact list                           |
| US state SoS registries                                              | Free (varies)  | Public record; ToS per state                        | Entity status only; contact details usually not bulk-accessible                      |
| CAC Nigeria public search                                            | Free, gated    | No official bulk API                                | Manual lookups only; no scraping automation                                          |
| Websites-of-record (Bing/Google)                                     | Free search UX | ToS prohibit scraping                               | Manual verification visits only — not automated                                      |
| LinkedIn / socials                                                   | Paid APIs      | Scraping prohibited                                 | Not indexed, not scraped                                                             |
| Google Places, Hunter, Apollo, ZoomInfo                              | Paid/allowance | Subscription                                        | Out of scope until owner explicitly approves budget                                  |

## Architecture (all buildable on the current stack)

1. **Ingest** — CSV/OSM import (implemented) or one manual open-data pull; stored raw in
   Supabase with source + licence attribution + fetch date.
2. **Normalise** — deterministic cleaning (country, address, phone, domain); shared schema
   (`growth_prospects`).
3. **Deduplicate** — offline matcher (`lib/growth/dedupe.ts`): domain/email/phone/name/location;
   blocks creation or flags it; never auto-merges.
4. **Qualify** — `lib/growth/qualify.ts` scorecard: context completeness only, with an explicit
   checklist of what to gather next.
5. **Enrich, evidence-based** — the owner records observations with source URLs
   (`growth_evidence`); no scraping, no inferred diagnoses.
6. **Match** — service catalogue match (free local mode or OpenAI behind an explicit,
   per-action owner opt-in; free-only mode is the default).
7. **Review queue** — pipeline stage changes only via owner action; suppression honoured
   everywhere; outreach is drafted (`lib/growth/proposal.ts`) but never sent automatically.
8. **Analytics** — campaign (`growth_campaigns`) ↔ enquiry UTM join for results that are
   actually measurable; no invented attribution beyond recorded UTM.

## Caching and rate limits

- Import snapshots are stored; re-import is idempotent by domain/name dedupe.
- Qualification and free analysis are pure functions — no calls to cache.
- Any future open-data pull is manual-first with a download log, not a crawler.
- No credentialed access to any service the owner has not explicitly connected.

## Compliance guardrails

- CAN-SPAM (US), GDPR (EU), NDPR (Nigeria): business contact points are not consent.
- Every outreach draft carries a review notice; opt-out honoured before send.
- Deletion path exists (`growth_delete_prospect`); retention reviewed quarterly.
- Personnel data is never mined; decision-makers are approached via public business channels.

## Recommendation

Proceed Nigeria-Lagos first with the existing importer + qualification stack; treat Houston as a
parked hypothesis pending the one verification pull. Do not purchase data or enable paid
providers without the owner's explicit approval.
