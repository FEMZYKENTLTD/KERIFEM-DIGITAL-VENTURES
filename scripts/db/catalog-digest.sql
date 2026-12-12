-- Read-only: one compact digest row per object category, so two databases can be
-- compared without transferring thousands of rows.
-- Usage: psql -At -F $'\t' -f scripts/db/catalog-digest.sql
\set ON_ERROR_STOP on
with sig as (
  select 'column'::text as category,
         c.relname || '.' || a.attname as object_key,
         md5(format_type(a.atttypid, a.atttypmod) || '|' || a.attnotnull || '|' ||
             coalesce(pg_get_expr(d.adbin, d.adrelid), '')) as signature
  from pg_attribute a
  join pg_class c on c.oid = a.attrelid
  join pg_namespace n on n.oid = c.relnamespace
  left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
  where n.nspname = 'public' and c.relkind in ('r','v') and a.attnum > 0 and not a.attisdropped
  union all
  select 'table', c.relname,
         md5(c.relkind::text || '|' || c.relrowsecurity || '|' ||
             (select count(*) from information_schema.columns col
               where col.table_schema='public' and col.table_name=c.relname)::text)
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r','v')
  union all
  select 'index', schemaname || '.' || indexname, md5(indexdef)
  from pg_indexes where schemaname = 'public'
  union all
  select 'constraint', c.relname || '.' || k.conname, md5(pg_get_constraintdef(k.oid))
  from pg_constraint k join pg_class c on c.oid = k.conrelid
  join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public'
  union all
  select 'function', p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')',
         md5(case when p.prosecdef then 'definer' else 'invoker' end || '|' ||
             coalesce(array_to_string(p.proconfig, ','), '') || '|' ||
             pg_get_userbyid(p.proowner) || '|' ||
             coalesce(array_to_string(p.proacl, ' '), '(default)'))
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'
  union all
  select 'trigger', c.relname || '.' || t.tgname, md5(pg_get_triggerdef(t.oid))
  from pg_trigger t join pg_class c on c.oid = t.tgrelid
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and not t.tgisinternal
  union all
  select 'policy', p.tablename || '.' || p.policyname,
         md5(p.cmd || '|' || p.roles::text || '|' || coalesce(p.qual, '') || '|' || coalesce(p.with_check, ''))
  from pg_policies p where p.schemaname = 'public'
  union all
  select 'privilege', c.relname || ':' || r.rolname || ':' || priv,
         md5(has_table_privilege(r.oid, c.oid, priv)::text)
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  cross join (select oid, rolname from pg_roles where rolname in ('anon','authenticated','service_role')) r
  cross join unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE']) priv
  where n.nspname = 'public' and c.relkind in ('r','v')
  union all
  select 'sequence', c.relname || ':' || r.rolname || ':' || priv,
         md5(has_sequence_privilege(r.oid, c.oid, priv)::text)
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  cross join (select oid, rolname from pg_roles where rolname in ('anon','authenticated','service_role')) r
  cross join unnest(array['USAGE','SELECT','UPDATE']) priv
  where n.nspname = 'public' and c.relkind = 'S'
)
select category, count(*) as objects, md5(string_agg(object_key || '=' || signature, E'\n' order by object_key)) as digest
from sig group by category order by category;
