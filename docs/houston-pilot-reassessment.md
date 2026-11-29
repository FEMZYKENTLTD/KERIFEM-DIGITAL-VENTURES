# Houston pilot reassessment — 2026-11-28

Written after PR #32 (site redesign etc.) merged and before any Houston outreach is attempted.
Related: `docs/growthos-free-automation-roadmap.md`, PR #31 (merged 2026-11-28T19:07Z, a707f8f).

## What the Houston pilot actually is today

A bounded discovery experiment inside GrowthOS: OpenStreetMap extract import + deterministic
local review (`lib/growth/free-analysis.ts`) + evidence-based research workspace + qualification
scorecard. **It has never been run on a real Houston record.** No dataset has been downloaded,
imported, verified, or contacted. Every control that could incur cost (Hunter lookups, OpenAI
matching) is disabled by default and requires explicit owner opt-in per action.

## Commercial appropriateness — honest assessment

- Houston is the 4th-largest US city with large real-estate, construction, legal and medical
  verticals — plausible targets for web-presence work. **But** KERIFEM DIGITAL VENTURES has no
  US footprint, no US references, no US billing/tax presence, and portfolio proof is Nigerian
  education/fleet software. Cold outbound from a remote studio about website redesigns starts
  from a trust deficit.
- A more provable near-term market is Lagos/Nigeria (existing CAC/SMEDAN identities, local
  network, Knowledge Land CBT as an in-country education case) combined with remote-friendly
  inbound international demand for software/AI/automation work.
- Houston is not ruled out — it is unproven. It should earn its place through a verified data
  source and a measured response rate, not by default.

## Data-source reliability — findings

| Source                                                   | Status                                                                                         | Verdict                                                                                                              |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| City of Houston Office of Business Opportunity open data | Catalogue exists; dataset endpoint, fields, update frequency, terms NOT independently verified | Do not integrate until one manual pull is reviewed and the dataset-specific licence + attribution is recorded        |
| Texas Real Estate Commission public files                | TREC states phone/email/address withheld; includes inactive/expired licences                   | Not a usable lead list or contact source                                                                             |
| OpenStreetMap (Overpass)                                 | Usable and tested by unit mocks; ODbL + attribution required; missing-website ≠ no-website     | Usable for hypothesis generation only; expect patchy SMB coverage; treat all records as candidates to verify by hand |
| Google Places / Apollo / Hunter Discover                 | Paid or allowance-limited                                                                      | Excluded under the zero-budget rule; owner approval required before any enablement                                   |

## Workflow reality check

- The pipeline is built and unit-tested (import, free analysis, evidence, qualification) but has
  processed **zero** real records end-to-end.
- No prospect has been qualified, scored, or contacted from this pilot.
- Claiming Houston momentum would be fabrication; none exists.

## Verdict

**Houston remains an unvalidated hypothesis, not a campaign.** No outreach should reference it
as "we're already working with Houston businesses."

## What would make it valid (in order)

1. Owner approves one verification pull of the City of Houston dataset (manual, ≤ 100 records),
   checks fields, licence attribution, and update frequency.
2. Import ≤ 25 records into GrowthOS via the OSM/CSV path; every record gets the qualification
   scorecard + manual review.
3. Only records passing owner review may be contacted, one at a time, with opt-out handling
   (CAN-SPAM/Texas) and full logging.
4. Measure: responses received vs attempts, honestly reported. If < 1-2% genuine engagement,
   stop and reassess instead of buying "better" data.
5. In parallel, run the same experiment in Lagos where KERIFEM has real proof; compare response
   rates before committing to any geography.
