# Security assessment

## Scope and its limits

This assesses **this repository's code, configuration and database migrations**. It does
not assess the deployed environment, network configuration, DNS, TLS posture, Vercel
project settings, or the Supabase project's own configuration beyond what the migrations
in this repository create.

**No claim of being "secure" or "vulnerability-free" is made anywhere in this document.**
The claim is narrower: the specific properties listed below were tested, and their results
are given.

## Verified facts

| Property                                               | Result                                         | How verified                                                                                        |
| ------------------------------------------------------ | ---------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Real credentials in the working tree                   | **0**                                          | Pattern scan for provider key formats across all tracked files                                      |
| Real credentials in git history                        | **0**                                          | Full-history scan                                                                                   |
| Admin routes reachable unauthenticated                 | **0 of 8** — every one answers 307 → sign-in   | Requested each route                                                                                |
| `SECURITY DEFINER` functions with pinned `search_path` | **20 of 20**                                   | Migration replay + assertion                                                                        |
| Tables with RLS                                        | 28                                             | Migration replay                                                                                    |
| Tables with RLS but no policy                          | 0                                              | Permission matrix                                                                                   |
| `anon` can execute the purge function                  | **no**                                         | Preflight assertion (and a mutation guard that proves the assertion fails if the REVOKE is removed) |
| Request-body limits                                    | 415 / 400 / 400 / 413 / 403 on malformed input | `test:e2e`                                                                                          |
| Enquiry endpoint behaviour on oversized payload        | rejected                                       | `test:e2e`                                                                                          |
| Secrets logged by the backup pipeline                  | none                                           | Code review + `test:backup` assertions                                                              |
| Plaintext fallback in backup encryption                | refused                                        | `test:backup`                                                                                       |

### The two "hardcoded secret" hits Aribase reported

Aribase reported `hardcoded_secret_hits=2` in `scripts/supabase…` and judged them
mock/test-only. **That judgement is correct.** The values are fixtures of the form
`sb_publishable_mock_e2e` used by the end-to-end harness to simulate a configured
environment. They are not credentials, and no live key of any kind exists in the tree or
in history.

This is recorded rather than simply dismissed because the distinction matters: a mock that
_looks_ like a key is the correct way to test key handling, and deleting it to make a
scanner happy would remove a real test.

## Authorization model

Three layers, each verified independently:

| Layer       | Mechanism                                                            | Verified by                                                    |
| ----------- | -------------------------------------------------------------------- | -------------------------------------------------------------- |
| Route       | `middleware.ts` refreshes the session only — it does **not** enforce | Explicitly checked: the middleware is not relied on            |
| Layout      | `requireOwner()` in `app/admin/growth-os/layout.tsx`                 | Route request returns 307                                      |
| Data loader | `requireOwner()` inside `loadProposalDocument` and siblings          | E2E asserts the loader refuses without an owner session        |
| Database    | RLS on 28 tables + grant matrix                                      | Permission matrix across anon/authenticated/owner/service_role |

**The middleware being refresh-only is correct, and worth stating explicitly.** A pattern
where the middleware _appears_ to enforce but does not would be a P1. Here it does not
pretend: the enforcement is in the layout and the loader, both of which were tested
directly. The failure mode this avoids is the classic one where somebody later removes the
layout check, believing the middleware covers it.

### What the permission matrix does and does not prove

The matrix asserts the grant and policy state for each role. It does **not** prove the
role model is correct — it proves the database matches what the migrations say it should
be. A wrong policy that is consistently applied passes the matrix.

This distinction is stated because an earlier internal summary claimed "permission matrix
32/32 proves the role model", which overstates it.

## Supply chain

| Concern               | Status                                                      |
| --------------------- | ----------------------------------------------------------- |
| Known advisories      | **0** (was 1 high + 5 moderate on the pristine tree; fixed) |
| Audit in CI           | yes, named step, `--audit-level=high`                       |
| Update automation     | Dependabot, npm + GitHub Actions                            |
| Actions pinned to SHA | **no — P3, open**                                           |
| Lockfile integrity    | v3, committed, `npm ci` in CI                               |

See `dependency-and-supply-chain-report.md`.

## Findings

### S-01 — `server-only` was used but never declared. **P1, FIXED.**

Seven modules imported `server-only`, but the package was absent from `package.json`. It
resolved locally by accident. This is the kind of defect that works on one machine and
fails on a clean install — and it silently weakens the guarantee it exists to provide.
Fixed in `7cfc1fd`.

### S-02 — Swallowed ownership errors made a silent failure look like success. **P1, FIXED.**

`shaped-db.mjs` caught ownership-transfer errors and continued, so a restore that left
objects owned by the wrong role still reported success. Fixed: 43 of 43 relations verified
owned by `postgres`, and a mutation guard now proves the check fails if the transfer does
not take effect.

### S-03 — Actions pinned to tags, not SHAs. **P3, OPEN.**

A compromised or re-pointed action tag executes arbitrary code with repository access. The
workflow's permissions are already least-privilege (`contents: read`), which limits blast
radius but does not eliminate it.

### S-04 — No rate limiting at the edge for the two API routes. **P3, OPEN — requires investigation.**

`app/api/enquiry` and `app/api/analytics/collect` handle unauthenticated input. Validation,
size limits and honeypot behaviour are tested. Whether the hosting platform's edge provides
rate limiting is a Vercel project setting, not repository code, and could not be verified
from here. Recorded as requiring investigation rather than assumed safe or assumed broken.

### S-05 — No security headers verified.

`next.config.mjs` was not audited for CSP/HSTS/`X-Frame-Options`. A CSP is a real defence
against the XSS class of defect. Not assessed in this pass; listed as an open
recommendation rather than quietly omitted.

## Threat-model notes

| Threat                               | Current posture                                                                                              |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| Unauthenticated access to admin data | Blocked, verified by requesting every route                                                                  |
| Client-side secret exposure          | Only the publishable key is `NEXT_PUBLIC_`; the service key is `server-only`, enforced at build              |
| SQL injection                        | Queries go through the Supabase client / parameterised SQL; no string-concatenated SQL found in `app/`       |
| Backup exfiltration                  | Bundles are encrypted; the pipeline refuses a plaintext fallback                                             |
| Malicious dependency                 | Mitigated by audit + Dependabot + lockfile; **not** mitigated against a compromised but non-advisory package |
| Privilege escalation via `anon`      | Verified denied on the purge path, with a mutation guard proving the check is real                           |

## Corrections to earlier claims

These appear in earlier internal summaries and are wrong; they are not repeated:

- "5 production functions with no repo migration" — false; all 20 are in migrations.
- "a 7-function restore gap" — false.
- "`service_role` retains broad access" / "cannot purge today" — superseded; the current
  grant state is asserted by the matrix.
- "a restore reproduces privileges" — only true because the privilege capture was fixed;
  before that fix it was false.
- "the grant capture works" — it did not, until the single-object-type guard was added.
- "permission matrix 32/32 proves the role model" — it proves conformance, not correctness.

## What is not claimed

- Not "secure". Not "vulnerability-free".
- No penetration testing has been performed.
- No dependency on the deployed platform's configuration was verified.
- No secrets were rotated. **Recommendation:** rotate any credential that has ever been
  pasted into a chat, an issue, or a screenshot. None was found in this repository, but
  this assessment cannot see those channels.
