# Migration-history reconstruction — local validation record

**Status:** The rehearsed mapping is applied to this repository branch. This is a local repository
change and an offline validation record only. No live Supabase schema, migration ledger, default
branch, production database, or deployment was changed. This record does not authorize a live
migration replay or a ledger repair.

## Canonical migration directory

At the time of this reconstruction record, `supabase/migrations/` contained **28 canonical
history files** matching the archived ledger. The owner-only Ads campaign migration and its
forward credential-pattern repair were later added as pending migrations; the directory now
contains 30 SQL files. The history rehearsal continues to validate only the immutable archived
28-file set, while the current schema contract and production-fidelity pending-migration suite
include both Ads migrations.

| Change                                                             |  Count | Detail                                                                                                |
| ------------------------------------------------------------------ | -----: | ----------------------------------------------------------------------------------------------------- |
| Historical Enquiries migrations restored                           |      5 | Versions `20261121150119`, `20261121174336`, `20261122135550`, `20261123055948`, and `20261123060651` |
| Existing mapped migrations renamed to the archived ledger versions |     20 | SQL statements retained; one provenance comment now cites its canonical creator path                  |
| Existing mapped migrations unchanged                               |      3 | Their filenames already had the mapped version prefixes                                               |
| Consolidated pseudo-baseline removed                               |      1 | `20261121000000_enquiries_baseline.sql`                                                               |
| **Canonical files after mapping**                                  | **28** | Five historical entries plus 23 mapped entries                                                        |

The five Enquiries files preserve the archived statements verbatim. The previous consolidated
pseudo-baseline is not present, so a fresh replay creates `public.enquiries` once and applies its
later columns and indexes through the historical sequence.

## Reproducible local checks

Run the offline history and schema checks with:

```sh
npm run test:migration-history-rehearsal
npm run test:migration-schema-contract
```

The history rehearsal verifies that the archived version/name files remain present and match
normalized-SQL evidence, then applies only that archived 28-file set in order to a disposable
in-memory PGlite database. Newer pending migrations are not part of the historical ledger replay.
The test verifies Enquiries catalog details against the archived capture and confirms a
subsequent DDL statement still applies. It reads the canonical migration directory; it does not
build a temporary candidate or support a `--plan` mode.

The schema-contract test independently replays all current canonical files and compares the
resulting public relation/column names with `scripts/db/migration-schema-contract.json`. The
current contract records **36 public tables with 316 columns**, plus **one view with four
columns**. This is an exact table/column-name check, not a type/default/ACL contract and not a
production catalog capture. It also verifies the 23 literal Supabase relation references found
under `app/` and `lib/` resolve to replayed relations. The test intentionally excludes
Supabase-managed `auth`/`storage` objects and the separately staged manager-access model.

Recorded validation results for the archived 28-file snapshot:

- All 28 archived filenames match the 28 saved version/name pairs.
- All five historical Enquiries migration files match the archived SQL statements verbatim.
- All 23 mapped repository SQL fingerprints match their archived normalized evidence; 21 also
  match the archived stored-body fingerprints. The two documented text differences are Gmail
  statement grouping and a document-event trigger predicate.
- The 28 archived migrations replay in order in PGlite; the Enquiries catalog checks pass.
- That historical replay created 34 public tables/301 columns and the attribution view/4
  columns before the later Ads migration was added.
- A later smoke-test DDL statement succeeds after the reconstructed history.
- The archived reconciliation found 17/17 captured production rows to be exact filename and
  SQL-evidence matches; 11 then-current repository migrations were not present in that snapshot.
  The Ads campaign migration and subsequent credential-pattern repair are also pending, bringing
  the current repo-only pending count to 13.
  This is archived, read-only evidence, not a live query performed by this test.

These results verify local replayability and the recorded schema shape. They do **not** establish
that the archived capture is current, that the live database has this schema, that Supabase
Branching uses the same version matching/replay semantics, or that any production migration run
is safe.

## Evidence and execution limitations

The archive contains evidence timestamped after the date in this report, and other repository
notes record a database-clock/session-date conflict. The tests verify consistency of those saved
artifacts; they do not make the artifacts contemporaneous or independently current.

The five historical Enquiries migrations are unwrapped. Local failure injection identified
partial-state risk for `20261121150119_create_private_enquiries.sql` if statements execute one by
one, and the initial Enquiries `CREATE TABLE` is not rerunnable (`42P07`). Supabase runner-level
transaction and no-replay behavior remain unverified. Do not infer production transaction
semantics from PGlite or local PostgreSQL tests.

The schema contract checks relation and column names only; it does not assert production parity,
field types/defaults, or every provider-managed object. The staged-only manager-access tables are
intentionally not part of the canonical migrations and were not applied. Full CI was not run; the
targeted checks recorded in the working session are not a substitute for a complete CI run.

## Adding future migrations safely

The 28 mapped files are historical migration records, not disposable cleanup artifacts. Do not
delete or rename an applied migration to work around an error, and do not remove its ledger row:
that can make a runner treat already-applied SQL as pending. Put new schema changes in a new
migration, selected against a fresh read-only ledger/version capture; the archived timestamps in
this report are not sufficient to choose a new production version. Update the reviewed schema
contract and the archived-map checks intentionally, then run the fresh-chain replay and all
relevant upgrade tests. A successful local replay alone does not authorize a production retry.

If a live migration fails, stop and capture current read-only ledger/schema evidence and logs
before choosing a repair. Do not delete history, run `migration repair`, or retry until the
provider's execution semantics are confirmed and the exact operation is separately approved.

## Safety boundary

No production migration was retried. No migration ledger row was inserted, edited, or repaired. No
branch was reset, merged, or deployed. PR #53 remains unmerged, and support ticket `SU-608022` was
not changed. Any future live operation requires fresh read-only evidence, provider confirmation
of execution/version-matching behavior, and separate authorization for that exact operation.
