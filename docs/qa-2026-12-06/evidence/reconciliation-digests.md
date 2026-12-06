# Catalog digest evidence — production vs repository replay

Both sides produced with `scripts/db/catalog-restricted-digest.sql`
(restricted to the 29 relations / 15 functions the 17 production migrations
should produce). Production queried read-only via the Supabase connector on
2026-12-06; replay is a disposable PostgreSQL 16.2 cluster with the synthetic
fixture and repository migrations through `20261130173246`.

| Category     | Production                             | Repository replay                      | Verdict                                             |
| ------------ | -------------------------------------- | -------------------------------------- | --------------------------------------------------- |
| index        | 67 / 050b5f777171bb4e5555a4aefdd9b4a8  | 67 / 050b5f777171bb4e5555a4aefdd9b4a8  | identical                                           |
| policy       | 15 / 0715ca70b382a7f3bcce8b58f04f535e  | 15 / 0715ca70b382a7f3bcce8b58f04f535e  | identical                                           |
| trigger      | 5 / 3eb7810913039481df5ea36c0d762f70   | 5 / 3eb7810913039481df5ea36c0d762f70   | identical                                           |
| column       | 250 / 9a1a5d832948781aed1ed59719d3ba0b | 253 / 5a884b1c38d1915d80b8dc13f5f049f2 | 3 extra `enquiries` columns in the fixture          |
| constraint   | 179 / e3f1ff930ffb77bc9cb132f13a0f25ad | 181 / 43cdf8a946f1e090afb2573d5cbfb7d3 | 2 extra `enquiries` constraints in the fixture      |
| function     | 15 / 8566b723920847313d42686d91d7a332  | 8 / 23fd61bb49f6d829bc0420564c9a2aa9   | 7 production functions have no repository migration |
| function_acl | —                                      | 8 / b39bb6b55c1d88810c575111fdf6afe2   | same 7, plus `purge_site_analytics` anon grant      |
| table        | 29 / 382d9484…                         | 29 / c0156092…                         | `enquiries` shape only                              |

Full objects table (per-table digests) captured with
`scripts/db/catalog-table-digest.sql`; production rows were retrieved for all
130 (category, table) groups and matched the replay for every relation except
`enquiries`. Analysis: `deliverables/13-object-level-reconciliation-2026-12-06.md`.
