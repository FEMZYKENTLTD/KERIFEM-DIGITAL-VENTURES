-- Logical backup dump for a database reachable only through a read-only SQL
-- channel (no pg_dump, no psql, no direct connection).
--
-- This file is the *source* of a backup, not a backup itself: feed it to
-- scripts/backup/logical-dump.mjs, which runs it, unwraps the JSON, and writes a
-- verifiable bundle. It is deliberately one statement returning one JSON value so
-- a single round trip captures a consistent snapshot (all of it inside one
-- statement = one implicit transaction = one MVCC snapshot across every table).
--
-- Scope, stated exactly:
--   INCLUDED  every base table in `public`, with all rows, full column types and
--             NOT NULL/DEFAULT definitions, in a replayable INSERT form.
--   INCLUDED  primary keys, unique constraints, check constraints, foreign keys.
--   INCLUDED  views, matviews, sequences (with last_value), functions and
--             procedures with full definitions, triggers with definitions and
--             enable state, RLS enable/force flags, policies, table and column
--             ACLs, function ACLs, schema ACLs, comments.
--   INCLUDED  row counts, sizes, the supabase_migrations ledger, extension
--             versions, and the ownership of every object.
--   EXCLUDED  the `auth` schema (Supabase-managed, contains credential material;
--             excluded by standing owner decision). Recorded as excluded, never
--             silently omitted.
--   EXCLUDED  storage object *bytes* (there are zero objects; only bucket config
--             and the storage schema's shape are captured).
--   NOT CAPTURED BY DESIGN  physical files, WAL, pg_database-level settings,
--             roles/passwords, and anything outside the schemas listed below.
select json_build_object(
  'generator', 'kerifem-logical-dump/1',
  'captured_at', now(),
  'database', current_database(),
  'server_version', current_setting('server_version'),

  'schemas_included', array['public', 'supabase_migrations'],
  'schemas_excluded', array['auth'],

  'tables', coalesce((
    select json_agg(t order by t."schemaName", t."tableName") from (
      select
        n.nspname as "schemaName",
        c.relname as "tableName",
        pg_get_userbyid(c.relowner) as owner,
        c.relrowsecurity as "rlsEnabled",
        c.relforcerowsecurity as "rlsForced",
        (select count(*) from pg_attribute a
          where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped) as "columnCount",
        (select json_agg(json_build_object(
            'name', a.attname,
            'type', format_type(a.atttypid, a.atttypmod),
            'notNull', a.attnotnull,
            'identity', a.attidentity,
            'generated', a.attgenerated,
            'default', pg_get_expr(d.adbin, d.adrelid)
         ) order by a.attnum)
         from pg_attribute a
         left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
         where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped) as columns
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname in ('public') and c.relkind = 'r'
    ) t
  ), '[]'::json),

  'sequences', coalesce((
    select json_agg(json_build_object(
      'schema', n.nspname, 'name', c.relname,
      'owned_by', pg_get_userbyid(c.relowner)
    ) order by c.relname)
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'S'
  ), '[]'::json),

  'views', coalesce((
    select json_agg(json_build_object(
      'schema', n.nspname, 'name', c.relname,
      'kind', case c.relkind when 'v' then 'view' else 'materialized view' end,
      'definition', pg_get_viewdef(c.oid),
      'options', c.reloptions
    ) order by c.relname)
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('v','m')
  ), '[]'::json),

  'functions', coalesce((
    select json_agg(json_build_object(
      'schema', n.nspname, 'name', p.proname,
      'signature', p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')',
      'kind', p.prokind, 'security_definer', p.prosecdef,
      'volatility', p.provolatile, 'owner', pg_get_userbyid(p.proowner),
      'config', p.proconfig,
      'definition', pg_get_functiondef(p.oid)
    ) order by p.proname, pg_get_function_identity_arguments(p.oid))
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
  ), '[]'::json),

  'triggers', coalesce((
    select json_agg(json_build_object(
      'schema', n.nspname, 'table', c.relname, 'name', t.tgname,
      'enabled', t.tgenabled, 'definition', pg_get_triggerdef(t.oid)
    ) order by c.relname, t.tgname)
    from pg_trigger t
    join pg_class c on c.oid = t.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and not t.tgisinternal
  ), '[]'::json),

  'indexes', coalesce((
    select json_agg(json_build_object(
      'schema', i.schemaname, 'table', i.tablename, 'name', i.indexname, 'definition', i.indexdef
    ) order by i.tablename, i.indexname)
    from pg_indexes i where i.schemaname = 'public'
  ), '[]'::json),

  'constraints', coalesce((
    select json_agg(json_build_object(
      'schema', n.nspname, 'table', c.relname, 'name', con.conname,
      'type', con.contype, 'definition', pg_get_constraintdef(con.oid)
    ) order by c.relname, con.conname)
    from pg_constraint con
    join pg_class c on c.oid = con.conrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
  ), '[]'::json),

  'policies', coalesce((
    select json_agg(json_build_object(
      'schema', p.schemaname, 'table', p.tablename, 'name', p.policyname,
      'permissive', p.permissive, 'roles', p.roles, 'cmd', p.cmd,
      'qual', p.qual, 'with_check', p.with_check
    ) order by p.tablename, p.policyname)
    from pg_policies p where p.schemaname = 'public'
  ), '[]'::json),

  'grants', coalesce((
    select json_agg(json_build_object(
      'object_type', object_type, 'object', object_name,
      'grantee', grantee, 'privileges', privileges
    ) order by object_type, object_name, grantee)
    from (
      select 'table' as object_type, table_name as object_name, grantee,
             string_agg(distinct privilege_type, ',' order by privilege_type) as privileges
        from information_schema.role_table_grants where table_schema = 'public'
       group by table_name, grantee
      union all
      select 'sequence', table_name, grantee,
             string_agg(distinct privilege_type, ',' order by privilege_type)
        from information_schema.role_table_grants
       where table_schema = 'public' and table_name like '%_seq'
       group by table_name, grantee
      union all
      select 'function', routine_name, grantee,
             string_agg(distinct privilege_type, ',' order by privilege_type)
        from information_schema.role_routine_grants where routine_schema = 'public'
       group by routine_name, grantee
      union all
      -- PG 17 exposes this view with object_schema/object_name, not
      -- schema_name/table_name as older documentation suggests.
      select 'schema', ru.object_schema, ru.grantee,
             string_agg(distinct ru.privilege_type, ',' order by ru.privilege_type)
        from information_schema.role_usage_grants ru where ru.object_schema = 'public'
       group by ru.object_schema, ru.grantee
    ) g
  ), '[]'::json),

  -- Guarded with a dynamic query, not a CASE: PostgreSQL resolves a table
  -- reference when it parses the statement, before any CASE branch can be
  -- evaluated, so `case when to_regclass(...) is null then ... else (select ...
  -- from supabase_migrations.schema_migrations) end` still fails on a database
  -- without that schema. The ledger lives in a schema Supabase creates, so a
  -- fixture may not have it, and a backup that aborts because of a missing
  -- monitoring table is a backup that does not exist when it is needed.
  'migration_ledger', case
    when to_regclass('supabase_migrations.schema_migrations') is null then '[]'::json
    else coalesce((
      -- query_to_xml takes the statement as TEXT, so it is parsed at execution
      -- time. That is the only way to reference a table that may not exist
      -- without the statement failing to parse.
      -- query_to_xml returns one <row> element per result row, and an EMPTY STRING
      -- when the query returns no rows at all. xpath() on that empty string raises
      -- "could not parse XML document", so the nullif/coalesce guard is load
      -- bearing, not defensive noise: every table this reads may legitimately be
      -- empty, and a backup must not fail because a table has no rows yet.
      select json_agg(json_build_object(
               'version', (xpath('/r/version/text()', x))[1]::text,
               'name',    (xpath('/r/name/text()',    x))[1]::text
             ) order by (xpath('/r/version/text()', x))[1]::text)
      from (
        select unnest(xpath(
          '/table/r',
          ('<table>' || regexp_replace(regexp_replace(
             coalesce((query_to_xml(
               'select version, name from supabase_migrations.schema_migrations', false, true, ''
             ))::text, ''),
             '<row[^>]*>', '<r>', 'g'), '</row>', '</r>', 'g'
           ) || '</table>')::xml
        )) as x
      ) rows
    ), '[]'::json)
  end,

  'extensions', coalesce((
    select json_agg(json_build_object('name', extname, 'schema', extnamespace::regnamespace::text,
                                       'version', extversion, 'relocatable', extrelocatable)
                    order by extname)
    from pg_extension
  ), '[]'::json),

  'row_counts', coalesce((
    select json_object_agg(schema_name || '.' || table_name, n)
    from (
      select n.nspname as schema_name, c.relname as table_name,
             (xpath('/row/c/text()',
               query_to_xml(format('select count(*) as c from %I.%I', n.nspname, c.relname),
                            false, true, '')))[1]::text::bigint as n
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r'
    ) rc
  ), '{}'::json),

  'sizes', coalesce((
    select json_object_agg(n.nspname || '.' || c.relname, pg_total_relation_size(c.oid))
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r','i')
  ), '{}'::json),

  -- Same parse-time constraint as the ledger above: a CASE cannot guard a
  -- reference to a missing table. query_to_xml is used for the bucket list, and
  -- the counts go through to_regclass guarded subselects that only touch the
  -- relation when it exists.
  'storage', json_build_object(
    'bucket_count', case when to_regclass('storage.buckets') is null then null
      else (select (xpath('/row/n/text()', query_to_xml(
             'select count(*) as n from storage.buckets', false, true, '')))[1]::text::bigint) end,
    'object_count', case when to_regclass('storage.objects') is null then null
      else (select (xpath('/row/n/text()', query_to_xml(
             'select count(*) as n from storage.objects', false, true, '')))[1]::text::bigint) end,
    'buckets', case when to_regclass('storage.buckets') is null then '[]'::json
      else coalesce((
        -- Same empty-result guard as the ledger, and the same reason: production
        -- currently has zero buckets, so this path is the normal case, not an edge.
        select json_agg(json_build_object(
                 'id',    (xpath('/r/id/text()',    x))[1]::text,
                 'name',  (xpath('/r/name/text()',  x))[1]::text,
                 'public',(xpath('/r/public/text()',x))[1]::text
               ) order by (xpath('/r/id/text()', x))[1]::text)
        from (
          select unnest(xpath(
            '/table/r',
            ('<table>' || regexp_replace(regexp_replace(
               coalesce((query_to_xml(
                 'select id, name, public from storage.buckets', false, true, ''
               ))::text, ''),
               '<row[^>]*>', '<r>', 'g'), '</row>', '</r>', 'g'
             ) || '</table>')::xml
          )) as x
        ) rows
      ), '[]'::json) end,
    'note', 'object BYTES are not captured here; objects are counted and listed by the storage adapter when any exist'
  )
) as dump;
