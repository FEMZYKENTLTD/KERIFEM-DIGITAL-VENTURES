# Live production verification (read-only) — 2026-12-06

Project: `enhvqlqsuulfjyvmqxxv` ("Kerifem Enquiries", eu-west-1, PostgreSQL 17.12,
status `ACTIVE_HEALTHY`), reached through the Supabase connector.

**Nothing was written.** Every statement below is `SELECT` against catalog
views (`information_schema`, `pg_class`, `pg_policy`, `pg_proc`, `pg_namespace`)
or the migration listing. No DDL, no DML, no migration, no policy, no function,
no key, no secret and no configuration was changed.

This document exists because the same findings were previously established
against **disposable local PostgreSQL fixtures**. They are now confirmed against
the real project, which upgrades them from "proven in a fixture" to "true of
production". It also confirms that the proposed fixes are **not applied**.

---

## 1. The repository's security migrations are not in production

`supabase_migrations.schema_migrations` lists **17 entries, all from
20261121–20261130**:

```
20261121150119 create_private_enquiries
20261121174336 enquiry_admin_and_metrics
20261122135550 enquiry_notification_diagnostics
20261123055948 enquiry_workflow_and_recycle_bin
20261123060651 enquiry_metrics_orders_months
20261123185421 growthos_foundation
20261123185452 growthos_intelligence
20261123185503 growthos_csv_import
20261123185719 growthos_function_privileges
20261123190625 growthos_restrict_service_role
20261123222646 growthos_delete_prospect
20261128164319 growthos_gmail_connection
20261128182200 growthos_hunter_discovery_limiter
20261128184655 growthos_hunter_contacts
20261128194439 growthos_campaigns
20261130173227 site_analytics
20261130173246 growthos_lifecycle
```

None of `20261201000001`–`20261201000009` is present. The audit-spoofing fix,
the document-identity fix, the analytics-purge hardening and the anon-privilege
hardening are therefore **repository-only**: produced, tested on a disposable
PostgreSQL 16.2 cluster, and **not deployed**.

---

## 2. VERIFIED: an unauthenticated analytics wipe is live

Three facts, each read from the production catalog:

| Fact                                                                                                  | Evidence                                                                                                                                                                                                                              |
| ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `purge_site_analytics` is `SECURITY DEFINER` and still grants `EXECUTE` to `anon` and `authenticated` | `pg_proc.prosecdef = true`; `proacl` = `postgres=X/postgres anon=X/postgres authenticated=X/postgres service_role=X/postgres`                                                                                                         |
| It deletes with **no floor and no caller check**                                                      | `prosrc` is a single `delete from public.site_analytics_events where created_at < now() - older_than`; the parameter defaults to `13 months` and is caller-supplied                                                                   |
| It sets `search_path` to the **hijack-prone** value `public`                                          | `pg_proc.proconfig` = `search_path=public`. An earlier revision of this document said it set none at all — that was wrong. `public` is the dangerous value: a caller able to create objects there can shadow the referenced relation. |

`site_analytics_events` has RLS enabled but **zero policies**, and the definer
runs as `postgres`, so RLS does not stand in the way. Any request carrying only
the public anon key can therefore call

```
POST /rest/v1/rpc/purge_site_analytics   {"older_than": "0 seconds"}
```

and erase the analytics history. The table currently holds ~185 event rows and
~13 session rows, so the loss is small today but the path is unauthenticated and
unbounded.

`20261201000008_site_analytics_purge_hardening.sql` fixes exactly this (revokes
the client grants, pins `search_path`, enforces a ≥30-day floor, refuses
end-user JWTs). It is tested in the fixture drill (`analytics-purge-check.sql`)
and **has never run in production**.

---

## 3. VERIFIED: `anon` holds full DML and `TRUNCATE` on 16 tables

`information_schema.role_table_grants` for `anon` shows, on every one of these
tables, `DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE`:

growth_campaign_attribution, growth_communications, growth_contacts,
growth_milestones, growth_notes, growth_onboarding_checklist,
growth_opportunities, growth_project_tasks, growth_projects,
growth_proposal_revisions, growth_proposals, growth_prospect_tags,
growth_retention_reviews, growth_tags, site_analytics_events,
site_analytics_sessions.

42 grant rows were returned in total (16 for `anon`, 26 for `authenticated`).

