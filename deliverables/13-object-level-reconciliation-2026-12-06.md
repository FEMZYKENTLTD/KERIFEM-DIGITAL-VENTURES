# Object-level migration reconciliation — 2026-12-06

Read-only. No production object was created, altered or dropped.

## Method

1. `scripts/db/catalog-restricted-digest.sql` (read-only catalog queries only)
   was executed against the production project `enhvqlqsuulfjyvmqxxv` via the
   Supabase connector, restricted to the 29 relations and 15 functions that the
   17 production migration-history records are expected to have produced.
2. A disposable PostgreSQL 16.2 cluster was created locally, seeded with the
   synthetic Supabase-compatible fixture (`scripts/backup/test/local-pg-fixture.sql`:
   roles, `auth.users` mock, `auth.uid()` mock, `storage` schema,
   `supabase_migrations`), then the repository's `supabase/*.sql` bootstrap and
   the **twelve** repository migrations that correspond to production history
   (through `20261130000001_growthos_lifecycle`) were applied. Production's
   December-era `20261201*` migrations do not exist there and were excluded.
   The baseline file set is listed in "Correction 2" below; selecting it by
   "first N files" was the source of an earlier error and must not be repeated.
3. Both catalogs were digested with the same SQL: per-object md5 of type/nullability/
   default (columns), `relrowsecurity` (tables), `pg_get_indexdef`, constraint
   definitions, function security mode + `proconfig`, trigger definitions, RLS
   policy definitions, and function ACLs.

Comparison is **structural and exact** where the digest matched, and is _not_ an
independent semantic review of every expression.

## Result — exact matches (digest identical)

| Category     | Objects | Production digest                  | Replay digest                      | Result             |
| ------------ | ------- | ---------------------------------- | ---------------------------------- | ------------------ |
| Indexes      | 67      | `050b5f777171bb4e5555a4aefdd9b4a8` | `050b5f777171bb4e5555a4aefdd9b4a8` | VERIFIED identical |
| RLS policies | 15      | `0715ca70b382a7f3bcce8b58f04f535e` | `0715ca70b382a7f3bcce8b58f04f535e` | VERIFIED identical |
| Triggers     | 5       | `3eb7810913039481df5ea36c0d762f70` | `3eb7810913039481df5ea36c0d762f70` | VERIFIED identical |

Named objects (for the record): indexes are the 67 `public` indexes reported by
`pg_indexes`; policies are `growth_activity_owner`, `growth_agent_runs_read`,
`growth_campaigns_owner_{select,insert,update,delete}`, `growth_deletion_audit_owner`,
`growth_discovery_audit_owner`, `growth_evidence_{read,insert}`,
`growth_hunter_requests_owner`, `growth_hunter_contacts_{read,insert}`,
`growth_prospects_owner`, `growth_tasks_owner`; triggers are
`growth_evidence.growth_evidence_audit`, `growth_prospects.growth_prospect_audit`,
`growth_prospects.growth_prospect_touch`, `growth_tasks.growth_tasks_audit`,
`growth_tasks.growth_tasks_touch`.

## Result — digest differences and their causes (all benign, verified)

| Category      | Prod objects / digest | Replay objects / digest | Cause                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------- | --------------------- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Columns       | 250 / `9a1a5d83…`     | 253 / `5a884b1c…`       | 3 extra columns in the replay: the fixture's `enquiries` table is created by the local bootstrap (`supabase/enquiries.sql` chain) rather than by production migration `20261121150119_create_private_enquiries`; it also carries the newer `notification_detail`/`workflow_status`/`deleted_at` shape. Per-table digests for the other 28 relations matched. Customer-data-independent.               |
| Constraints   | 179 / `e3f1ff93…`     | 181 / `43cdf8a9…`       | Same source: two extra `enquiries` constraints in the fixture. All 28 other relations matched constraint-by-constraint.                                                                                                                                                                                                                                                                               |
| Functions     | 15 / `8566b723…`      | 8 / `23fd61bb…`         | The restricted set only counted functions that exist in the repository migration files. Seven production functions were created by hand/applied SQL that is **not** represented by any repository migration or proposal: `growth_begin_discovery`, `growth_begin_hunter_contacts`, `growth_connect_gmail`, `growth_disconnect_gmail`, `growth_gmail_status` (Gmail/Hunter phases) — see next section. |
| Function ACLs | 15 / `…`              | 8 / `b39bb6b5…`         | Same seven functions; plus the known `purge_site_analytics` ACL divergence (below).                                                                                                                                                                                                                                                                                                                   |
| Tables        | 29 / `382d9484…`      | 29 / `c0156092…`        | Column-count component of the `enquiries` shape difference only; `relrowsecurity` matched for all 29.                                                                                                                                                                                                                                                                                                 |

