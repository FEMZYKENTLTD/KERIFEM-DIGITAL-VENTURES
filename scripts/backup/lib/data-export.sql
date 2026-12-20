-- Data export generator for the logical backup path.
--
-- WHAT WAS WRONG
-- --------------
-- The previous version of this file named exactly one table:
--
--   'tables', json_build_object('public.enquiries', (select json_agg(...) from ... ))
--
-- A logical backup built from it rebuilt every table's STRUCTURE and restored the rows of
-- one table. On a replica seeded to production volume that was 318 of 322 rows missing, and
-- `site_analytics_events` — production's largest table — was entirely absent.
--
-- It had gone unnoticed because the restore verifier compared the restore against the
-- bundle's own manifest, which was derived from the same one-table export. A manifest cannot
-- detect a table it was never told about.
--
-- WHAT THIS IS NOW
-- ----------------
-- A GENERATOR, not a data statement. It reads `pg_catalog` and emits, for every table in
-- `public`, one ready-to-run SQL statement that extracts that table's complete rows as a JSON
-- array. `scripts/backup/lib/export-runner.mjs` runs the output and assembles the `tables`
-- map a bundle needs.
--
-- Why a generator rather than one clever static statement: producing typed JSON for all
-- tables in a single statement requires either dynamic SQL or `query_to_xml`, which returns
-- everything as text and loses the type fidelity `to_jsonb` gives us. Emitting one statement
-- per table from the catalog is exact and complete by construction, and needs no privilege
-- beyond the read the export already performs.
--
-- ORDER: every column is named in the `order by`, so the export is deterministic and a
-- row-for-row diff between two exports is meaningful.
--
-- RELATION SCOPE: only ordinary tables are emitted. The independent catalog inventory marks
-- partitioned tables, foreign tables and materialized views, and bundle validation refuses
-- those until the replay path can recreate them faithfully. In particular, a partition child
-- is never silently mistaken for an ordinary table export.
--
-- LIMIT: 100000 rows per table. A guard against an unbounded read, reported when hit so a
-- truncated table is visible rather than silent.
--
-- Restoring these rows needs more than this file: see replay.mjs for the trigger suspension,
-- dependency ordering and identity-column handling that a restore actually requires.
select
  format('public.%I', c.relname) as table_name,
  c.relname as bare_name,
  format(
    'select %L::text as table_name, coalesce(json_agg(t order by %s), ''[]''::json) as rows from (select * from public.%I order by %s limit 100000) t',
    'public.' || c.relname,
    -- Inside the aggregate the alias `t` is in scope; inside the subquery's own ORDER BY it is
    -- not (the subquery is only NAMED t after its body). Using `t.%I` for both fails with
    -- "missing FROM-clause entry for table t" — which is how this was found.
    (
      select string_agg(format('t.%I', a.attname), ', ' order by a.attnum)
        from pg_attribute a
       where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
    ),
    c.relname,
    (
      select string_agg(format('%I', a.attname), ', ' order by a.attnum)
        from pg_attribute a
       where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
    )
  ) as export_sql
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relkind = 'r'
  and not c.relispartition
order by c.relname;
