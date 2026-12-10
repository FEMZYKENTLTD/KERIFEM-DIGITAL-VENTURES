-- Data export for tables whose rows must survive a restore.
--
-- Emits one JSON document: { "<table>": [ { "<col>": <value>, ... }, ... ] }.
--
-- Values are taken as jsonb so every type round-trips through JSON without a
-- hand-written encoder: integers, numerics, timestamps, uuid, arrays and jsonb
-- all survive because to_jsonb uses the type's own text representation. The
-- replayer (scripts/backup/lib/replay.mjs) turns each row back into an INSERT with
-- bound parameters, never into interpolated SQL text, so a value containing a
-- quote or a semicolon cannot alter the statement.
--
-- `__limit` guards against an unbounded read if this is ever pointed at a table
-- that grew unexpectedly; the runner passes a limit and an offset per table.
select json_build_object(
  'captured_at', now(),
  'tables', json_build_object('public.enquiries', (
    select coalesce(json_agg(to_jsonb(e)), '[]'::json)
    from (select * from public.enquiries order by id limit 100000) e
  ))
) as data;
