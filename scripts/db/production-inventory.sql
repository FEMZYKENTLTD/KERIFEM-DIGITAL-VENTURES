-- Read-only production security inventory.
--
-- Produces ONE JSON document describing the security-relevant state of a live
-- Supabase project, with no customer data in it. Every value here is catalogue
-- state: names, owners, ACLs, options, flags. No table contents are read.
--
-- Why one document in one statement: a multi-statement inventory observed across
-- several round trips can describe a state that never existed. One statement sees one
-- snapshot.
--
-- This is the source of truth the fixture is compared against. Where they disagree,
-- the fixture is wrong until proven otherwise.
select json_build_object(
  'captured_at', now(),
  'database', current_database(),
  'server_version', current_setting('server_version'),

  -- Roles. Attribute flags decide whether RLS applies at all, so they are part of
  -- the security surface, not just plumbing.
  'roles', coalesce((
    select json_agg(json_build_object(
      'name', rolname, 'superuser', rolsuper, 'bypassrls', rolbypassrls,
      'canlogin', rolcanlogin, 'inherit', rolinherit, 'createrole', rolcreaterole,
      'createdb', rolcreatedb
    ) order by rolname)
    from pg_roles where rolname !~ '^pg_'
  ), '[]'::json),

  'schemas', coalesce((
    select json_agg(json_build_object(
      'name', nspname, 'owner', pg_get_userbyid(nspowner),
      'acl', array_to_string(nspacl, ',')
    ) order by nspname)
    from pg_namespace where nspname in ('public','auth','storage')
  ), '[]'::json),

  -- Every public relation: type, owner, RLS flags, and its ACL exploded into
  -- grantee:privilege pairs so a comparison does not depend on ACL text ordering.
  'relations', coalesce((
    select json_agg(json_build_object(
      'name', c.relname,
      'kind', case c.relkind when 'r' then 'table' when 'v' then 'view'
                             when 'm' then 'matview' when 'S' then 'sequence'
                             when 'p' then 'partitioned' else c.relkind::text end,
      'owner', pg_get_userbyid(c.relowner),
      'rls_enabled', c.relrowsecurity,
      'rls_forced', c.relforcerowsecurity,
      'options', to_jsonb(c.reloptions),
      'bytes', case when c.relkind in ('r','m') then pg_total_relation_size(c.oid) else null end,
      'acl', coalesce((
        select json_agg(g.grantee_name || ':' || g.privilege_type order by g.grantee_name, g.privilege_type)
        from (
          select case when a.grantee = 0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end as grantee_name,
                 a.privilege_type
          from aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
        ) g
      ), '[]'::json)
    ) order by c.relname)
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r','v','m','S','p')
  ), '[]'::json),

  -- Column-level grants, which are invisible to role_table_grants and easy to miss.
  'column_grants', coalesce((
    select json_agg(json_build_object(
      'table', c.relname, 'column', a.attname,
      'grantee', g.grantee_name, 'privilege', g.privilege_type
    ) order by c.relname, a.attname, g.grantee_name, g.privilege_type)
    from pg_attribute a
    join pg_class c on c.oid = a.attrelid
    join pg_namespace n on n.oid = c.relnamespace
    cross join lateral (
      select case when x.grantee = 0 then 'PUBLIC' else pg_get_userbyid(x.grantee) end as grantee_name,
             x.privilege_type
      from aclexplode(a.attacl) x
    ) g
    where n.nspname = 'public' and a.attnum > 0 and not a.attisdropped and a.attacl is not null
  ), '[]'::json),

  -- Functions. secdef and the pinned search_path are the two properties that decide
  -- whether a definer function is safe, so both are captured verbatim.
  'functions', coalesce((
    select json_agg(json_build_object(
      'name', p.proname,
      'signature', p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')',
      'kind', p.prokind,
      'returns', pg_get_function_result(p.oid),
      'owner', pg_get_userbyid(p.proowner),
      'security_definer', p.prosecdef,
      'volatility', p.provolatile,
      'config', to_jsonb(p.proconfig),
      'search_path_pinned', coalesce(p.proconfig::text like '%search_path=%', false),
      'acl', coalesce((
        select json_agg(g.grantee_name || ':' || g.privilege_type order by g.grantee_name)
        from (
          select case when a.grantee = 0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end as grantee_name,
                 a.privilege_type
          from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
        ) g
      ), '[]'::json)
    ) order by p.proname, pg_get_function_identity_arguments(p.oid))
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
  ), '[]'::json),

  -- Default privileges per role. This is the mechanism that produced the original
  -- vulnerability: Supabase grants ALL on new tables to every client role, so each
  -- table a migration creates is world-truncatable until something revokes it.
  'default_privileges', coalesce((
    select json_agg(json_build_object(
      'role', pg_get_userbyid(d.defaclrole),
      'schema', case when d.defaclnamespace = 0 then null else d.defaclnamespace::regnamespace::text end,
      'object_type', d.defaclobjtype,
      'acl', array_to_string(d.defaclacl, ',')
    ) order by pg_get_userbyid(d.defaclrole), d.defaclobjtype)
    from pg_default_acl d
    where d.defaclnamespace = 0 or d.defaclnamespace::regnamespace::text = 'public'
  ), '[]'::json),

  'policies', coalesce((
    select json_agg(json_build_object(
      'table', c.relname, 'name', p.polname,
      'permissive', p.polpermissive, 'command', p.polcmd,
      'roles', coalesce((select json_agg(case when r = 0 then 'PUBLIC' else pg_get_userbyid(r) end)
                         from unnest(p.polroles) r), '[]'::json),
      'using', pg_get_expr(p.polqual, p.polrelid),
      'with_check', pg_get_expr(p.polwithcheck, p.polrelid)
    ) order by c.relname, p.polname)
    from pg_policy p join pg_class c on c.oid = p.polrelid
    join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public'
  ), '[]'::json),

  'triggers', coalesce((
    select json_agg(json_build_object(
      'table', c.relname, 'name', t.tgname,
      'enabled', t.tgenabled, 'function', t.tgfoid::regprocedure::text
    ) order by c.relname, t.tgname)
    from pg_trigger t join pg_class c on c.oid = t.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and not t.tgisinternal
  ), '[]'::json),

  'views', coalesce((
    select json_agg(json_build_object(
      'name', c.relname, 'owner', pg_get_userbyid(c.relowner),
      'options', to_jsonb(c.reloptions),
      'security_invoker', coalesce('security_invoker=true' = any(c.reloptions), false)
    ) order by c.relname)
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('v','m')
  ), '[]'::json),

  -- Storage: bucket config and object count only. Object NAMES can contain customer
  -- identifiers, so they are counted, never listed.
  'storage', json_build_object(
    'bucket_count', (select count(*) from storage.buckets),
    'object_count', (select count(*) from storage.objects),
    'buckets', coalesce((
      select json_agg(json_build_object('id', id, 'public', public,
                                        'file_size_limit', file_size_limit,
                                        'allowed_mime_types', allowed_mime_types)
                       order by id)
      from storage.buckets
    ), '[]'::json),
    'objects_rls', (select relrowsecurity from pg_class where oid = 'storage.objects'::regclass),
    'policy_count', (select count(*) from pg_policy p join pg_class c on c.oid = p.polrelid
                     where c.relname in ('objects','buckets')
                       and c.relnamespace = 'storage'::regnamespace)
  ),

  'extensions', coalesce((
    select json_agg(json_build_object('name', extname, 'schema', extnamespace::regnamespace::text,
                                      'version', extversion) order by extname)
    from pg_extension
  ), '[]'::json),

  -- Migration history, which is what any restore or forward migration is judged
  -- against. Read through query_to_xml so a project without the ledger still returns.
  'migration_ledger', coalesce((
    select json_agg(json_build_object(
             'version', (xpath('/r/version/text()', x))[1]::text,
             'name',    (xpath('/r/name/text()',    x))[1]::text
           ) order by (xpath('/r/version/text()', x))[1]::text)
    from (
      select unnest(xpath('/table/r', ('<table>' || regexp_replace(regexp_replace(
               coalesce((query_to_xml(
                 'select version, name from supabase_migrations.schema_migrations', false, true, ''))::text, ''),
               '<row[^>]*>', '<r>', 'g'), '</row>', '</r>', 'g'
             ) || '</table>')::xml)) as x
    ) rows
  ), '[]'::json)
) as inventory;
