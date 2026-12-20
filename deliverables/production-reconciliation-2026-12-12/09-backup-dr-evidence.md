# 09 — Backup & DR: isolated restore evidence and remaining production gates

**Updated:** 2026-12-06 (active PR branch verification)

**Scope:** Synthetic, isolated test databases only. **No production backup was taken, no production data was transferred, and no production migration or deployment was performed.**

This report distinguishes tested restore mechanics from production recovery evidence. A passing isolated drill is not proof that a production backup exists or that production can be recovered within a stated RPO/RTO.

---

## 1. Current isolated evidence

The logical export is now generated from the catalog rather than naming a single table. `scripts/backup/lib/data-export.sql` emits one row-export query per ordinary table in `public`; the runner assembles those results into the data bundle. The capture also records an independent catalog inventory. Restore comparison checks that inventory against both the source dump and the restored capture, and fails on unknown sequence state or unapplied structure.

The export still has explicit boundaries: it is not a `pg_dump` replacement, does not include `auth` credentials, physical/WAL state, cluster roles/passwords, or Storage object bytes, and applies a 100,000-row-per-table cap which must be surfaced if reached. Partitioned tables, foreign tables and materialized views are counted by the catalog inventory and refused before replay until their restore semantics are implemented.

The tests use PGlite's embedded PostgreSQL. The native `pg_dump`/`pg_restore` integration job was not run in this sandbox because the required PostgreSQL server binaries are not installed; this is a remaining validation boundary, not a production error.

### Five-iteration isolated drill

Command:

```bash
node scripts/backup/dr-drill.mjs --iterations 5 --json
```

Result on this branch: **PASS**, all five iterations verified.

| Measure                               |    p50 |    p95 |
| ------------------------------------- | -----: | -----: |
| Capture                               |  83 ms | 137 ms |
| Replay (structure + rows + sequences) | 384 ms | 438 ms |
| End-to-end drill                      | 1.92 s | 2.19 s |

The synthetic fixture contained **28 public tables** and **322 rows** (318 synthetic analytics events plus 4 synthetic enquiries). The export covered 28/28 catalog tables; 0 rows were missing; catalog/export table sets matched; no structure statements were skipped. These are fixture values, not a current production census.

Additional current-branch checks:

- `npm run test:logical-completeness` — **18/18**; independently compared the catalog manifest and exported rows, including an inventory mutation check. Its separate fixture contained 28 tables and 326 synthetic rows.
- `npm run test:backup:scenarios` — **16/16**; includes fail-closed coverage for excluded-schema foreign keys, partitioned tables, materialized views and unknown sequence state.
- `npm run test:backup:logical` — **56/56** restore self-checks; the verifier was also mutated and did fail as expected.
- `npm run test:restore-usability` — **43/43**; `npm run test:mutation-b1-b4` — all eight restore-fix mutations were detected.
- `npm run test:backup` — **14/14** backup component checks.
- `npm run test:production-fidelity` — **7/7**; applies pending migrations in a disposable PGlite database and verifies the audit-readiness gates.
- `npm run test:migrations` — all **23** migrations applied on a fresh disposable database; security and readiness checks passed.
- `scripts/growthos/audit-integrity-check.sql` and `document-identity-check.sql` — both passed against a synthetic PGlite production-shaped fixture after the migration set; the audit check also reapplied its migration twice to verify idempotence. Psql-only meta-commands were stripped/resolved for this in-process run, so this is not native-server evidence.

These tests run against disposable databases in this repository's test harness. The 5-iteration timings are not a production RTO and must not be quoted as one. A real recovery is dominated by project provisioning, credential recovery, transfer, and client repointing, none of which was measured.

---

## 2. Correction to the earlier one-table finding

An earlier version of this report described `data-export.sql` as exporting only `public.enquiries`, and recommended replacing that query with a catalog generator. That description is **stale**: the active branch already contains the catalog-driven generator. The current 28-table completeness and DR tests verify that behavior, including rows from `site_analytics_events`.

The historical one-table defect is therefore **resolved in the repository's logical-export code**. It is not evidence that a production backup was taken, nor does it remove the logical export's stated exclusions and row cap.

---

## 3. Restore preconditions and limits

A restore target must provide the required Supabase cluster floor before repository objects are replayed, including the relevant schemas and roles (`auth`, `storage`, `extensions`, `public`, `supabase_migrations`; `postgres`, `anon`, `authenticated`, `service_role`) and referenced `auth.users` identities. The restore must not be pointed at a non-empty production database; destructive wipe options remain for disposable targets only.

The logical bundle deliberately excludes the `auth` schema and credentials under the standing owner decision. A reference from an included table to an object outside the captured scope is not silently certified: the replayer records a failed structure step and the atomic restore aborts. Storage object bytes are outside this logical export; only the available metadata/configuration path is represented.

The logical exporter caps each table at 100,000 rows. The runner records truncation and the independent row manifest must fail if a table's full source count is not represented. Production tables beyond that cap require the `pg_dump` path or an explicitly reviewed alternative.

---

## 4. Production recovery remains unverified / blocked

| Item                                       | Status           | Evidence boundary                                                                 |
| ------------------------------------------ | ---------------- | --------------------------------------------------------------------------------- |
| Production backup artifact exists off-site | **UNVERIFIED**   | No production destination or artifact was inspected in this work.                 |
| Production backup + restore drill          | **BLOCKED**      | Requires separate owner-authorized production backup and scratch-project restore. |
| RPO / schedule                             | **UNVERIFIED**   | A schedule was not observed or tested.                                            |
| PITR availability                          | **UNVERIFIED**   | No production setting was read.                                                   |
| `auth` / credential recovery               | **EXCLUDED**     | Remains outside this logical bundle by the standing owner decision.               |
| Storage object-byte recovery               | **NOT TESTED**   | Logical export does not carry object bytes.                                       |
| Production RTO                             | **NOT MEASURED** | Isolated WASM/Postgres timings do not represent production operations.            |

The latest owner instruction explicitly says D1–D8 remain unauthorized; earlier repository claims of authorization or D7 ratification are superseded. D1 has passed 40/40 checks on a disposable local Supabase-shaped PostgreSQL 17.12 cluster, but that is not authorization or production execution. No production backup, data transfer, migration, deployment, production DDL/DML, credential change, or remote operation has been performed. The project was last observed healthy. D3's hosted Supabase drill and D5's off-site destination setup remain unperformed and unauthorized.

---

## 5. Standing conclusion

- Isolated restore of the supported schema and synthetic rows: **VERIFIED IN TEST**, including full table/row coverage for the current fixture.
- Production backup existence and recoverability: **NOT VERIFIED**.
- Production RPO/RTO: **NOT MEASURED**.
- Production changes: **NONE**.

This is isolated restore evidence only. It must not be presented as proof of production recovery or an achieved production RTO.
