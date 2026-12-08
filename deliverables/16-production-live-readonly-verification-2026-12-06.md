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

| Fact                                                                                                  | Evidence                                                                                                                                                            |
| ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `purge_site_analytics` is `SECURITY DEFINER` and still grants `EXECUTE` to `anon` and `authenticated` | `pg_proc.prosecdef = true`; `proacl` = `postgres=X/postgres anon=X/postgres authenticated=X/postgres service_role=X/postgres`                                       |
| It deletes with **no floor and no caller check**                                                      | `prosrc` is a single `delete from public.site_analytics_events where created_at < now() - older_than`; the parameter defaults to `13 months` and is caller-supplied |
| It does **not** `SET search_path`                                                                     | `prosrc` has no `search_path` setting; the function was created without one (the classic `SECURITY DEFINER` search-path hijack pattern)                             |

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
`TRUNCATE` is not row-filtered and does not consult policies. So an anon key holds
the right to empty a table it cannot read a row from. Three relations deserve
individual comment:

| Table                                 | RLS     | Policies | Consequence                                                                                                                                                        |
| ------------------------------------- | ------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `growth_campaign_attribution`         | **off** | 0        | A `relkind='v'` view over `enquiries`; `anon` holds `SELECT` and `TRUNCATE` on it. See the correction below: this is **not** the data leak it first appears to be. |
| `growth_contacts`                     | on      | **0**    | No policy permits and none denies, so row access is refused today — but the grants are already maximal, and one added `CREATE POLICY` would expose the table.      |
| `site_analytics_events` / `_sessions` | on      | **0**    | Same shape, plus the definer bypass in section 2. `has_table_privilege('anon', …, 'truncate')` measures **true** on `site_analytics_events`.                       |

### Correction — the attribution view is not a data leak

Reading "RLS off, no policies, `anon` has `SELECT`" as "anyone can read enquiry
attribution" is wrong, and this document corrects itself after measuring the rest
of the chain:

- `has_table_privilege('anon','public.enquiries','select')` is **false**. `anon`
  holds no grant on `enquiries` at all; only `service_role` does.
- The view is declared with `reloptions = security_invoker=true`, so it evaluates
  the **caller's** privileges rather than the owner's.

An anonymous `SELECT` against the view therefore returns no rows instead of
aggregated enquiry data. The residual issues are smaller but still worth fixing:
`anon` has no business holding any privilege on that relation, and `TRUNCATE` is
granted (truncating a view fails, so it is not exploitable — but the grant should
not exist). This is attack surface, not exposure. The correction is written down
rather than silently edited because the overstated claim appeared in an earlier
revision of this document.
