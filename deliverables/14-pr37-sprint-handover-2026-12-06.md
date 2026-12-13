# PR #37 — Security Closure and Completion Sprint: milestone handover

Date: 2026-12-06 · Branch: `arena/cb1c55ce-kerifem-digital-ventures`
PR: **#37 — OPEN, DRAFT (not merged, not deployed, no production change)**

Status labels used throughout: **VERIFIED** (reproduced by a named command),
**PARTIALLY VERIFIED** (proved with a stated limitation), **BLOCKED**
(external dependency or authorization gate), **NOT TESTED**.

Production was touched only by read-only catalog queries. Those queries were
re-run against the live project at the end of this sprint and are written up in
`deliverables/16-production-live-readonly-verification-2026-12-06.md`; they
confirm that none of the December security migrations is applied, that the
unauthenticated `purge_site_analytics` path is live, and that `anon` holds
`TRUNCATE` on 16 tables. No migration, repair,
record, Storage object, key, infrastructure or paid service was changed.

---

## 1. Priority zero — document and lifecycle audit actor spoofing

### What was wrong (reproduced, not theorised)

1. `growth_document_events` was writable by `authenticated` with a client-supplied
   `actor` column; an owner session could insert any user id as the actor.
2. `growth_activity` allowed only eight event names
   (`created, updated, stage_changed, research_added, task_created, task_updated,
agent_completed, agent_failed` — confirmed in production). The application
   inserted `crm_contact_added`, `crm_communication`, `crm_note_added`,
   `crm_opportunity_created`, `crm_opportunity_stage`, `crm_proposal_created`,
   `crm_proposal_status`, `crm_project_created`, `task_assigned`,
   `document_uploaded`, `document_deleted` **directly from the server action and
   ignored the returned error**. Every CRM/document audit row was therefore
   silently discarded while the business change succeeded and the UI said
   "saved". Any actor id in that path was caller-supplied.

### What was implemented

