-- Read-only. Category digests restricted to the object set that exists in the
-- production project (17 migration-history records, snapshot 2026-12-06), so a
-- disposable replay of the repository migrations can be compared object-level
-- without the not-yet-applied migrations polluting the comparison.
--
-- Usage: psql -At -F $'\t' -f scripts/db/catalog-restricted-digest.sql
\set ON_ERROR_STOP on
with prod_tables(t) as (
  values ('enquiries'),('growth_activity'),('growth_agent_runs'),
         ('growth_campaign_attribution'),('growth_campaigns'),('growth_communications'),
         ('growth_contacts'),('growth_deletion_audit'),('growth_discovery_requests'),
         ('growth_evidence'),('growth_gmail_connection'),('growth_gmail_connection_audit'),
         ('growth_hunter_contact_requests'),('growth_hunter_contacts'),('growth_milestones'),
         ('growth_notes'),('growth_onboarding_checklist'),('growth_opportunities'),
         ('growth_project_tasks'),('growth_projects'),('growth_proposal_revisions'),
         ('growth_proposals'),('growth_prospect_tags'),('growth_prospects'),
         ('growth_retention_reviews'),('growth_tags'),('growth_tasks'),
         ('site_analytics_events'),('site_analytics_sessions')
),
-- NOTE: identity arguments are matched by *type list only*. A function created
-- as `f(uuid)` and the same function created as `f(p_prospect uuid)` have
-- different pg_get_function_identity_arguments() text, which previously produced
-- a false "function missing from repository" conclusion. Types are normalised
-- here so only genuinely absent functions are reported.
prod_functions(f) as (
  values ('enquiry_metrics()'),('growth_begin_discovery()'),
         ('growth_begin_hunter_contacts(uuid)'),('growth_begin_match(uuid,text)'),
         ('growth_connect_gmail(text)'),('growth_delete_prospect(uuid)'),
         ('growth_disconnect_gmail()'),('growth_finish_match(uuid,jsonb,text,integer,integer)'),
         ('growth_gmail_status()'),('growth_import_prospects(jsonb)'),
         ('growth_is_owner()'),('growth_log_intelligence()'),('growth_log_prospect()'),
         ('growth_touch_prospect()'),('purge_site_analytics(interval)')
),
fn as (
  -- name + argument-type list, parameter names stripped
  select p.proname,
         p.proname || '(' || coalesce(
           (select string_agg(format_type(t, null), ',' order by ord)
              from unnest(p.proargtypes::oid[]) with ordinality as a(t, ord)), ''
         ) || ')' as key,
         p.oid
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
),
sig as (
  select 'column'::text as category, c.relname || '.' || a.attname as object_key,
         md5(format_type(a.atttypid, a.atttypmod) || '|' || a.attnotnull || '|' ||
             coalesce(pg_get_expr(d.adbin, d.adrelid), '')) as signature
  from pg_attribute a
  join pg_class c on c.oid = a.attrelid
  join pg_namespace n on n.oid = c.relnamespace
  join prod_tables pt on pt.t = c.relname
  left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
  where n.nspname = 'public' and c.relkind in ('r','v') and a.attnum > 0 and not a.attisdropped
  union all
  select 'table', c.relname,
         md5(c.relkind::text || '|' || c.relrowsecurity || '|' ||
             (select count(*) from information_schema.columns col
               where col.table_schema='public' and col.table_name=c.relname)::text)
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  join prod_tables pt on pt.t = c.relname
  where n.nspname = 'public' and c.relkind in ('r','v')
  union all
  select 'index', schemaname || '.' || indexname, md5(indexdef)
  from pg_indexes
  where schemaname = 'public' and tablename in (select t from prod_tables)
  union all
  select 'constraint', c.relname || '.' || k.conname, md5(pg_get_constraintdef(k.oid))
  from pg_constraint k join pg_class c on c.oid = k.conrelid
  join pg_namespace n on n.oid = c.relnamespace
  join prod_tables pt on pt.t = c.relname
  where n.nspname = 'public'
  union all
  select 'function', f.key,
         md5(case when p.prosecdef then 'definer' else 'invoker' end || '|' ||
             coalesce(array_to_string(p.proconfig, ','), ''))
  from fn f join pg_proc p on p.oid = f.oid
  where f.key in (select f from prod_functions)
  union all
  select 'function_acl', f.key,
         md5(coalesce(array_to_string(p.proacl, ' '), '(default)'))
  from fn f join pg_proc p on p.oid = f.oid
  where f.key in (select f from prod_functions)
  union all
  select 'trigger', c.relname || '.' || t.tgname, md5(pg_get_triggerdef(t.oid))
  from pg_trigger t join pg_class c on c.oid = t.tgrelid
  join pg_namespace n on n.oid = c.relnamespace
  join prod_tables pt on pt.t = c.relname
  where n.nspname = 'public' and not t.tgisinternal
  union all
  select 'policy', p.tablename || '.' || p.policyname,
         md5(p.cmd || '|' || p.roles::text || '|' || coalesce(p.qual, '') || '|' || coalesce(p.with_check, ''))
  from pg_policies p
  where p.schemaname = 'public' and p.tablename in (select t from prod_tables)
)
select category, count(*) as objects,
       md5(string_agg(object_key || '=' || signature, E'\n' order by object_key)) as digest
from sig group by category order by category;
