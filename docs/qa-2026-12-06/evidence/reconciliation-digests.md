# Catalog digest evidence — production vs repository replay

Both sides produced with `scripts/db/catalog-restricted-digest.sql`
(restricted to the 29 relations / 15 functions the 17 production migrations
should produce). Production queried read-only via the Supabase connector on
2026-12-06; replay is a disposable PostgreSQL 16.2 cluster with the synthetic
fixture and the **12 repository migrations that correspond to production
history** (`20261123000000` … `20261130000001`, plus the `supabase/*.sql`
bootstrap).

## Corrected result — all eight categories identical

| Category     | Objects | Production                       | Repository replay                | Verdict   |
| ------------ | ------- | -------------------------------- | -------------------------------- | --------- |
| column       | 250     | 9a1a5d832948781aed1ed59719d3ba0b | 9a1a5d832948781aed1ed59719d3ba0b | identical |
| constraint   | 179     | e3f1ff930ffb77bc9cb132f13a0f25ad | e3f1ff930ffb77bc9cb132f13a0f25ad | identical |
| function     | 15      | 7b8a7077f274ad7e382960ec2814bb30 | 7b8a7077f274ad7e382960ec2814bb30 | identical |
| function_acl | 15      | 0cabc6df51b7887364af8da990500ab3 | 0cabc6df51b7887364af8da990500ab3 | identical |
| index        | 67      | 050b5f777171bb4e5555a4aefdd9b4a8 | 050b5f777171bb4e5555a4aefdd9b4a8 | identical |
| policy       | 15      | 0715ca70b382a7f3bcce8b58f04f535e | 0715ca70b382a7f3bcce8b58f04f535e | identical |
| table        | 29      | 382d94847b0a4b7718c17d4a70e6ec1a | 382d94847b0a4b7718c17d4a70e6ec1a | identical |
| trigger      | 5       | 3eb7810913039481df5ea36c0d762f70 | 3eb7810913039481df5ea36c0d762f70 | identical |

## Superseded table (kept so the earlier claims are not silently rewritten)

The previous version of this file reported the following. Every "difference" in
it was an artefact of my own measurement, not a repository defect.

| Category     | Production (as reported)              | Replay (as reported)                 | Why it was wrong                                                                                                 |
| ------------ | ------------------------------------- | ------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| function     | 15 / 8566b723920847313d42686d91d7a332 | 8 / 23fd61bb49f6d829bc0420564c9a2aa9 | `prod_functions` hard-coded **unnamed** signatures; production declares parameter names. Join matched nothing.   |
| function_acl | —                                     | 8 / b39bb6b55c1d88810c575111fdf6afe2 | Same bug, plus the fixture did not reproduce Supabase default privileges, so ACLs were empty on the replay side. |
| column       | 250 / 9a1a5d83…                       | 253 / 5a884b1c…                      | "First 14 files" baseline pulled in `20261201000001/2`, which add three `growth_tasks` columns.                  |
| constraint   | 179 / e3f1ff93…                       | 181 / 43cdf8a9…                      | Same wrong baseline.                                                                                             |
| table        | 29 / 382d9484…                        | 29 / c0156092…                       | Same wrong baseline (three extra December tables).                                                               |

All the "extra" differences were previously attributed to the `enquiries`
fixture shape. They were not: `enquiries` is 8 columns and 9 constraints in both
catalogs. The differences came from the wrong migration baseline.

## Reproduction

```bash
# production side (read-only):
psql "$PROD_READONLY_URL" -At -F $'\t' -f scripts/db/catalog-restricted-digest.sql

# disposable replay side (12 migrations in production history):
initdb -D /tmp/pg -U postgres --auth=trust
pg_ctl -D /tmp/pg -o "-p 5699" -l /tmp/pg.log -w start
createdb -h 127.0.0.1 -p 5699 -U postgres replay
psql -h 127.0.0.1 -p 5699 -U postgres -d replay -f scripts/backup/test/local-pg-fixture.sql
for f in supabase/*.sql; do psql -h 127.0.0.1 -p 5699 -U postgres -q -d replay -f "$f"; done
for f in 20261123000000_growthos_foundation 20261123010000_growthos_intelligence \
         20261123020000_growthos_csv_import 20261123030000_growthos_function_privileges \
         20261123040000_growthos_restrict_service_role 20261123050000_growthos_delete_prospect \
         20261128090000_growthos_campaigns 20261128164319_growthos_gmail_connection \
         20261128182200_growthos_hunter_discovery_limiter 20261128184655_growthos_hunter_contacts \
         20261130000000_site_analytics 20261130000001_growthos_lifecycle; do
  psql -h 127.0.0.1 -p 5699 -U postgres -q -v ON_ERROR_STOP=1 -d replay \
    -f "supabase/migrations/$f.sql"
done
psql -h 127.0.0.1 -p 5699 -U postgres -At -F $'\t' -d replay \
  -f scripts/db/catalog-restricted-digest.sql
```

Analysis: `deliverables/13-object-level-reconciliation-2026-12-06.md`.
Migration-history risk: `deliverables/15-migration-history-version-mismatch-2026-12-06.md`.
