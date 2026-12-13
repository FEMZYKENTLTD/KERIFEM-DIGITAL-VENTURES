# Final report — security remediation and completion

**Date:** 2026-12-08
**Branch:** `arena/cb1c55ce-kerifem-digital-ventures`
**PR:** #37 (open, draft)
**Head SHA at time of writing:** `5b08297`
**Applied to production:** nothing. Merged: no. Deployed: no.

---

## 1. Executive summary

The repository work is done and verified; the production work is documented,
proven on disposable databases, and deliberately not executed.

Three findings matter:

1. **`purge_site_analytics` was callable by `anon`** and, being `SECURITY DEFINER`
   with `search_path=public`, was the only function in the schema with a
   search-path hijack surface. The repository fix revokes the client grants, pins
   `search_path=""`, enforces a 30-day floor and refuses end-user JWTs. It is not
   applied.

2. **`anon` holds every privilege, including `TRUNCATE`, on 15 of 28 production
   relations.** All 15 have RLS enabled and zero policies, so row access is denied.
   `TRUNCATE` is not filtered by RLS, so on those tables the grant is the only
   control and there is none. A migration exists; it is not applied.

3. **The migration set did not fully close (2).** Enumerated lists are how this
   kind of gap survives. The migration now ends with a self-check that aborts the
   commit if any relation in `public` still lets `anon` `TRUNCATE`/`DELETE`, and
   the disposable test reproduces Supabase's default privileges so the gap is
   provable rather than theoretical. This was found _by_ that change, not by
   reading the SQL.

Alongside those, the site went from CLS 0.171 to 0.028 on the worst mobile route,
and every route is now inside the "good" thresholds for LCP, INP and CLS on a real
CI runner.

### The distinction that matters

|                         | Meaning                                                                                                                                   |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| **Repository-ready**    | Committed, formatted, linted, type-checked, built, and covered by a test that fails if the property regresses. True for everything in §3. |
| **Production-verified** | Observed on the live project by read-only query. True only for §4.                                                                        |
| **Deployed**            | Running in production. **Nothing in this report is deployed.**                                                                            |

---

## 2. Exact state

- Branch head: `5b08297`, pushed. Working tree clean.
- PR #37: open, **draft**, four commits ahead of the previous report.
- CI on `d15050f`: success. All steps green including the browser suites
  (107/107 Chromium, 107/107 Firefox), axe-core, the migration test and the
  database drill.
- CI on `5b08297`: in flight at the time of writing; the only change is an added
  assertion that passes locally 20/20.

---

## 3. Completed work (repository-ready)

### Security

- `20261201000008` — `purge_site_analytics`: revokes `anon`/`authenticated`
  `EXECUTE`, pins `search_path`, rejects intervals under 30 days, refuses
  end-user JWTs, keeps the admin workflow working.
- `20261201000009` — anon privilege hardening: removes `anon`'s defaults on the
  lifecycle tables, the analytics tables, the attribution view and their sequences.
  Now also covers **`enquiries`**, the one relation no repository migration
  creates, and ends with a self-check that aborts on any residual `anon`
  `TRUNCATE`/`DELETE`/`REFERENCES`/`TRIGGER` in `public`.
- `20261201000001` — attribution view restricted to `service_role`; the view is
  `security_invoker`, so the grant was noise rather than a leak, but the surface is
  removed anyway.

### Migration integrity

`npm run test:migrations` applies all 21 migrations in order on a fresh database
and asserts 20 properties, in **both** a clean install and a
production-shaped install:

- 21/21 migrations apply; 35 public tables, 79 indexes, 18 enabled triggers.
- `anon` cannot execute `purge_site_analytics`; `service_role` still can;
  `search_path` is `""`.
- `anon` holds zero table grants, zero DML, zero `TRUNCATE`.
- No relation is `TRUNCATE`able by any client role.
- Every relation has RLS enabled.
- No view grants `anon` anything unless it is `security_invoker`.
- The five security-critical tables, the three gates and the audit triggers exist.

Machine-readable per-relation matrix: `docs/qa-2026-12-06/evidence/grant-matrix.json`.

Re-runnability is **11 of 21**, and the 10 that are not re-runnable are exactly the
10 that lack `begin`/`commit`. This is reported, not enforced — the runbook forbids
retries, so the honest statement is "this set is not safely re-runnable", not "this
set is broken".

### Website

- 25 public URLs crawled: 94 images, 25 internal links, 0 problems, 40 notes.
- The audit's external-link check was reporting two false failures
  (`fonts.googleapis.com`, `fonts.gstatic.com`) because it treated
  `<link rel="preconnect">` as a link. It now follows `<a href>` only.
- Case-study claims re-verified against the source repositories via the GitHub API:
  all four exist and demonstrate what the site claims. No copy changed.

### Performance

Mobile CLS **0.171 → 0.028** (`/`), **0.149 → 0.005** (`/contact`),
**0.018 → 0.000** (`/services/design`). Full table and method in
`docs/qa-2026-12-06/evidence/performance-2026-12-08.md`.

The fix is font metric overrides, not a visual change: no colour, gradient, blur or
animation was touched.

Getting there required disproving my own first fix. The shift was attributed to the
aurora layers; it is a font swap. The first fallback used `local('Arial')`, which
does not exist on a Linux runner, so the `@font-face` was silently skipped and the
measurement did not move. Only a timed height trace (flat, one 115 px jump at
~2.2 s, then flat) located it. Both the wrong turn and the fix are documented.

