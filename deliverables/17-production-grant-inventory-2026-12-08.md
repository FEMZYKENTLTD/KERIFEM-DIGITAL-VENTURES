# Production grant inventory — all public relations

Read-only against project `enhvqlqsuulfjyvmqxxv` (PostgreSQL 17.12) on 2026-12-08,
plus an independent reproduction on a disposable database that applies every repo
migration. This is the per-relation inventory the mandate asks for, and the reason
it was worth producing is that the summary metrics hid a discrepancy.

## Method

Two independent sources, deliberately not the same query:

1. **Production catalog**, as the platform's own role, reading `pg_class`,
   `pg_policy` and `information_schema.role_table_grants` — this is what the
   database actually permits today.
2. **A fresh install of every repository migration** in PGlite
   (`npm run test:migrations`), read back with `has_table_privilege()` — this is
   what the repository would produce on a new project.

The point of comparing them is that one describes the database you have and the
other describes the database you would get. Where they disagree, the repository
cannot be trusted as a description of production.

## Production: 28 relations

| anon grants                                    | authenticated grants             | policies | relations                                                                                                                                                                                                                                                                                                                                                 |
| ---------------------------------------------- | -------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| none                                           | `SELECT`                         | 1        | `growth_activity`, `growth_agent_runs`, `growth_deletion_audit`, `growth_discovery_requests`, `growth_hunter_contact_requests`                                                                                                                                                                                                                            |
| none                                           | `INSERT, SELECT`                 | 2        | `growth_evidence`, `growth_hunter_contacts`                                                                                                                                                                                                                                                                                                               |
| none                                           | `INSERT, SELECT, UPDATE`         | 1        | `growth_prospects`, `growth_tasks`                                                                                                                                                                                                                                                                                                                        |
| none                                           | `DELETE, INSERT, SELECT, UPDATE` | 4        | `growth_campaigns`                                                                                                                                                                                                                                                                                                                                        |
| none                                           | none                             | 0        | `growth_gmail_connection`, `growth_gmail_connection_audit`, `enquiries`                                                                                                                                                                                                                                                                                   |
| **full DML + TRUNCATE + REFERENCES + TRIGGER** | same                             | **0**    | `growth_communications`, `growth_contacts`, `growth_milestones`, `growth_notes`, `growth_onboarding_checklist`, `growth_opportunities`, `growth_project_tasks`, `growth_projects`, `growth_proposal_revisions`, `growth_proposals`, `growth_prospect_tags`, `growth_retention_reviews`, `growth_tags`, `site_analytics_events`, `site_analytics_sessions` |

15 of 28 relations grant **every privilege, including `TRUNCATE`, to `anon`** — the
role whose key is published in the browser bundle. Every one of them has RLS enabled
and **zero policies**, so row reads and writes are denied by RLS. `TRUNCATE`,
`REFERENCES` and `TRIGGER` are **not** filtered by RLS, so on those 15 tables the
grant is the only control, and there is none.

This is Supabase's per-role default privilege, not something the application asked
for. `revoke all ... from public` does not remove it, which is why the existing
migrations read as hardening while the grants survived.

## Discrepancy: `enquiries`

`enquiries` is the one relation in production where `anon` holds nothing. It is
also the one relation no repository migration creates — it predates this
repository. Its grants were never written down, so its safety is a property of one
project, not of the schema.

Proven, not asserted: applying every migration to a database that carries
Supabase's default privileges leaves exactly one relation exposed, and it is
`enquiries`:

```text
FAIL anon holds no destructive privilege with Supabase default privileges — enquiries
```

Before the fix, on the production-shaped database: 1 relation `TRUNCATE`able by
`anon`, 1 `DELETE`able. After adding `enquiries` to
`20261201000009_anon_privilege_hardening.sql`: none.

## Views

`growth_campaign_attribution` is the only view. In production `anon` and
`authenticated` hold full DML on it, which would matter if it were a normal view:
a non-invoker view runs with the owner's rights, so a grant on the view is a grant
to the data behind it. It is declared `security_invoker=true`, so a query as `anon`
is evaluated against `anon`'s own privileges on `enquiries` — and `anon` has none,
so it fails with `42501` rather than returning rows. The privilege is noise, not a
leak.

That is a property worth testing, not assuming, so `npm run test:migrations` now
asserts that no view grants anon anything unless it is security-invoker. It passes
for the one view. The view's grants are still removed by
`20261201000001_attribution_view_service_role.sql`, which is additive and does not
depend on the December schema work.

## Repository: 34 relations, clean install

| Check                                      | Result  |
| ------------------------------------------ | ------- |
| `anon` table grants in `public`            | 0 of 34 |
| `anon` DML on any relation                 | 0 of 34 |
| `anon` `TRUNCATE` on any relation          | 0 of 34 |
| `authenticated` `TRUNCATE` on any relation | 0 of 34 |
| Relations `TRUNCATE`able by a client role  | 0       |
| Relations with RLS disabled                | 0 of 34 |

Full machine-readable matrix, regenerated on every `npm run test:migrations`:
[`grant-matrix.json`](./grant-matrix.json).

## What the migration now does

`20261201000009_anon_privilege_hardening.sql` enumerates the relations it
hardens, which is why `enquiries` slipped through. Two changes:

1. `enquiries` is added to the server-only list. The application already treats it
   as service-role-only (`lib/enquiry-store`), so this removes no working access.
2. The transaction ends with a self-check that raises and **aborts the commit** if
   any relation in `public` still lets `anon` `TRUNCATE`, `DELETE`, `REFERENCES` or
   `TRIGGER`. An enumeration can go stale as tables are added; this cannot, because
   the failure is the migration refusing to apply rather than a reviewer noticing.

## Honest limits

- **Nothing has been applied to production.** The migration is still marked
  `PROPOSED — NOT APPLIED`, there is no backup, and the standing instruction is not
  to perform irreversible production operations without a verified recovery path.
  This document records the state and proves the fix on disposable databases.
- The production inventory is from the catalog as an administrative role. It shows
  what is granted; it does not show what a request with the published anon key can
  achieve against the live API, which is the next thing to verify once a backup
  exists.
- The disposable database is PGlite, not a second Supabase project. The default
  privileges are reproduced exactly (`alter default privileges in schema public
grant all on tables to anon, authenticated, service_role`), which is the only
  Supabase-specific mechanism at issue here.
