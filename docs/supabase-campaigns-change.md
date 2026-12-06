# Supabase change record — `growthos_campaigns` migration (2026-11-28)

Exact answer to: what was changed, where, and how to undo it.

## Project and environment

- Supabase project **"Kerifem Enquiries"**, ref `enhvqlqsuulfjyvmqxxv`, eu-west-1, Postgres 17.12,
  organisation `updshbxraopgnesmnwzv` ("Kerifem Enquiries" is both enquiry storage and GrowthOS).
- **This is the production database.** It holds the live `enquiries` table (4 rows at the time of
  writing) and all GrowthOS tables. There is no separate staging project; changes apply to live.
- Applied at 2026-11-28 via the Supabase connector (`create_migration`, name `growthos_campaigns`,
  recorded as version `20261128194439`). Canonical SQL also committed in-repo at
  `supabase/migrations/20261128090000_growthos_campaigns.sql`.

## What it does (complete SQL semantics)

Creates ONE new table `public.growth_campaigns` with owner-checked constraints (uuid pk,
unique slug pattern `^[a-z0-9][a-z0-9-]{1,60}[a-z0-9]$`, bounded text fields, status enum
`draft|live|paused|completed|archived`, start/end dates). Adds indexes
`growth_campaigns_status_idx`, `growth_campaigns_service_idx`. Enables RLS. Revokes all from
`public`, `anon`, `authenticated`, `service_role`; then creates 4 policies for `authenticated`
to the `growth_is_owner()` principal only (select/insert/update/delete), and grants
select/insert/update/delete on the table to `authenticated`. **No function, trigger, view,
policy, role, grant, or existing table was altered or dropped.**

## Verification performed after apply (read-only)

- RLS on `growth_campaigns`: `true`
- Policies present: select/insert/update/delete, role `{authenticated}` (4/4)
- Indexes present: pkey, slug unique, status, service (4/4)
- Core functions intact: `growth_is_owner`, `growth_log_prospect`, `growth_delete_prospect`,
  `growth_import_prospects` all present
- Data untouched: `growth_prospects` = 0 rows, `enquiries` = 4 rows (pre-existing)

## Backup status — honest answer

No manual backup/dump was taken before applying. The apply was additive-only (new table, nothing
existing modified), and the table is empty as of writing, so rollback has no data-loss cost today.
**This does not establish a verified backup procedure.** For any further production change, the
owner should first confirm the project's scheduled-backup availability in the Supabase dashboard
(or take a manual dump), and I will not apply further production migrations without explicit
approval.

## Rollback

```sql
drop table public.growth_campaigns;  -- removes table, policies, indexes; nothing references it
```

If rows have been added by then, export them first (`select * from public.growth_campaigns`).
The in-repo migration file allows exact re-creation.

## Preserved guarantees

- Existing application behaviour unchanged (nothing in the app read this table before the
  campaigns module was merged via PR #32, which itself only reads it server-side behind
  `requireOwner()`).
- `service_role` retains no access to the new table; owner access flows through
  `growth_is_owner()` exactly like existing GrowthOS tables.