### CI

- The gate that fails on a masked suite failure now names the failing suite and
  annotates each site-audit problem, instead of printing "gate failed".
- The site audit writes Prettier-clean JSON, so its own artifact cannot fail the
  format gate.
- Every suite emits its headline numbers as annotations, so results are reviewable
  without downloading artifacts (which this sandbox cannot do).

---

## 4. Production findings (production-verified, read-only)

Project `enhvqlqsuulfjyvmqxxv`, PostgreSQL 17.12, 14 MB.

| Thing                        | State                                                        |
| ---------------------------- | ------------------------------------------------------------ |
| Public relations             | 28                                                           |
| `anon` full DML + `TRUNCATE` | 15 relations                                                 |
| `anon` grants on `enquiries` | none                                                         |
| `enquiries` RLS              | enabled, 0 policies (service-role-only)                      |
| `purge_site_analytics`       | `SECURITY DEFINER`, `search_path=public`, `anon` can execute |
| Other 14 functions           | all already pin `search_path=""`                             |
| December migrations applied  | none                                                         |
| Document tables              | absent, so uploads fail closed                               |
| Storage buckets / objects    | 0 / 0                                                        |
| Enquiries / analytics events | 4 / 229                                                      |
| Backup                       | **none exists**                                              |

**Remediation status: 0 of 3 fixes applied to production.**

---

## 5. Migration execution history

- All 21 migrations: applied to disposable PGlite, both shapes. 21/21.
- Applied to a disposable PostgreSQL 16.2 in CI: green (database drill).
- Applied to production: **never**. No `migration repair` has ever been run.
- Repository history vs production ledger: production has migrations this
  repository does not contain, including whichever created `enquiries`. The
  ledger must be preserved, not rewritten.

---

## 6. Backup and recovery evidence

**BLOCKED.** No backup exists on the project, `growth_backup_runs` is absent
remotely, and no off-site destination is provisioned.

Consequence, per the standing instruction: no irreversible production operation was
performed, and none will be until a usable backup is restored into a disposable
database and compared against the live catalog. The execution plan for that is
written; the drill itself cannot run here because no PostgreSQL server binaries are
available in this environment.

---

## 7. Security verification

Two independent sources, deliberately different queries:

1. Production catalog as the admin role — what the database permits today.
2. A fresh install of every migration, read back with `has_table_privilege()` —
   what the repository would produce on a new project.

They disagree on exactly one relation (`enquiries`), and that disagreement is the
finding. Verified independently rather than assumed: RLS state and grants are
checked separately, because RLS does not gate `TRUNCATE`, and view grants are
checked against `security_invoker` rather than assumed to be gated.

---

## 8. Browser and accessibility results

CI on `d15050f`, production build:

- Chromium: **107/107** checks passed.
- Firefox: **107/107** checks passed.
- WebKit: installs non-blocking on GitHub's runner and is recorded as an engine
  gap rather than hidden; Chromium and Firefox gate the build.
- axe-core WCAG 2.2 AA: zero serious or critical violations.

Sandbox limitation, stated plainly: Playwright does not run here, so no local
browser QA was possible. Every browser figure above comes from CI.

---

## 9. Performance measurements and conditions

See §3 and the evidence file. Conditions: GitHub-hosted runner, Chromium, mobile
profile with CPU and network throttling, desktop unthrottled, production build on
`next start`, one real interaction driven for INP.

Worst values: LCP 827 ms (mobile `/portfolio`), INP not measured on `/contact`
(no in-viewport interactive element — reported as null, not zero), CLS 0.028
(mobile `/`). All within "good" thresholds.

**The sandbox's earlier "CLS 0" was not evidence** and has been replaced.

---

## 10. Outstanding blockers

| Blocker                                | Why it is not done                                                                                                    |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Applying the three fixes to production | No backup, no verified recovery path. Awaiting approval and a restore drill.                                          |
| Live RLS verification with real JWTs   | No HTTP request can be made to the project from this environment; all proof is catalog- and fixture-based.            |
| Off-site backup and restore drill      | No destination provisioned.                                                                                           |
| Real email delivery / live enquiry     | Credentials gated; the endpoint correctly returns `FORM_NOT_CONFIGURED` rather than silently dropping the submission. |
| WebKit as a blocking gate              | Playwright's WebKit host dependencies fail to install on GitHub's Ubuntu image.                                       |
| 10 non-re-runnable migrations          | Real, documented, and not fixable by retry; fixing them means rewriting 10 files, which needs its own review.         |

---

## 11. Exact next action

1. Wait for CI on `5b08297`; if green, the repository side is complete.
2. Provision any backup destination and take one restorable backup, then restore it
   into a disposable database and diff against the live catalog. **This is the only
   thing standing between the current state and applying the fixes.**
3. With approval: apply `20261201000008` and `20261201000009` first. They are
   independent of the December schema work and close both live privilege issues on
   their own.
4. Re-run the same read-only catalog query afterwards and compare against
   `grant-matrix.json` and the baseline in
   `docs/qa-2026-12-06/evidence/production-security-baseline-2026-12-08.md`.
   Successful SQL is not proof; the catalog is.
