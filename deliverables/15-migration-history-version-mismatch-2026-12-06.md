# Migration-history version mismatch — release blocker for any pending migration

Date: 2026-12-06. Read-only production inspection only. **No production DDL was
executed and nothing was applied.**

## Summary

Every production migration version for the GrowthOS/site-analytics tables differs
from the version of the repository file that created the same objects. Production
therefore believes it has already run migrations that the repository has never
delivered, and it has no record of the ones it is about to receive.

Consequence: **applying any pending migration by normal Supabase tooling is unsafe
until this is resolved by an explicit owner decision.** This is a release-ordering
blocker, not a defect in the pending SQL itself.

## Evidence

Production `supabase_migrations.schema_migrations` (17 rows, read-only) against
repository filenames, matched by migration _name_:

| Migration name                    | Production version | Repository version | Match       |
| --------------------------------- | ------------------ | ------------------ | ----------- |
| create_private_enquiries          | 20261121150119     | — (no file)        | none        |
| enquiry_admin_and_metrics         | 20261121174336     | — (no file)        | none        |
| enquiry_notification_diagnostics  | 20261122135550     | — (no file)        | none        |
| enquiry_workflow_and_recycle_bin  | 20261123055948     | — (no file)        | none        |
| enquiry_metrics_orders_months     | 20261123060651     | — (no file)        | none        |
| growthos_foundation               | 20261123185421     | 20261123000000     | **differs** |
| growthos_intelligence             | 20261123185452     | 20261123010000     | **differs** |
| growthos_csv_import               | 20261123185503     | 20261123020000     | **differs** |
| growthos_function_privileges      | 20261123185719     | 20261123030000     | **differs** |
| growthos_restrict_service_role    | 20261123190625     | 20261123040000     | **differs** |
| growthos_delete_prospect          | 20261123222646     | 20261123050000     | **differs** |
| growthos_gmail_connection         | 20261128164319     | 20261128164319     | match       |
| growthos_hunter_discovery_limiter | 20261128182200     | 20261128182200     | match       |
| growthos_hunter_contacts          | 20261128184655     | 20261128184655     | match       |
| growthos_campaigns                | 20261128194439     | 20261128090000     | **differs** |
| site_analytics                    | 20261130173227     | 20261130000000     | **differs** |
| growthos_lifecycle                | 20261130173246     | 20261130000001     | **differs** |

Two independent facts:

1. **9 of 12** corresponding migrations have a different version in production
   than in the repository.
2. **5 of 17** production migrations (`create_private_enquiries` and the four
   other enquiry-era entries) exist only as records — the repository holds their
   effects as `supabase/*.sql` bootstrap files, not as versioned migrations.
   Production's timestamps (`20261121150119` … `20261123060651`) are also
   _earlier_ than the repository's first GrowthOS migration, consistent with
   these having been applied through the Supabase dashboard / SQL editor rather
   than from this repository.

## Why this matters

- Supabase's CLI and hosted migration runner key on the **version string**. A
  pending file whose version is absent from history is treated as _never applied_
  and will be executed. Here the pending files (`20261201*`) are genuinely
  absent, so they _would_ run — that part is fine.
- The danger is the reverse direction combined with a rebuild: a from-scratch
  provisioning run against the same project, or any tooling that compares
  history to files, will see 9 version mismatches and 5 orphan records. History
  can no longer be trusted to answer "is this DDL already in place?".
- A `supabase db push` from a **clean** checkout is not affected, because the
  pending versions are new. But any attempt to reconcile, re-baseline, or repair
  history by running `migration repair` against these versions would silently
  mark unverified DDL as applied.
- Disaster recovery is unaffected in the sense that the database dump restores
  its own `supabase_migrations` data (verified: the restore drill restores
  history best-effort and reports success).

## What I did not do, and why

- Did not run `supabase migration repair`.
- Did not insert, delete or rewrite any `schema_migrations` row.
- Did not renumber repository files.
- Did not apply any pending migration.

All of these change production state or history and require explicit written
owner approval. Renumbering in particular is irreversible in a shared branch.

## Options for the owner (decision required, not taken)

| Option                                                          | Effect                                                                        | Risk                                                                                                      |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| **A. Leave history as-is; use fresh versioned migrations only** | Pending `20261201*` files apply normally; mismatch is documented and accepted | History stays untrustworthy for future automation; a rebuild cannot be replayed to the same versions      |
| **B. `migration repair` to align versions**                     | Makes history claim the repository versions were applied                      | Marks unverified DDL as applied without verifying it — **not recommended**                                |
| **C. Re-baseline onto a new project**                           | Clean, reproducible history from the repository alone                         | Requires a full migration rehearsal and cutover; highest effort, highest confidence                       |
| **D. Renumber repository files to production versions**         | History and files agree                                                       | Rewrites already-published migration filenames; must be done in one reviewed commit before any deployment |

Recommended: **A** for the immediate release (it is the only option with no
history mutation), with **C** as the durable follow-up if reproducibility is a
requirement. B should be rejected: it converts an unexplained state into a
recorded false claim.

## Sequence test (fresh install, idempotency, resulting state) — VERIFIED

`npm run test:migrations` (`scripts/db/migration-sequence-check.mjs`) now applies
the entire repository sequence to an embedded PostgreSQL and asserts the resulting
security state. It runs in CI.

| Property                                                                 | Result                                                                                                       |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| All 21 repository migrations apply in filename order on a fresh database | **PASS** — 35 public tables, 79 indexes, 18 enabled triggers                                                 |
| `anon` cannot execute `purge_site_analytics`                             | **PASS**                                                                                                     |
| `authenticated` cannot execute `purge_site_analytics`                    | **PASS**                                                                                                     |
| `service_role` retains `purge_site_analytics`                            | **PASS**                                                                                                     |
| `purge_site_analytics` pins `search_path`                                | **PASS** (`search_path=""`)                                                                                  |
| `anon` holds **zero** table privileges in `public`                       | **PASS**                                                                                                     |
| RLS enabled on the five security-critical tables                         | **PASS**                                                                                                     |
| Audit/document readiness gates installed                                 | **PASS** — `growth_lifecycle_audit_ready`, `growth_document_audit_ready`, `growth_authorize_document_access` |
| Audit triggers installed                                                 | **PASS** — 18 enabled                                                                                        |

**Re-runnability is 11 of 21.** Ten migrations are _not_ re-runnable on top of
their own result — the same ten that also lack `begin`/`commit`: the eight
`20261123*`/`20261128*` files, plus `20261201000002` and `20261201000003`. They
fail with "already exists" on a second apply. The other 11, including every audit
and privilege migration, are idempotent.

This is measured and reported rather than treated as a failure, because it only
matters if a migration is retried — and the release runbook forbids retrying. It
does mean a **fresh install and a replay are not interchangeable**, which is part
of why the history repair in the table above is not safe to automate.

The test stubs `auth.users`, `storage.buckets`/`objects` and `public.enquiries`,
because the migrations that create them are applied in the hosted project but are
**not in this repository**. That is the version-mismatch problem this document
describes, reproduced in a controlled environment.

## Status

- Version mismatch: **VERIFIED** (read-only catalog + migration history).
- Impact on pending `20261201*` migrations: **VERIFIED as absent from history**,
  so they are additive and will run.
- Whether a rebuild would reproduce production: **BLOCKED** pending a rehearsal
  the owner authorises.
- Any repair: **NOT DONE** — owner decision required.
