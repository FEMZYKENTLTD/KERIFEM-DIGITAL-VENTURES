# Production security baseline (read-only) — 2026-12-08

Project `enhvqlqsuulfjyvmqxxv` ("Kerifem Enquiries", eu-west-1, PostgreSQL 17.12,
`ACTIVE_HEALTHY`). Captured with `SELECT` only against `pg_proc`,
`information_schema.role_table_grants`, `pg_class`, `pg_policy`,
`storage.buckets`/`objects`.

**Purpose:** this is the "before" snapshot a future migration must be verified
against. Nothing was written. Re-run the queries below and diff the result to
prove remediation rather than assert it.

## Database size and content

| Measure                 | Value |
| ----------------------- | ----- |
| Database size           | 14 MB |
| Public tables           | 29    |
| `public.enquiries` rows | 4     |
| `site_analytics_events` | 229   |
| Storage buckets         | **0** |
| Storage objects         | **0** |

The project holds no Storage objects at all, which simplifies rollout: there is no
file data to reconcile, and the `document_management` migration's bucket creation
has nothing to collide with.

## Function privileges (15 functions in `public`)

| Function                             | SECURITY DEFINER | `search_path` | EXECUTE grantees                                    |
| ------------------------------------ | ---------------- | ------------- | --------------------------------------------------- |
| `purge_site_analytics(interval)`     | **yes**          | **`public`**  | postgres, **anon**, **authenticated**, service_role |
| `growth_begin_discovery()`           | yes              | `""`          | postgres, authenticated                             |
| `growth_begin_hunter_contacts(uuid)` | yes              | `""`          | postgres, authenticated                             |
| `growth_begin_match(uuid, text)`     | yes              | `""`          | postgres, authenticated                             |
| `growth_connect_gmail(text)`         | yes              | `""`          | postgres, authenticated                             |
| `growth_delete_prospect(uuid)`       | yes              | `""`          | postgres, authenticated                             |
| `growth_disconnect_gmail()`          | yes              | `""`          | postgres, authenticated                             |
| `growth_finish_match(...)`           | yes              | `""`          | postgres, authenticated                             |
| `growth_gmail_status()`              | yes              | `""`          | postgres, authenticated                             |
| `growth_import_prospects(jsonb)`     | yes              | `""`          | postgres, authenticated                             |
| `growth_is_owner()`                  | yes              | `""`          | postgres, authenticated                             |
| `growth_log_intelligence()`          | yes              | `""`          | postgres only                                       |
| `growth_log_prospect()`              | yes              | `""`          | postgres only                                       |
| `growth_touch_prospect()`            | no               | `""`          | postgres only                                       |
| `enquiry_metrics()`                  | no               | `""`          | postgres, service_role                              |

**`purge_site_analytics` is the only function with a client-facing grant it should
not have, and the only one whose `search_path` is not pinned to `""`.** Every
other definer function is already correctly hardened, which is why the single
offending function stands out rather than being part of a pattern.

### Correction to the earlier write-up

`deliverables/16-…` says the function "does not `SET search_path`". That is wrong:
it sets `search_path=public`. The distinction matters — `public` is the
hijack-prone value because a caller who can create objects there can shadow the
referenced relation, whereas `""` forces fully-qualified names. The finding stands
(it must become `""`), but the reason is different from what was written, and the
earlier statement is corrected here rather than quietly amended.

## Table privileges

42 grant rows: 16 relations to `anon` (full DML + TRUNCATE), 26 to
`authenticated`. Full matrix in `deliverables/16-…` §3.

## What a remediation run must produce

1. `has_function_privilege('anon','public.purge_site_analytics(interval)','execute')` = **false**
2. `pg_proc.proconfig` for that function = **`search_path=""`**
3. `information_schema.role_table_grants` for `anon` in `public` = **0 rows**
4. `authenticated` retains SELECT/INSERT/UPDATE on the lifecycle tables
5. `service_role` retains its current grants unchanged
6. RLS still enabled on every relation that has it now
7. `auth.users` row count unchanged (no user data touched)

Assertions 1–3 are exactly what `npm run test:migrations` checks on a fresh
database, so the same query set works before and after.