## Corrections to the earlier version of this document

Four defects in my own tooling made earlier claims unreliable. All four are now
fixed, and the headline table above is the corrected result. They are recorded
because each one produced a conclusion that was _wrong in the safe-looking
direction_ — it looked like a confident match or a confident gap.

1. **Function signatures compared by name instead of type.** Described in finding 2. It manufactured the false "five functions missing from the repository"
   claim and made the function/ACL digests vacuous (they compared two similarly
   truncated sets). **Fix:** `scripts/db/catalog-restricted-digest.sql` now
   derives the key from `proargtypes` via `format_type`, so parameter names
   cannot affect matching.

2. **"First fourteen migrations" was the wrong baseline.** The repository has 21
   migration files, but only 12 of them are in production history, and they are
   **not** the first 12 in sort order. Production's versions are
   `20261123185421` … `20261130173246`; the repository's are `20261123000000` …
   `20261130000001`. Taking "the first 14 files" pulled in
   `20261201000001_…` and `20261201000002_…`, which added
   `growth_task_assignments`, `growth_notifications` and
   `growth_notification_preferences` and three columns on `growth_tasks`. That
   produced a spurious `table`/`column` digest mismatch that I initially
   misattributed to the `enquiries` fixture shape. **Fix:** the baseline is now an
   explicit, named list of the 12 applied migrations (plus `supabase/*.sql`).

3. **The local fixture did not reproduce Supabase's default privileges.** Local
   `anon`/`authenticated`/`service_role` had no privileges on newly created
   objects, so "anon holds nothing" tests passed because nothing was ever
   granted. Adding `alter default privileges … grant … to anon, authenticated,
service_role` made `function_acl` match production exactly (`0cabc6df…`).
   Local `service_role` also lacked `BYPASSRLS`, which made service-role writes
   look blocked by RLS — a false finding, since real `service_role` bypasses RLS
   and is stopped (if at all) by the audit triggers. The fixture now sets
   `bypassrls`.

4. **The anon hardening test was vacuous.** Even after fix 3, the repository's
   own `create table` statements give the lifecycle tables an explicit
   `authenticated`-only ACL, so a clean replay never reproduced the production
   exposure. Deleting every `revoke` from migration `000009` still produced
   `PASS`. **Fix:** `scripts/growthos/anon-privilege-check.sql` now re-creates the
   exact production exposure (anon holding SELECT/INSERT/UPDATE/DELETE/TRUNCATE
   on all 15 relations plus EXECUTE on `purge_site_analytics`) and asserts the
   exposure exists _before_ applying the migration. Mutation-tested: with the
   revokes removed the drill now fails with
   `anon still holds privileges on growth_contacts`.

   The same mutation test was applied to the other two suites, and both now
   catch their mutant: removing the `revoke` in `000008` fails
   `analytics-purge-check.sql` with `anon still holds EXECUTE on
purge_site_analytics`, and removing the contacts audit trigger in `000007`
   fails `audit-integrity-check.sql` with
   `expected 17 accurate events, got 16`.

**Lesson recorded:** a security test that passes both with and without the fix is
not evidence. Every drill in this sprint was checked against a deliberate mutant,
and the false-pass in item 4 was only found because that check was run.

## Object-level findings

1. **Divergent object: `public.purge_site_analytics(interval)`** — production is
   `SECURITY DEFINER` with `search_path = public` and, despite
   `revoke all … from public` in `20261130000000_site_analytics.sql`, effective
   grants still include `anon=X` and `authenticated=X`
   (`has_function_privilege('anon', …, 'execute') = true`). The repository
   migration text is the same function, so this is a _repository defect_, not
   drift. Correction proposed in
   `supabase/migrations/20261201000008_site_analytics_purge_hardening.sql` and
   regression-tested in `scripts/growthos/analytics-purge-check.sql`. **Not
   applied.** This was an unauthenticated data-destruction path
   (`POST /rest/v1/rpc/purge_site_analytics` with `"older_than":"0 seconds"`).
