# D1 applied-migration verification — 2026-12-06

## Scope

The un-applied Design B migration `supabase/migrations/20261220130436_20261206000000_growthos_c1_actor_kind.sql`
was applied twice to a disposable **local Supabase-shaped PostgreSQL 17.12** cluster. The test
uses repository migrations and local fixtures for `auth.users`, `auth.uid()`, Storage, and Supabase
roles. D1 ran as a non-superuser `CREATEROLE`/`BYPASSRLS` migration owner, not the bootstrap
superuser.

This is not a hosted Supabase project and does not establish production readiness. The local cluster
was discarded on exit. No production migration, DDL/DML, grant, credential change, backup, or
remote-project operation occurred. `growth_maintenance` was given a passwordless local trust login
only inside that disposable cluster to exercise RLS; no credential was generated or retained.

## Result

Command:

```sh
PGBIN=/path/to/postgres-17/bin npm run test:c1:applied-migration
```

**40 passed, 0 failed.** The assertions cover:

- All 23 pre-D1 repository migrations apply on PostgreSQL 17.12; D1 applies and reruns as the same
  non-superuser migration owner.
- `growth_maintenance` role attributes, role memberships, scoped grants, and the `service_role`
  boundary (including zero direct table/column grants on all four C1 tables).
- Human-user attribution for prospect writes and task assignment; system/null attribution for
  maintenance prospect/evidence/task writes, task updates and assignment, including a forged JWT
  claim and the `SET ROLE growth_maintenance` path.
- RLS and grants: maintenance reads only the three `id` columns; cannot read payloads, `auth`, or
  `growth_activity`; cannot write the audit ledger; cannot change C1 primary keys or set/rewrite
  evidence/task `created_by`.
- All six C1 audit/touch/assignment triggers remain enabled.
- Actor-shape checks, deferred `NO ACTION` actor FK behavior, and preservation of historical user
  identity on `auth.users` deletion.

Other repository verification recorded at the time of this local test:

- `npm run test:migrations`: **24 migrations**, 0 failures; 14/24 rerunnable.
- `npm run test:authorization-register`: **6/6**.
- `npm run format:check`: passed.
- `git diff --check`: passed.
- Local pre-remediation reproduction: `c1-correction.mjs`, **9/9**.
- Design A/B comparison: `c1-designs.mjs`, exit 0; Design B explicitly records `actor_kind` and
  retains the deferred `NO ACTION` FK.

## Boundary

This file records the local test result at its original capture point. The local verification proves
the migration's tested behavior on a disposable local PostgreSQL 17.12 fixture; by itself it did not
apply D1 to production, authorize D1/D8, provision D2 credentials, perform D3's hosted Supabase
backup/restore drill, or close any production action. A later owner instruction recorded 2026-12-06 authorized D1 and D8 only. Earlier successful
production `create_migration` records and post-run catalog checks support application; the current
ledger confirms row presence but has no `applied_at` timestamp, so exact execution chronology
remains unverified. The same decision record left D2–D7 unauthorized; no later authorization is
identified in the reviewed records. See `docs/production-migration-execution-2026-12-06.md` for the
separate evidence stages. Local verification remains distinct from owner authorization and from
production execution.
