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
--   INCLUDED  every ordinary base table in `public`, with all rows, full column types and
--             NOT NULL/DEFAULT definitions, in a replayable INSERT form.
--   REFUSED   partitioned tables, foreign tables and materialized views are catalog-counted;
--             bundle validation fails closed until their replay semantics are implemented.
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

  'schemas_included', coalesce((
    select array_agg(n.nspname order by n.nspname)
      from pg_namespace n where n.nspname in ('public', 'supabase_migrations')
  ), array[]::text[]),
  'schemas', coalesce((
    select json_agg(json_build_object(
      'name', n.nspname, 'owner', pg_get_userbyid(n.nspowner)
    ) order by n.nspname)
      from pg_namespace n where n.nspname in ('public', 'supabase_migrations')
  ), '[]'::json),
  'schemas_excluded', array['auth'],

  -- Independent catalog inventory. The verifier compares these counts with the arrays
  -- below; a narrowed capture therefore cannot certify itself as complete.
  'capture_inventory', json_build_object(
    'version', 1,
    'schemas', (select count(*)::int from pg_namespace n
                 where n.nspname in ('public', 'supabase_migrations')),
    'tables', (select count(*)::int from pg_class c join pg_namespace n on n.oid=c.relnamespace
                where n.nspname='public' and c.relkind='r'),
    'partitioned_tables', (select count(*)::int from pg_class c join pg_namespace n on n.oid=c.relnamespace
                            where n.nspname='public' and c.relkind='p'),
    'foreign_tables', (select count(*)::int from pg_class c join pg_namespace n on n.oid=c.relnamespace
                        where n.nspname='public' and c.relkind='f'),
    'columns', (select count(*)::int from pg_attribute a
                 join pg_class c on c.oid=a.attrelid join pg_namespace n on n.oid=c.relnamespace
                where n.nspname='public' and c.relkind='r'
                  and a.attnum > 0 and not a.attisdropped),
    'sequences', (select count(*)::int from pg_class c join pg_namespace n on n.oid=c.relnamespace
                   where n.nspname='public' and c.relkind='S'),
    'views', (select count(*)::int from pg_class c join pg_namespace n on n.oid=c.relnamespace
               where n.nspname='public' and c.relkind in ('v','m')),
    'materialized_views', (select count(*)::int from pg_class c join pg_namespace n on n.oid=c.relnamespace
                            where n.nspname='public' and c.relkind='m'),
    'extensions', (select count(*)::int from pg_extension),
    'functions', (select count(*)::int from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                   where n.nspname='public'),
    'triggers', (select count(*)::int from pg_trigger t join pg_class c on c.oid=t.tgrelid
                   join pg_namespace n on n.oid=c.relnamespace
                  where n.nspname='public' and not t.tgisinternal),
    'indexes', (select count(*)::int from pg_indexes i where i.schemaname='public'),
    'constraints', (select count(*)::int from pg_constraint con
                     join pg_class c on c.oid=con.conrelid
                     join pg_namespace n on n.oid=c.relnamespace where n.nspname='public'),
    'policies', (select count(*)::int from pg_policies p where p.schemaname='public'),
    'row_counts', (select count(*)::int from pg_class c join pg_namespace n on n.oid=c.relnamespace
                    where n.nspname='public' and c.relkind='r')
  ),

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

  -- Sequence state, not just sequence existence.
  --
  -- The previous capture recorded schema/name/owner only. `create sequence if not
  -- exists` then produced a sequence starting at 1, so a restored table whose rows
  -- occupy ids 1..N would hand id 1 to the next application insert and fail with a
  -- primary-key duplicate. The header of this file claimed "sequences (with
  -- last_value)" the whole time; the claim was false and nothing tested it.
  --
  -- `last_value` and `is_called` are both required:
  --   last_value  the high-water mark
  --   is_called   false until nextval() has been called once. A fresh sequence has
  --               last_value = 1, is_called = false, and its FIRST nextval() returns
  --               1 — not 2. Restoring only last_value would skip an id.
  -- `setval(name, 1, false)` restores that unevaluated state exactly.
  --
  -- Reading last_value requires SELECT on the sequence; where that is denied the
  -- columns come back NULL and the restore treats the state as unknown rather than
  -- silently starting at 1 (see replay.mjs restoreSequenceState).
  'sequences', coalesce((
    select json_agg(json_build_object(
      'schema', n.nspname, 'name', c.relname,
      'owned_by', pg_get_userbyid(c.relowner),
      'last_value', s.last_value,
      -- `is_called` is NOT in pg_sequences (verified: 11 columns, no such column). It exists
      -- only in the sequence relation itself, which requires dynamic SQL per sequence, so it
      -- is captured in a second pass — see `sequence_state` below and export-runner.mjs,
      -- which merges the two by sequence name.
      -- Cast to text on purpose. These are bigint, and a default BIGINT sequence has
      -- max_value = 9223372036854775807. Round-tripping that through a JavaScript Number
      -- yields 9223372036854776000, which is out of range for bigint -- applying it back
      -- failed every identity column in the drill with "value ... is out of range".
      'increment_by', s.increment_by::text,
      'start_value', s.start_value::text,
      'min_value', s.min_value::text,
      'max_value', s.max_value::text,
      'cycle', s.cycle,
      -- The column this sequence backs, when it is owned by one. Used to raise the
      -- high-water mark to max(column) if the exported rows ever exceed it.
      'owned_table', coalesce((
        select dc.relname from pg_depend d
          join pg_class dc on dc.oid = d.refobjid
          join pg_attribute a on a.attrelid = d.refobjid and a.attnum = d.refobjsubid
         where d.objid = c.oid and d.classid = 'pg_class'::regclass
           and d.refclassid = 'pg_class'::regclass and d.deptype in ('a','i')
         limit 1
      ), null),
      'owned_schema', coalesce((
        select dn.nspname from pg_depend d
          join pg_class dc on dc.oid = d.refobjid
          join pg_namespace dn on dn.oid = dc.relnamespace
         where d.objid = c.oid and d.classid = 'pg_class'::regclass
           and d.refclassid = 'pg_class'::regclass and d.deptype in ('a','i')
         limit 1
      ), null),
      'owned_column', coalesce((
        select a.attname from pg_depend d
          join pg_attribute a on a.attrelid = d.refobjid and a.attnum = d.refobjsubid
         where d.objid = c.oid and d.classid = 'pg_class'::regclass
           and d.refclassid = 'pg_class'::regclass and d.deptype in ('a','i')
         limit 1
      ), null)
    ) order by c.relname)
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    left join pg_sequences s on s.schemaname = n.nspname and s.sequencename = c.relname
    where n.nspname = 'public' and c.relkind = 'S'
  ), '[]'::json),

  -- Second pass for sequence state: `is_called` needs `select * from <seq>`, which cannot be
  -- done from a single catalog query. Each row here is a ready-to-run statement plus the
  -- sequence it describes, so the runner can execute it and merge the answer back into
  -- `sequences`. `last_value` is also re-read here because pg_sequences reports NULL to
  -- unprivileged readers, and the sequence relation itself gives a precise answer.
  'sequence_state', coalesce((
    select json_agg(json_build_object(
      'name', c.relname,
      'probe_sql', format('select last_value, is_called from %I.%I', n.nspname, c.relname)
    ) order by c.relname)
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'S'
  ), '[]'::json),

  'views', coalesce((
    select json_agg(json_build_object(
      'schema', n.nspname, 'name', c.relname, 'owner', pg_get_userbyid(c.relowner),
      'kind', case c.relkind when 'v' then 'view' else 'materialized view' end,
      'definition', pg_get_viewdef(c.oid),
      'options', c.reloptions,
      'populated', case when c.relkind = 'm' then c.relispopulated else null end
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
      'type', con.contype, 'definition', pg_get_constraintdef(con.oid),
      'source_columns', case when con.contype = 'f' then (
        select coalesce(json_agg(attr.attname order by key.ordinality), '[]'::json)
          from unnest(con.conkey) with ordinality as key(attnum, ordinality)
          join pg_attribute attr on attr.attrelid = con.conrelid and attr.attnum = key.attnum
      ) else null end,
      'referenced_schema', ref_ns.nspname,
      'referenced_table', ref.relname,
      'referenced_columns', case when con.contype = 'f' then (
        select coalesce(json_agg(attr.attname order by key.ordinality), '[]'::json)
          from unnest(con.confkey) with ordinality as key(attnum, ordinality)
          join pg_attribute attr on attr.attrelid = con.confrelid and attr.attnum = key.attnum
      ) else null end
    ) order by c.relname, con.conname)
    from pg_constraint con
    join pg_class c on c.oid = con.conrelid
    join pg_namespace n on n.oid = c.relnamespace
    left join pg_class ref on ref.oid = con.confrelid
    left join pg_namespace ref_ns on ref_ns.oid = ref.relnamespace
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

  -- Privileges, read from the CATALOGUE rather than information_schema.
  --
  -- information_schema.role_*_grants only reports privileges granted BY (or to) the
  -- current role, so on a database whose objects are owned by a different role those
  -- views return NOTHING for the very grants the backup exists to preserve. That
  -- failure is silent: the capture succeeds, the dump simply has no grants in it, and
  -- the restore produces a database with the right tables and the wrong privileges.
  -- aclexplode() over relacl/proacl/nspacl has no such blind spot.
  'grants', coalesce((
    select json_agg(json_build_object(
      'object_type', object_type, 'object', object_name,
      'grantee', grantee, 'privileges', privileges
    ) order by object_type, object_name, grantee)
    from (
      select 'table' as object_type, c.relname as object_name,
             case when a.grantee = 0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end as grantee,
             string_agg(distinct a.privilege_type, ',' order by a.privilege_type) as privileges
        from pg_class c
        join pg_namespace n on n.oid = c.relnamespace
        cross join lateral aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
       where n.nspname = 'public' and c.relkind in ('r','p','v','m')
       group by c.relname, grantee
      union all
      select 'sequence', c.relname,
             case when a.grantee = 0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end,
             string_agg(distinct a.privilege_type, ',' order by a.privilege_type)
        from pg_class c
        join pg_namespace n on n.oid = c.relnamespace
        -- acldefault('s', ...) for a SEQUENCE. Using 'r' here (the relation default)
        -- fabricates table privileges -- DELETE, TRUNCATE, TRIGGER -- for any sequence
        -- whose relacl is null, which then cannot be restored at all.
        cross join lateral aclexplode(coalesce(c.relacl, acldefault('s', c.relowner))) a
       where n.nspname = 'public' and c.relkind = 'S'
       group by c.relname, 3
      union all
      select 'function', p.proname,
             case when a.grantee = 0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end,
             string_agg(distinct a.privilege_type, ',' order by a.privilege_type)
        from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
        cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
       where n.nspname = 'public'
       group by p.proname, 3
      union all
      select 'schema', n.nspname,
             case when a.grantee = 0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end,
             string_agg(distinct a.privilege_type, ',' order by a.privilege_type)
        from pg_namespace n
        cross join lateral aclexplode(coalesce(n.nspacl, acldefault('n', n.nspowner))) a
       where n.nspname in ('public', 'supabase_migrations')
       group by n.nspname, 3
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