Most of those tables have RLS enabled, which blocks rows but **not `TRUNCATE`** —
`TRUNCATE` is not row-filtered and does not consult policies, so an anon key holds
the right to empty a table it cannot read a single row from. Three relations
deserve individual comment:

| Table                                 | RLS     | Policies | Consequence                                                                                                                                                         |
| ------------------------------------- | ------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `growth_campaign_attribution`         | **off** | 0        | A `relkind='v'` view over `enquiries`; `anon` holds `SELECT` and `TRUNCATE` on it. See the correction below — this is **not** the data leak it first appears to be. |
| `growth_contacts`                     | on      | **0**    | No policy permits and none denies, so row access is refused today, but the grants are already maximal and one added `CREATE POLICY` would expose the table.         |
| `site_analytics_events` / `_sessions` | on      | **0**    | Same shape, plus the definer bypass in section 2. `has_table_privilege('anon', …, 'truncate')` measures **true** on `site_analytics_events`.                        |

Most of those tables have RLS enabled, which blocks rows but **not `TRUNCATE`** —
`TRUNCATE` is not row-filtered and does not consult policies. An anon key therefore
holds the right to empty a table it cannot read a single row from.

### Correction — the attribution view is not a data leak

Reading "RLS off, no policies, `anon` has `SELECT`" as "anyone can read enquiry
attribution" is wrong, and this document corrects itself after measuring the rest
of the chain:

- `has_table_privilege('anon','public.enquiries','select')` is **false**. `anon`
  holds no grant on `enquiries` at all; only `service_role` does.
- The view is declared with `reloptions = security_invoker=true`, so it evaluates
  the **caller's** privileges rather than the owner's.

An anonymous `SELECT` against the view therefore returns no rows instead of
aggregated enquiry data. The residual issues are real but smaller: `anon` should
hold no privilege on that relation, and `TRUNCATE` should not be granted
(truncating a view fails, so it is not exploitable). This is attack surface, not
exposure, and the correction is written down rather than silently edited because
the overstated claim was already published on this branch.

`20261201000009_anon_privilege_hardening.sql` revokes these to least privilege
and is fixture-tested. **Not applied.**

Note this is also why the app's own audit writes fail today: `growth_activity`
grants `authenticated` **`SELECT` only**, with one owner `SELECT` policy.
`20261201000007_audit_event_integrity.sql` adds the owner-session triggers that
make audit rows derivable without client write grants. **Not applied**, so the
application's audit-readiness gate (`growth_lifecycle_audit_ready()`) does not
exist in production and CRM/document mutations correctly refuse to write.

---

## 4. VERIFIED: the document tables do not exist in production

`growth_documents` and `growth_document_events` are absent from `pg_class`
entirely. They are created by the December schema migrations
(`20261201000002`/`000003`), which are also unapplied.

Consequence, and it is the safe one: `20261201000006`'s
`growth_document_audit_ready()` gate is absent too, so the application's document
upload and delete paths fail closed and render `docnotice=save-failed` rather than
silently succeeding. The December rollout order in the handover
(schema `000002`/`000003` **before** audit `000006`/`000007`) is therefore not
advisory: `000006`/`000007` hard-fail against today's production schema because
their parent tables do not exist.

---

## 5. What this changes in the handover

| Item                                        | Previous label     | Now                                                                                                                                                                                               |
| ------------------------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Anon privilege exposure on lifecycle tables | VERIFIED (fixture) | **VERIFIED (production catalog)** — 16 relations, full DML + `TRUNCATE`; the attribution view has RLS off but is `security_invoker` over a table anon cannot read, so it is surface, not exposure |
| `purge_site_analytics` anon-executable      | VERIFIED (fixture) | **VERIFIED (production catalog)** — live unauthenticated analytics wipe path                                                                                                                      |
| Audit path readiness in production          | PARTIALLY VERIFIED | **VERIFIED (production catalog)** — `authenticated` has `SELECT` only on `growth_activity`; the readiness gates do not exist, so mutations fail closed                                            |
| Document subsystem in production            | NOT TESTED         | **VERIFIED (production catalog)** — tables absent, gates absent, upload fails closed                                                                                                              |
| Migration history                           | VERIFIED           | **VERIFIED again**, unchanged: 17 entries, no December migration                                                                                                                                  |