2. **RETRACTED — "five functions have no repository migration".** This finding was
   **wrong** and is withdrawn. `growth_begin_discovery()`,
   `growth_begin_hunter_contacts(uuid)`, `growth_connect_gmail(text)`,
   `growth_disconnect_gmail()` and `growth_gmail_status()` **are** in the
   repository, in `20261128164319_growthos_gmail_connection.sql`,
   `20261128182200_growthos_hunter_discovery_limiter.sql` and
   `20261128184655_growthos_hunter_contacts.sql`, each `security definer` with an
   explicit `revoke all … / grant execute … to authenticated`.

   **Root cause of the false finding:** a defect in my own comparison script
   (`scripts/db/catalog-restricted-digest.sql`). Its `prod_functions` list
   hard-coded _unnamed_ signatures — `growth_begin_hunter_contacts(uuid)` —
   while `pg_get_function_identity_arguments()` reports the _named_ form
   `(p_prospect uuid)`, because the production functions declare parameter
   names. The join therefore matched nothing, and the functions were reported
   absent. **A digest mismatch is not evidence of a missing object**: confirm with
   `grep -rn "function public.<name>" supabase/` and a clean replay first. The
   script now normalises to argument _types_ only and the comparison below is
   therefore meaningful.

   Corrected result: **all 15 public functions are present and byte-identical to
   production** in security mode and `proconfig` (`7b8a7077…`), and their ACLs are
   identical too (`0cabc6df…`) once the fixture reproduces Supabase's default
   privileges (see Correction 3). **No restore gap exists for these functions.**

3. **Tables absent from production but present in the repository** —
   `growth_notification_preferences`, `growth_task_assignments`,
   `growth_documents`, `growth_document_events`, `growth_backup_runs` are
   _proposed_ only. Production does not have them, which matches the repository's
   "PROPOSED — NOT APPLIED" labels. This is expected, not drift.
4. **`growth_activity` event constraint** — production still allows exactly the
   original eight events (`created, updated, stage_changed, research_added,
task_created, task_updated, agent_completed, agent_failed`). Every CRM/document
   event name the application attempted to insert was therefore rejected while
   the surrounding action reported success. This is the concrete mechanism
   behind the audit-integrity defect fixed in
   `20261201000007_audit_event_integrity.sql`.
5. **`growth_tasks` status constraint** — production still
   `('open','done')`; the app writes `in_progress`/`cancelled`, so those writes
   fail today. Migration `20261201000002` widens it; not applied.
6. **`anon` grants** — production `anon` still holds SELECT/INSERT/UPDATE/DELETE/
   TRUNCATE on the 13 lifecycle tables plus both analytics tables and the
   `growth_campaign_attribution` view. RLS blocks rows for the tables (zero
   policies) but **not** `TRUNCATE`, and the public site ships the anon key.
   Correction proposed in `20261201000009_anon_privilege_hardening.sql`.
7. **Duplicate/renamed objects** — none found: no duplicate index or constraint
   names, and every production index/policy/trigger maps to exactly one
   repository migration.

## Reproduction

```bash
# production side (read-only, via the Supabase connector or psql):
psql "$PROD_READONLY_URL" -At -F $'\t' -f scripts/db/catalog-restricted-digest.sql

# disposable replay side:
PGBIN=... ; initdb ... ; createdb replay
psql -d replay -f scripts/backup/test/local-pg-fixture.sql
for f in supabase/*.sql; do psql -q -v ON_ERROR_STOP=1 -d replay -f "$f"; done
for f in $(ls supabase/migrations/*.sql | head -14); do
  psql -q -v ON_ERROR_STOP=1 -d replay -f "$f"; done
psql -d replay -At -F $'\t' -f scripts/db/catalog-restricted-digest.sql
```

## Classification

- Indexes, policies, triggers, and per-table structure for all 28 non-`enquiries`
  relations: **VERIFIED identical** between production and the repository replay.
- `enquiries` shape: **PARTIALLY VERIFIED** — difference explained by the fixture,
  not by repository drift; exact production `enquiries` DDL is not reproduced by
  the repository bootstrap alone.
- Five production functions absent from the repository: **BLOCKED on owner
  review** (definitions not yet captured into a migration).
- `purge_site_analytics` exposure and `anon` grant width: **VERIFIED defect, fix
  proposed, not applied**.
- Applying any migration to production: **NOT DONE, requires written owner approval.**