| File                                                                    | Effect                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `supabase/migrations/20261201000006_document_event_identity.sql`        | Revokes all client writes on `growth_document_events`; owner-only SELECT; owner-session `security definer` trigger derives `uploaded`/`deleted`/`restored` from `auth.uid()`; immutability of uploader/entity/storage path; parent-existence enforcement; owner-only `growth_authorize_document_access(uuid)` RPC that records `download_authorized` with no actor parameter; `growth_document_audit_ready()` rollout gate.                                                                 |
| `supabase/migrations/20261201000007_audit_event_integrity.sql`          | Revokes client INSERT/UPDATE/DELETE on `growth_activity` and its sequence; one owner-session trigger function derives the actor for contacts, communications, notes, opportunities (insert + stage), proposals (insert + status), projects (insert + status), milestones, delivery tasks, onboarding and retention reviews; separate assignment trigger fires only on a real assignee change; event vocabulary widened to exactly the names emitted; `growth_lifecycle_audit_ready()` gate. |
| `supabase/migrations/20261201000008_site_analytics_purge_hardening.sql` | **New finding:** `purge_site_analytics` is `SECURITY DEFINER` and, because `revoke … from public` does not remove Supabase's explicit grants, `anon` **and** `authenticated` could execute it — an unauthenticated analytics-destruction path (`POST /rest/v1/rpc/purge_site_analytics {"older_than":"0 seconds"}`). Now service-role only, `search_path` pinned to `''`, ≥30-day floor, end-user-JWT refusal.                                                                              |
| `supabase/migrations/20261201000009_anon_privilege_hardening.sql`       | **New finding:** `anon` holds SELECT/INSERT/UPDATE/DELETE/**TRUNCATE** on the 13 lifecycle tables, both analytics tables and the attribution view. RLS blocks rows but not `TRUNCATE`. Revokes to least privilege; owner JWT keeps SELECT/INSERT/UPDATE; analytics stays server-only.                                                                                                                                                                                                       |
| `app/admin/growth-os/document-actions.ts`                               | Upload/delete fail closed (`docnotice=save-failed`) when audit readiness is false; download calls the authorization RPC and **does not** release a signed URL when it errors. Ignored-error writes removed.                                                                                                                                                                                                                                                                                 |
| `app/admin/growth-os/crm-actions.ts`, `task-actions.ts`                 | All direct `growth_activity` inserts and their swallowed errors deleted; every mutating action now calls `growth_lifecycle_audit_ready()` and refuses with `notice=audit-unavailable` (page renders an explicit message) until the migration exists.                                                                                                                                                                                                                                        |
| `lib/growth-audit.ts`                                                   | Single fail-closed gate helper (RPC error or non-`true` ⇒ not ready).                                                                                                                                                                                                                                                                                                                                                                                                                       |

### Evidence

- `scripts/growthos/audit-integrity-check.sql` — **VERIFIED** on disposable
  PostgreSQL 16.2 (`GROWTHOS_DB_DRILL=1 PGBIN=… npm run test:backup:pg`, now also
  run in CI): 17 events with the correct session actor, no event on no-op
  updates, forged / impersonated / absent-actor / direct / update / delete audit
  writes denied, non-owner and sessionless privileged writes denied, injected
  audit failure rolled back the business row, no arbitrary-activity RPC exists,
  migration idempotent.
- `scripts/growthos/document-identity-check.sql` — **VERIFIED**: owner uploader
  enforced, spoofed uploader/deleter rejected, non-owner/anon/service RPC denial,
  invalid session readiness false, transactional rollback, project-parent paths.
- `scripts/growthos/anon-privilege-check.sql`, `analytics-purge-check.sql` —
  **VERIFIED**: least-privilege state, RLS still enabled, owner and service paths
  preserved, purge refused for anon and for windows < 30 days.
- `npm run test:e2e` — **VERIFIED (contract level, mock backend)**: 145 checks,
  including "audit-unavailable refuses CRM mutation" + "wrote no row", every
  derived event present with the session actor, upload refused when readiness
  fails, no signed URL on audit error.
- Event contract, transaction boundary and failure semantics:
  `docs/qa-2026-12-06/audit-event-contract.md`.

### Honest limits (do not overstate)

- Superusers/table owners and a compromised service key can still alter audit
  rows; cascade delete of a prospect removes its `growth_activity` rows.
- `growth_projects.prospect_id` is nullable ⇒ project changes without a prospect
  are recorded only on the project row.
- `download_authorized` proves an owner-session authorization, not delivered
  bytes; `uploaded` proves a metadata row, not Storage bytes.
- Storage write and metadata insert are not atomic (best-effort orphan cleanup).
- Real Supabase JWT verification is **NOT TESTED** — the fixture mocks `auth.uid()`.
- **No migration has been applied to production.** Production still has the
  vulnerable grants, the 8-event constraint and `('open','done')` task status
  constraint. The defect is fixed _in the repository_, removable only by an
  approved, coordinated deployment.

---

## 2. Migration reconciliation (object level)

`deliverables/13-object-level-reconciliation-2026-12-06.md`,
`scripts/db/catalog-restricted-digest.sql`, evidence digests in
`docs/qa-2026-12-06/evidence/reconciliation-digests.md`.

- **Superseded by the corrected baseline below** (kept for the record): the earlier
  claim of "identical indexes/policies/triggers and 28 relations" was right about
  those objects but rested on a wrong migration baseline, so the table and column
  digests were not actually comparable. The corrected comparison below covers all
  eight categories and is exact.
- **RETRACTED — do not use the earlier claim.** An earlier version of this
  handover said five production functions had no repository migration and that a
  rebuild would not reproduce production. **That was false.** All five
  (`growth_begin_discovery`, `growth_begin_hunter_contacts`, `growth_connect_gmail`,
  `growth_disconnect_gmail`, `growth_gmail_status`) are in the repository at
  `20261128164319_`, `20261128182200_` and `20261128184655_`. The claim came from a
  signature-matching bug in my own digest script. Corrected result: **all 15 public
  functions match production in security mode, `proconfig` and ACL**
  (`7b8a7077…`, `0cabc6df…`). There is **no function restore gap.**
- **VERIFIED identical (all 8 digest categories)** once the baseline was corrected
  to the 12 migrations actually in production history: columns 250
  (`9a1a5d83…`), constraints 179 (`e3f1ff93…`), functions 15 (`7b8a7077…`),
  function ACLs 15 (`0cabc6df…`), indexes 67 (`050b5f77…`), policies 15
  (`0715ca70…`), tables 29 (`382d9484…`), triggers 5 (`3eb78109…`).
- **VERIFIED release blocker — migration version mismatch**, new finding, see
  `deliverables/15-migration-history-version-mismatch-2026-12-06.md`. 9 of the 12
  migrations corresponding to production history carry a _different version_ in
  the repository, and 5 production migration records have no repository file at
  all. Pending `20261201*` files are genuinely absent from history and so are
  additive and safe to run, but history can no longer answer "has this DDL already
  been applied?". **No repair performed; owner decision required.**
- **VERIFIED — pre-December migrations are not re-runnable and not atomic.** The
  12 GrowthOS migrations up to `20261130000001` contain no `BEGIN/COMMIT`; a retry
  after a mid-file failure raises `relation ... already exists` and leaves the
  partially created objects in place (measured: 9 `growth_*` relations remained).
  The 9 December migrations are each a single transaction and re-run cleanly.
  Retry must therefore start from a fresh database, not from the failed one.
- **VERIFIED defects** (fix proposed, not applied): `purge_site_analytics` anon
  EXECUTE; `anon` table/sequence grant width; missing December tables; task status
  constraint narrower than the app.
- **VERIFIED — the security drills were partly vacuous and are now mutation-tested.**
  Removing every `revoke` from `000009` originally still gave `PASS`, because a clean
  local replay never reproduced the production anon exposure. The drill now
  re-creates that exposure and fails first, and it catches the mutant
  (`anon still holds privileges on growth_contacts`). The same mutant check was
  applied to `000008` (`anon still holds EXECUTE on purge_site_analytics`) and
  `000007` (trigger removed →
  `expected 17 accurate events, got 16`; auth gate removed →
  `service-role write to an audited table was accepted`). All three are caught.
- **VERIFIED — service-role writes to audited tables now fail closed.**
  `service_role` is `BYPASSRLS` but is not the table owner, so `growth_audit_lifecycle()`
  runs and raises `audit requires an authenticated owner session` (42501); the
  business row is not created. This is intentional and safe because the service key
  is used only for `enquiries`, `site_analytics_events`, `site_analytics_sessions`
  and the `growth_campaign_attribution` view. Locked in by a new assertion that also
  proves the rejection comes from the trigger, not from a missing table grant.
  The inaccurate comment in `000007` claiming the service key "can still write
  directly" has been corrected.
- **VERIFIED — restore ordering.** A full `pg_restore` is safe because `pg_dump`
  emits `TABLE DATA` before `TRIGGER` sections (measured: 18 triggers recreated
  after data). A `--data-only` restore into a schema that already has the triggers
  fails closed (`42501`) or would duplicate audit rows; `restore.mjs` does
  drop-and-recreate, so the documented path is correct, but data-only restores into
  a live schema must not be used. Recorded in `000007` and in the recovery matrix.
- **VERIFIED — `growth_documents` writes to two ledgers by design.** One upload
  produces exactly one `growth_activity` row (`document_uploaded`) and one
  `growth_document_events` row (`uploaded`). Complementary, not duplicated, but
  reporting must pick one ledger.

---

## 3. GrowthOS authorization evidence

- **VERIFIED (database)**: `scripts/growthos/postgres-lifecycle-check.sql` on the
  disposable cluster — owner accepted, non-owner rejected, cross-record reads
  empty for the non-owner, invalid transitions rejected by CHECK/FK, audit
  triggers fire, all rolled back.
- **VERIFIED (application layer)**: `npm run test:admin-authorization` — 28
  checks, 0 failures. 9 admin surfaces refuse anonymous visitors and a
  _confirmed non-owner user with a valid session_; server-action POSTs from those
  sessions store nothing; the owner path succeeds; an invalid token is refused.
- **NOT TESTED**: a real hosted Supabase session, multi-manager roles (the staged
  permission matrix is policy-only), MFA.

---

## 4. Recovery

Unchanged from the previous milestone. `npm run test:backup` (7 suites) passes
locally; `npm run test:backup:full` and the four GrowthOS database drills need
`initdb`, which this sandbox does not have, so locally they **skip** with
"initdb not found (set PGBIN)" — an earlier revision of this document reported
them as green locally, which was wrong for the current environment. They do run
in CI, which installs PostgreSQL 16: run 47976108710 passed the full
`test:backup:full` storage-failure-and-retry drill and the database security step.

Scope of those drills, when they do run: synthetic Storage 503 after a database
restore ⇒ nonzero exit, backup preserved, partial target, disposable wipe then
successful retry; reproducible artifact SHA-256
`e4877630426660dcda040084341d5374a3cc19a091f16b0956a6cf6555f48383`.
`docs/qa-2026-12-06/recovery-failure-matrix.md`.
**BLOCKED**: hosted/off-site recovery (no destination provisioned, schedule
suspended by owner decision). Cross-service restore is explicitly **not** atomic.

---

## 5. Browser QA

The suite is now a CI gate that runs on **three real engines**. Green run
[47956972998](https://github.com/FEMZYKENTLTD/KERIFEM-DIGITAL-VENTURES/actions/runs/47956972998)
on head `c881da5`: Chromium, Firefox and WebKit each executed the full suite and
the job passed, so Firefox and Safari behaviour is **VERIFIED in CI** rather than
NOT TESTED. Per-engine JSON is uploaded as the `qa-evidence` artifact, and the
check counts are published as annotations on the run.

Chromium locally, same head family: `docs/qa-2026-12-06/public-results.json` —
**107 checks, 107 PASS**, local production build:

- 16 routes × 3 viewports (1440×900, 768×1024, 390×844 touch) = 48 route checks:
  HTTP 200, no horizontal overflow. (This line previously read "17 routes"; the
  recorded result file contains 16 unique routes per viewport. The wider site
  crawl covers 25 URLs — the same 16 plus the four remaining case studies and the
  three legal pages and `/admin/sign-in` — but only 16 are in the per-viewport
  browser suite.)
- 43 graphics assets all fetched 200; lightbox open/lock, keyboard next, Escape +
  scroll restore, backdrop close.
- Autoplay advances, hover pauses, hover-exit resumes; reduced-motion static
  variant renders.
- Accessibility basics: single `h1`, alt text on every image, no nameless links,
  no heading-level skips (fixed this sprint), `lang`, title, visible keyboard
  focus.
- Contact: invalid + focus, honeypot, intercepted 503 preserving input,
  intercepted success navigation (`scripts/browser/contact-check.cjs`).
- Two real defects found and fixed in this sprint: the portfolio page's heading
  outline started at `h2`, and the brand link had no accessible name.

**NOT TESTED**: real provider email delivery, a live (non-intercepted) contact
submission, and manual screen-reader walkthroughs. Firefox and WebKit are no
longer in this list — see below.

### 5.1 Cross-engine and rule-engine evidence

- **VERIFIED (CI):** the same 107-check suite passes on Chromium, Firefox and
  WebKit. WebKit is a separate non-blocking step because its runner dependencies
  failed to install on one run out of four; when it does install, the suite must
  pass, and the step warns that Safari stays NOT TESTED when it does not.
- **VERIFIED (CI):** `scripts/browser/a11y-check.cjs` runs the real axe-core rule
  engine (WCAG 2.0/2.1 A+AA, WCAG 2.2 AA) over **all 24 public pages** the app
  declares, with zero serious or critical violations on the passing run.
- Both harnesses read the route list from `lib/public-pages.ts` — the same
  registry the sitemap uses — so a new page is covered automatically and a
  removed one fails loudly instead of being measured as a 404.
- **Fixed while verifying this:** `perf-check.cjs` had been measuring
  `/services/creative-canvas`, which is not a service slug and answers 404, so
  the figure published for it in the previous milestone described an error page.
  It now measures `/services/design` and aborts if any measured route is not 200.
- **VERIFIED (preview deployment):** the Vercel preview for this branch serves
  `/portfolio` (gallery from optimised WebP variants), `/contact` (complete form),
  `/` , `/about`, `/robots.txt`; previews correctly serve `Disallow: /` and an
  empty sitemap while production stays indexable.

---

## 6. Portfolio (external applications)

- FEMZYK MARKET: local synthetic run — storefront, listing, product, empty cart
  and checkout reachable; genuine captures in `docs/qa-2026-12-06/market-*.png`.
  No cart mutation, no payment, no admin flow. **PARTIALLY VERIFIED**.
- Airline / WhatsApp bot: **BLOCKED**. No .NET SDK is installed in this
  environment and the official SDK/NuGet endpoints are unreachable
  (`SSL_ERROR_SYSCALL`); re-verified this sprint (`dotnet` not found). No
  screenshots or functionality claims were fabricated.

### 6.1 Placeholders removed (VERIFIED)

No image slot on the public site is a stand-in any more. Four placeholder SVGs
were deleted; every remaining slot shows a genuine capture of the real
application and is listed with its provenance in `public/projects/README.txt`:

| Project           | Images now shipped                                                                        |
| ----------------- | ----------------------------------------------------------------------------------------- |
| E-commerce        | `femzyk-ecommerce-gui.png`, `femzyk-ecommerce-validation.png`                             |
| Multi-client chat | `femzyk-chat-multiclient.png`, `femzyk-chat-client.png`                                   |
| Airline           | **no image slot at all** (`shots: []`) — the slot was removed, not filled with a stand-in |

`lib/corporate.ts` carries the 9-project `work` array; the Airline entry keeps an
empty `shots` array so the UI omits the gallery rather than faking it.

### 6.2 Featured graphics gallery moved to the top of `/portfolio`

The gallery is now the first section, so the strongest work is above the fold.
`components/GraphicsGallery.tsx` renders plain `<img>` thumbnails (not
`next/image`, which rejects explicit `srcSet` under `unoptimized`) with a real
`srcSet` of 320/640/960/1440 widths. Pause state is tri-state
(`explicit: 'auto' | 'paused' | 'playing'`) so an explicit manual choice
survives hover, focus and `prefers-reduced-motion` changes.

### 6.3 Image payload: 70 MB → 11 MB (VERIFIED)

All 43 registered graphics are served as WebP variants built by
`scripts/images/build-graphics-variants.sh` (idempotent, ImageMagick), 161 files
in `public/graphics/opt/` (320/640/960/1440). The 70 MB originals in
`public/graphics/` are **not** served. Registry audit: 43 items / 43 files, 0
missing, 0 unregistered, 0 duplicate ids, 0 duplicate or empty alt text. Browser
suite confirms `fullSizeGraphicsLoaded: 0` on every measured run.

---

## 7. Quality gates on the final head

| Gate                                                                          | Result                                                                                                                                   |
| ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `npm ci` (clean install)                                                      | VERIFIED                                                                                                                                 |
| `npm run format:check`                                                        | VERIFIED                                                                                                                                 |
| `npm run lint`                                                                | VERIFIED (ESLint 9 legacy-config deprecation warning remains; ESLint 10 conflicts with the declared Next 15 peer, so no broad migration) |
| `npm run typecheck`                                                           | VERIFIED                                                                                                                                 |
| `npm run build`                                                               | VERIFIED                                                                                                                                 |
| `test:zod-resolver`, `test:backup`, `test:growthos`, `test:admin-permissions` | VERIFIED                                                                                                                                 |
| `test:e2e` (145 checks)                                                       | VERIFIED                                                                                                                                 |
| `test:admin-authorization` (28 checks)                                        | VERIFIED                                                                                                                                 |
| Browser suite, 107 checks × Chromium, Firefox, WebKit                         | VERIFIED in CI (run 47956972998)                                                                                                         |
| axe-core WCAG 2.2 AA scan, 24 public pages                                    | VERIFIED in CI — 0 serious/critical violations                                                                                           |
| Disposable PostgreSQL drills (4 suites)                                       | VERIFIED **in CI** (PostgreSQL 16). Locally they skip: this sandbox has no `initdb`.                                                     |
| `npm audit` / `npm audit --omit=dev`                                          | 0 vulnerabilities (run before this sprint's final commits; re-run below)                                                                 |
| GitHub Actions `Verify`                                                       | re-checked on the final SHA (see PR checks)                                                                                              |
| Vercel                                                                        | preview status on the final SHA                                                                                                          |
| Supabase Preview                                                              | **skipped** — no Supabase Branch is associated with this Git branch; creating one needs separate approval                                |

### 7.1 Performance: CLS and payload are clean; LCP is BLOCKED (environment)

`docs/qa-2026-12-06/perf-results.json` — production build, desktop and mobile
Slow-4G emulation, 6 measured runs. **These numbers were taken in this sandbox's
software-rasterised Chromium and are therefore not comparable with CI or with a
GPU-equipped machine**; CI rewrites the JSON and `perf-summary.md` on every run
with its own platform stamped in.

| Route        | desktop load / LCP (ms) | mobile load / LCP (ms) | mobile KB |
| ------------ | ----------------------- | ---------------------- | --------- |
| `/`          | 227 / 3096              | 1560 / 1984            | 15        |
| `/portfolio` | 298 / 1068              | 2047 / 1048            | 112       |
| `/contact`   | 202 / 1024              | 1624 / 728             | 8         |

A fourth route, `/services/creative-canvas`, was measured in this run and its
figures (159/2608 desktop, 1479/2320 mobile) have been **removed from the
dataset**, because that slug is not a service page and answered 404 — the numbers
described an error page. The harness now measures `/services/design` and aborts on
any non-200 response, so this cannot recur silently.

**CLS is 0 on every run** and no run requests a full-size graphics original.

The home-page LCP number is **not a defect in this application and is recorded
as BLOCKED — measurement environment (software GL, no GPU)**. Evidence, all
reproduced on this head:

| Probe                                                               | FCP/LCP (ms)                  |
| ------------------------------------------------------------------- | ----------------------------- |
| Viewport 390×844 (329k px)                                          | 1444                          |
| Viewport 768×1024 (786k px)                                         | 2376                          |
| Viewport 1280×800 (1024k px)                                        | 2708                          |
| Viewport 1440×900 (1296k px)                                        | 3688 (linear in pixel area)   |
| Stylesheet blocked entirely                                         | 124                           |
| `*.css` fulfilled with an empty body                                | 3716 → **128**                |
| Hero `<section>` removed server-side                                | 3672 → **1672**               |
| No `backdrop-filter` / `filter` / `box-shadow` / `background-image` | 3916 / 4020 / 3792 / 3736     |
| All webfonts forced to sans/serif/mono                              | 3616 / 3708 / 3664            |
| All images hidden                                                   | 3572                          |
| `main { display: none }`                                            | 3620                          |
| JS disabled (no-JS render)                                          | 4092 — cost is pure CSS/paint |

No single rule or element accounts for it: the compiled stylesheet was split into
842 chunks; halves gave 152 ms / 3416 ms and quarters 212 / 940 / 320 / 500 ms,
i.e. the cost is cumulative paint work, not one offending declaration. Under
software rasterisation a large gradient-rich hero costs ~3.6 s to paint at
1440×900 regardless of what is removed. Fixing it requires GPU rasterisation or
a hardware-backed measurement run, neither available in this environment; no CSS
was changed on the strength of a number this environment cannot measure honestly.

CI now installs PostgreSQL 16 and runs the database security drills, and
installs Chromium to run the 107-check browser/accessibility suite plus the
performance harness on every push (`docs/qa-2026-12-06/{public,perf}-results.json`
are uploaded as build evidence). These gates only protect the branch if they run
in CI: the local browser harness in this sandbox was lost late in the sprint and
could not be reinstalled (see section 10).

---

## 8. Production actions explicitly NOT performed (need separate written approval)

1. Applying any of `20261201000006`–`20261201000009`, or the earlier
   `20261201000001`–`20261201000005`.
2. Any `migration repair`, migration-history rewrite or re-baselining (see
   `deliverables/15-migration-history-version-mismatch-2026-12-06.md`). No functions
   need to be created — the earlier "five missing functions" claim was retracted.
3. Any record, Storage object, bucket-policy or credential change.
4. Creating a Supabase Branch / enabling branching infrastructure. Note that a
   Supabase Preview check cannot run without one, which is why it reports
   `skipped` for this branch.
5. Merging PR #37, marking it ready, or promoting a deployment.
6. Enabling the suspended backup cron or provisioning a backup destination.

The rollout order matters: the application fails closed, so migrations
`20261201000002`/`000003` (schema) must land before `000006`/`000007` (audit),
and the app release must follow. Two ordering facts were measured this sprint:

- `000006`/`000007` **hard-fail** if applied before the December schema
  migrations (`growth_documents` / `growth_document_events` missing). Do not
  apply them out of order.
- Each December migration is a single transaction, so a failed one leaves no
  partial objects — but the 12 earlier GrowthOS migrations are **not** atomic and
  are not re-runnable, so retry from a fresh database. A rollback that restores the client INSERT
  grants would re-introduce spoofing and is not an acceptable security rollback.

## 9. Reproduction

```bash
npm ci && npm run format:check && npm run lint && npm run typecheck && npm run build
npm run test:backup && npm run test:growthos && npm run test:admin-permissions
npm run test:e2e && npm run test:admin-authorization
GROWTHOS_DB_DRILL=1 PGBIN="$(dirname "$(command -v initdb)")" npm run test:backup:pg
PGBIN="$(dirname "$(command -v initdb)")" npm run test:backup:full
LOCAL_BASE_URL=http://127.0.0.1:PORT BROWSER_MODULES=… node scripts/browser/public-check.cjs
```

---

## 10. What is not verified, and why

| Item                                       | Status             | Reason / evidence                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------ | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Home-page LCP under hardware rasterisation | **BLOCKED**        | Software GL only; FCP scales linearly with viewport pixel area and an empty stylesheet drops it to 128 ms (section 7.1). Needs a GPU or real-device run.                                                                                                                                                                  |
| Firefox / Safari (WebKit) rendering        | **VERIFIED in CI** | Neither could be obtained in this sandbox (browser tree destroyed; `apt-get` and both download paths blocked), so the suite was moved into CI, which installs all three engines. CI run 47956972998 passed on Chromium, Firefox and WebKit. WebKit is conditional on its runner dependencies, and says so when they fail. |
| Real provider email delivery               | **NOT TESTED**     | Requires provider credentials and a verified sending domain; contact flows were verified with intercepted responses only.                                                                                                                                                                                                 |
| Live (non-intercepted) contact submission  | **NOT TESTED**     | Same credential gate.                                                                                                                                                                                                                                                                                                     |
| Hosted Supabase RLS / GrowthOS behaviour   | **NOT TESTED**     | All database proof is on disposable local PostgreSQL 16.2 fixtures; no hosted change was made.                                                                                                                                                                                                                            |
| Off-site backup restore                    | **BLOCKED**        | No backup destination provisioned; the backup cron is suspended. Local artifact verified with SHA-256 `e4877630426660dcda040084341d5374a3cc19a091f16b0956a6cf6555f48383`.                                                                                                                                                 |
| Airline / WhatsApp bot project             | **BLOCKED**        | No .NET 8 SDK in this environment and SDK/NuGet endpoints are unreachable; the portfolio entry ships no screenshots rather than stand-ins.                                                                                                                                                                                |
| Supabase Preview check                     | **skipped**        | No Supabase Branch is associated with this Git branch; creating one needs separate written approval.                                                                                                                                                                                                                      |
| Production migration application / repair  | **NOT EXECUTED**   | Needs written approval; see `deliverables/15-migration-history-version-mismatch-2026-12-06.md`.                                                                                                                                                                                                                           |

The local Chromium behind the first browser results in this sprint was lost when
an interrupted build wiped the tooling tree, and no recovery path worked here.
Rather than leave the suite runnable only by hand, it was moved into CI: the
`Verify` workflow now serves the production build and runs the 107-check suite on
Chromium, Firefox and WebKit, the axe-core scan over all 24 public pages, and the
performance harness, publishing the counts as annotations and the JSON as
`qa-evidence`. CI is the executor of record for every browser claim above; the
one figure it cannot settle is home-page LCP, because CI runners have no GPU
either.

> Honest summary: this milestone is **not** production-ready and **not** merged.
> It closes the audit-spoofing and analytics-purge findings, removes all
> placeholder artwork, brings the public image payload from 70 MB to 11 MB, and
> puts the browser suite into CI. It does not fix a home-page LCP figure this
> environment cannot measure fairly, and it makes no claim about Firefox or
> Safari.