These are **authorization and schema facts**, proven from the catalog. They are
not a substitute for exercising the API with real JWTs: no HTTP request was made
against the project, and the exact PostgREST behaviour of an anon call to
`purge_site_analytics` is inferred from the grant + `prosecdef` + missing polices,
not observed. That inference is strong (definer runs as `postgres`, no policy on
the table, `EXECUTE` granted to `anon`) but it is recorded honestly as an
inference.

## 6. Pre-flight: `20261201000008` applies cleanly to production's real shape

The fix had only ever been tested against a fixture's own definition of the
function, so it was worth checking it against the definition production actually
has. Production's function is:

```
purge_site_analytics(older_than interval DEFAULT '1 year 1 mon')  -- owner: postgres
```

A `create or replace function` of the same signature, an idempotent second apply,
`search_path` pinning, the 30-day floor and the JWT refusal were exercised against
a database seeded with exactly that definition and the production
`site_analytics_events` column shape (`@electric-sql/pglite`, no network):

| Check                                                         | Result                                               |
| ------------------------------------------------------------- | ---------------------------------------------------- |
| `create or replace` over the existing signature               | applied                                              |
| Second apply (migration re-run)                               | applied again — idempotent                           |
| `has_function_privilege('anon', …, 'execute')` after          | **false**                                            |
| `has_function_privilege('authenticated', …, 'execute')` after | **false**                                            |
| `has_function_privilege('service_role', …, 'execute')` after  | true (retention job preserved)                       |
| `proconfig` after                                             | `search_path=""` pinned                              |
| Window `0 seconds` / `29 days`                                | refused: "retention window must be at least 30 days" |
| Window `30 days`                                              | allowed — deleted 371 of 400 seeded rows             |
| Window `13 months`                                            | allowed — deleted 0                                  |
| Call with an end-user JWT subject set                         | refused: `not authorized` (42501)                    |

**PARTIALLY VERIFIED**: this proves the migration is correct and executable
against production's real function shape. It is **not** a production
application — nothing was written to the project — and `auth.uid()` had to be
stubbed to run offline, so the JWT branch is proven against a faithful stub rather
than a real Supabase session.

## 7. Pre-flight: `20261201000009` applied to the real grant shape

Rebuilt offline against production's actual catalog shape — the 13 lifecycle
tables, both analytics tables, the `security_invoker` attribution view, both
sequences, and `anon`/`authenticated` holding Supabase's default `ALL` on every
relation:

| Privilege checked                                   | Before | After                                             |
| --------------------------------------------------- | ------ | ------------------------------------------------- |
| `anon` `TRUNCATE` on `site_analytics_events`        | true   | **false**                                         |
| `anon` `SELECT` on `growth_contacts`                | true   | **false**                                         |
| `anon` `DELETE` on `growth_contacts`                | true   | **false**                                         |
| `authenticated` `INSERT` on `growth_contacts`       | true   | true (preserved)                                  |
| `authenticated` `DELETE` on `growth_contacts`       | true   | **false** (owner needs SELECT/INSERT/UPDATE only) |
| `authenticated` `INSERT` on `site_analytics_events` | true   | **false**                                         |
| `service_role` `INSERT` on `site_analytics_events`  | true   | true (preserved)                                  |

Idempotent on a second apply, and a schema **without** the attribution view and
without `growth_activity_id_seq` also applies cleanly.

**A real defect was found and fixed by that second run.** The migration ended
with two unguarded statements:

```sql
revoke all on sequence public.site_analytics_events_id_seq from public, anon, authenticated;
revoke all on sequence public.growth_activity_id_seq      from public, anon, authenticated;
```

`REVOKE` on a sequence that does not exist raises `42P01` and aborts the enclosing
transaction, so on any schema missing one of them the entire privilege hardening
rolled back and `anon` kept `TRUNCATE`. Both sequences exist in production today
(checked read-only), so it would have worked by luck. The revokes now run inside a
`DO` block that skips absent relations.

The repository's own adversarial drill — `scripts/growthos/anon-privilege-check.sql`,
which re-creates the production exposure first so it cannot pass vacuously — was
re-run against the hardened migration on real PostgreSQL 16 in CI: run
`47976108710`, database security step **green**.

## 8. The one action that would close the worst of this

Applying `20261201000008` alone removes the unauthenticated analytics wipe and is
independent of the schema migrations. Applying `20261201000009` removes the anon
`TRUNCATE`/DML grants. Neither requires the other December migrations. Both are
fixture-tested and both need **separate written owner approval** — nothing here
has been executed, and no migration will be applied by this branch.
