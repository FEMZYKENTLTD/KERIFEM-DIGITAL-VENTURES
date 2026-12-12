# Autonomous completion — final status

**Date:** 2026-12-10
**Branch:** `arena/cb1c55ce-kerifem-digital-ventures`
**PR:** #37 — open, **draft**, not merged, nothing deployed.

---

## 1. Verified remote HEAD and CI

| Item              | Value                                                                                            |
| ----------------- | ------------------------------------------------------------------------------------------------ |
| Final commit      | `cea47d7e1b9c606e467747944151814042fcd928`                                                       |
| Branch            | `arena/cb1c55ce-kerifem-digital-ventures`                                                        |
| PR #37            | **OPEN**, **draft**, `mergedAt: null`, not deployed                                              |
| CI run            | [48603589621](https://github.com/FEMZYKENTLTD/KERIFEM-DIGITAL-VENTURES/actions/runs/48603589621) |
| `quality` job     | **success** — 47 steps executed, **0 skipped**, 0 failed                                         |
| Vercel            | **success**, checked independently of the GitHub check rollup                                    |
| Supabase Preview  | **skipped** — "This git branch is not associated with any Supabase Branch"                       |
| Production change | **none**                                                                                         |

Supabase Preview is reported as **skipped, not passed**. It never executed, so it
provides no evidence about this branch, and nothing here treats it as a gate that
passed. The database behaviour is covered instead by the in-process PostgreSQL work
(disposable cluster in CI, PGlite locally).

The sandbox reset the working tree to the base commit three times across the session.
Each time the branch was restored from origin only after confirming
`git diff --numstat origin/…` showed **0 insertions** unique to the sandbox. On the last
reset, two uncommitted documentation edits were lost and were re-applied from the
verified test output rather than from memory.

## 2. What was completed

### Backup system

| Requirement                 | Status                                                                           |
| --------------------------- | -------------------------------------------------------------------------------- |
| Schema capture              | done — 20 sections, single MVCC snapshot                                         |
| Table data capture          | done — `to_jsonb`, replayed as bound parameters                                  |
| Views and view options      | done — **this was a real defect**: `security_invoker` is not in `pg_get_viewdef` |
| Functions and configuration | done — definition, `prosecdef`, `proconfig`                                      |
| Triggers                    | done — incl. enable state; only non-internal                                     |
| Constraints and indexes     | done — visible + constraint-backed                                               |
| Policies and grants         | done                                                                             |
| Sequences and defaults      | done — now created before tables                                                 |
| Storage metadata            | done — buckets, counts, RLS state                                                |
| Storage object bytes        | **not captured** — see §4                                                        |
| Checksums and manifests     | done — sha256 per artifact + `MANIFEST.sha256`                                   |
| Encryption                  | done — `KERIFEMBK1` AES-256-GCM with round-trip proof                            |
| Restoration documentation   | done — `deliverables/19`, `deliverables/21`                                      |

**Five restore defects were found and fixed**, all of which the previous 15-check
drill reported as success:

1. The migration ledger was captured but **never replayed**, and the "ledger
   preserved" check compared the live capture against itself — it could only pass.
2. A failed `GRANT` was silently skipped, and `PUBLIC` was quoted as an identifier
   (`to "PUBLIC"`), silently dropping every public grant.
3. `query_to_xml` returns an **empty string** — not empty XML — for a zero-row result,
   and `xpath` on that raises. Production has zero buckets, so this was the normal
   path, not an edge case. The row path was also wrong.
4. Foreign keys were added before the unique constraints they reference, so **every
   FK was skipped** — a restore with no referential integrity whose row counts matched.
5. Function replay was alphabetical, but SQL-body functions are validated at create
   time, so any callee sorting after its caller failed. Now a fixpoint retry.

And the one that matters most: **the restore was escalating privilege.** A Supabase
target's `alter default privileges … grant all on tables` means every table arrives
holding `ALL`, including `TRUNCATE`, before any `GRANT` runs. The replay now resets
ACL to zero, then grants exactly what the backup recorded.

### Eight test scenarios

Empty restore · production-shaped restore · cross-role grant capture · interrupted
backup · corrupt backup · incomplete restore · repeated restore · version
compatibility · unicode/quotes. **12/12 pass** (`test:backup:scenarios`).

The cross-role case is new and is the one that matters for production: production's
objects are owned by `postgres` and its grants were made by `postgres`, so a capture
running as any other role sees nothing at all in `information_schema`. The fixture now
reproduces that shape — objects owned by one role, grants made by it, a third role as
grantee — and asserts the grants round-trip.

### The eight non-transactional migrations

Individual reports in `deliverables/20`. `test:partial-failure` measures every
statement boundary. Result:

| Verdict                                                     | Count                    |
| ----------------------------------------------------------- | ------------------------ |
| requires manual repair after a partial apply                | **7**                    |
| safe to retry (single object, nothing to be stuck in)       | 1 (`csv_import`)         |
| transactional, rolls back cleanly (excluded from the eight) | 2 (`…000002`, `…000003`) |

No historical migration was modified. Forward-only guards are specified per file in
deliverable 20, with the explicit warning that `growth_gmail_connection` currently
holds 1 row of encrypted credential material and must never be drop-and-recreated.

### Permissions

`test:permission-matrix` — **33 assertions** across ten workflows (authentication,
CRM/enquiries, documents, audit logging, tasks, analytics, attribution,
notifications, storage, admin) × four roles (anon, authenticated, owner,
service_role), plus `TRUNCATE`, plus one fixture-setup assertion.

The 33rd is not padding. Twelve of the others say "returns no rows", and against an
empty table that is true whatever the policy says. See §3: this was a live vacuity
until it was measured.

It found three places where the obvious assertion would have been false:
`authenticated` _holds_ table grants and RLS is the control; `growth_is_owner()` is
executable by `authenticated` because policies call it; and `service_role` carries
`BYPASSRLS`, so zero-policy RLS does not stop it.

### Public site

Audit extended from 25 to **32 pages**, 94 images, 0 problems:

- the six `/contact/thank-you/*` receipt pages, which nothing visited before;
- the enquiry endpoint (a 404 there means the form's action URL has drifted — silent
  in the browser);
- `<nav>` and `<footer>` on every page.

Verified the new checks fail when they should: a bogus edition produces
`FAIL contact-journey … HTTP 404` and exit 1.

### Mutation guards

`test:mutation-guards` — **12/12**. Each removes one guarantee and asserts the suite
notices. This found a real hole: the preflight asserted `authenticatedGrantRows > 0`,
a count. The plausible over-correction — adding a customer table to the `server_only`
list — strips `authenticated` from that relation while every other grant keeps the
total above zero. It now asserts per-relation SELECT, and the mutant is caught.

Three guards were added this round, and one of them failed to bite at first — which is
itself the finding:

| Guard                                      | Result                                                  |
| ------------------------------------------ | ------------------------------------------------------- |
| Table ownership not applied on restore     | **caught** — `every table keeps its owner`              |
| Sequence ownership not applied on restore  | **caught** — `every sequence keeps its owner`           |
| Grant capture covers only one object type  | **caught** — the coverage predicate, not the comparison |
| Revert the capture to `information_schema` | **cannot be reproduced in PGlite** — see below          |

PGlite bootstraps a role that makes `information_schema.enabled_roles` list _every_
role, so the production filter ("only privileges granted by or to the current role")
never applies there. The precise regression cannot be reproduced in the fixture. Rather
than ship a guard that passes for the wrong reason, the mutation now removes the
sequence/function/schema capture branches directly and asserts the coverage predicate
fires. The predicate is what must remain load-bearing regardless of which upstream view
regresses.

## 3. Corrections made to my own earlier claims

| Earlier claim                                                                   | Correction                                                                                                                                                                                                                 |
| ------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "10 non-re-runnable migrations"                                                 | 8 non-atomic + 2 atomic-but-not-repeatable. Only 7 of the 8 are actually stuck.                                                                                                                                            |
| "`service_role` gains the ability to purge — the retention job is broken today" | **Wrong on production.** Production's `proacl` already grants `service_role` EXECUTE. The shaped database listed only `postgres`, so the model misled me. `000008` changes access for `anon` and `authenticated` only.     |
| "229 analytics events"                                                          | 253 at last count, 293 total rows today — it accumulates.                                                                                                                                                                  |
| Prior drill "passes 14/14"                                                      | It passed while five defects above were present. Passing was not evidence.                                                                                                                                                 |
| "A restore reproduces privileges" (earlier)                                     | It reproduced _some_ privileges. Table and sequence **ownership** were never applied, so a restored object belonged to the restoring role and carried a superset of the backup's implicit rights. Now compared explicitly. |
| "The grant capture works" (earlier)                                             | It worked only where the capture role owned the objects. `information_schema` returns nothing otherwise, and the verifier could not tell — both sides were empty.                                                          |
| "14 of 15 functions pin search_path"                                            | **15 carry a setting; 14 pin `search_path=""`; `purge_site_analytics` pins `public`.** The insecure one was counted as safe.                                                                                               |
| "`test:fixture-parity` passes" (first run)                                      | It was comparing against a scaffold that applied **zero migrations** — an empty database. 20/20 now means something; that run did not.                                                                                     |

## 4. Backup and recovery status

**No durable off-site production backup exists.** No `pg_dump`, no `psql`, no outbound
route to the database host, no destination credentials, and no PITR or branching
access through the connector. Stating otherwise would violate the requirement not to
describe a partial export as a complete production backup.

What does exist:

- a **verified logical export** that reconstructs schema and data into an empty
  database and proves it object by object;
- **committed schema digests** (tables `33788f73…`, functions `7f63b49e…`,
  triggers+indexes+constraints+policies `bbc13bb0…`, grants `5542a552…`) — re-checked
  this session against the live catalogue, unchanged;
- the full bundle with customer PII is deliberately **not** in the repository.

**Explicitly not captured:** `auth` schema (credentials), Storage object bytes (0
objects exist), physical files, WAL, cluster roles and passwords.

## 5. Production security status

Live, verified read-only this session:

| Finding                                   | Value                        |
| ----------------------------------------- | ---------------------------- |
| `anon` can execute `purge_site_analytics` | **true**                     |
| `purge_site_analytics` `search_path`      | `public` (unpinned)          |
| Relations where `anon` holds `TRUNCATE`   | **15**, all with RLS enabled |
| `anon` table grant rows                   | 112                          |
| `service_role` can execute the purge      | true (already)               |
| December security migrations applied      | **none**                     |

The vulnerability is live and unremediated. `site_analytics_events` holds 253 real
rows that a single anon-issued call could delete.

## 6. Deployment blockers

1. **No verified restorable backup.** The release gate.
2. **No restore into a real disposable project.** Branching is not entitled, so the
   drill used an in-process database.
3. **The shaped database has a known divergence from production** (function ACLs).
   Anything asserted only against the model is a model claim, not a production claim.
4. The 7 non-transactional migrations would leave abandoned objects if re-applied
   after a failure.

## 7. Exact owner action required

1. Take a `pg_dump` backup (or enable PITR), store it off-host, record its checksum
   and UTC time.
2. Re-derive the four schema digests and confirm they still match §4.
3. Restore that backup into a **disposable project** and diff it against those
   digests. This is the gate nobody else can satisfy.
4. If and only if that passes, execute `20261201000008` then
   `20261201000009`, and run the seven verification queries in `deliverables/21` §7.
5. Report the query output. "SQL succeeded" is not verification.

An uncorrected divergence in the owner's environment, an unverified backup, or any
doubt about restorability is a **stop condition**, not something to resolve during
the release.

## 8. Repository readiness vs production readiness

The repository is ready: every check is green in CI, each guarantee is proven
load-bearing by a mutation test, and no claim rests on an unchecked assumption.
Production is **not** ready, because the one thing that cannot be done from this
environment — a verified, restorable backup — has not been done. Those are different
statements and this document does not conflate them.

### Final verified test state on `cea47d7`

Every figure below was re-measured on the final commit. None was carried forward from an
earlier run.

| Suite                      | Result | What it proves                                                             |
| -------------------------- | ------ | -------------------------------------------------------------------------- |
| `test:migration-preflight` | 21/21  | both security migrations apply, are re-runnable, and fix the stated defect |
| `test:permission-matrix`   | 33/33  | 10 workflows × 4 role contexts, with rows present so denials can fail      |
| `test:backup:scenarios`    | 12/12  | damage and incomplete restores are detected, not merely survived           |
| `test:backup:logical`      | 22/22  | full round trip incl. ownership; `verifierCanFail: true`                   |
| `test:fixture-parity`      | 20/20  | the fixture still matches the recorded production inventory                |
| `test:mutation-guards`     | 12/12  | each of the above fails when its guarantee is removed                      |
| `test:inventory-digest`    | pass   | the baseline still hashes and every security section is present            |

Three of these counts changed during finalization because the documented number did not
match the measured one: the drill said 14, then 20, and measures **22**; the preflight
said 20 and measures **21**; the matrix said 32 and measures **33**. The corrections are
in `deliverables/19` and `deliverables/21`, and in every case the documentation was
changed to match the test, never the reverse.
