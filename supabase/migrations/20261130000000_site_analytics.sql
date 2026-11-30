-- Site analytics — additive only. Applied to production 2026-11-30 (owner approved).
-- Rollback:
--   drop table if exists public.site_analytics_sessions;
--   drop table if exists public.site_analytics_events;
begin;

create table if not exists public.site_analytics_events (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  event text not null check (char_length(event) <= 40),
  session_id text not null check (char_length(session_id) <= 64),
  visitor_id text check (visitor_id is null or char_length(visitor_id) <= 64),
  path text not null check (char_length(path) <= 300),
  referrer_host text check (referrer_host is null or char_length(referrer_host) <= 120),
  utm_source text check (utm_source is null or char_length(utm_source) <= 120),
  utm_medium text check (utm_medium is null or char_length(utm_medium) <= 120),
  utm_campaign text check (utm_campaign is null or char_length(utm_campaign) <= 120),
  utm_content text check (utm_content is null or char_length(utm_content) <= 120),
  utm_term text check (utm_term is null or char_length(utm_term) <= 120),
  scroll_depth smallint check (scroll_depth is null or scroll_depth between 0 and 100),
  engagement_ms integer check (engagement_ms is null or engagement_ms between 0 and 3600000),
  service text check (service is null or char_length(service) <= 60),
  dedupe_key text not null check (char_length(dedupe_key) <= 220)
);

create unique index if not exists site_analytics_events_dedupe
  on public.site_analytics_events (dedupe_key);
create index if not exists site_analytics_events_created_at on public.site_analytics_events (created_at desc);
create index if not exists site_analytics_events_path_created on public.site_analytics_events (path, created_at desc);
create index if not exists site_analytics_events_session on public.site_analytics_events (session_id);
create index if not exists site_analytics_events_campaign on public.site_analytics_events (utm_campaign) where utm_campaign is not null;

create table if not exists public.site_analytics_sessions (
  session_id text primary key check (char_length(session_id) <= 64),
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  referrer_host text check (referrer_host is null or char_length(referrer_host) <= 120),
  utm_source text check (utm_source is null or char_length(utm_source) <= 120),
  utm_medium text check (utm_medium is null or char_length(utm_medium) <= 120),
  utm_campaign text check (utm_campaign is null or char_length(utm_campaign) <= 120),
  entry_path text check (entry_path is null or char_length(entry_path) <= 300),
  events integer not null default 0,
  max_scroll smallint not null default 0,
  engagement_ms integer not null default 0
);
create index if not exists site_analytics_sessions_last_seen on public.site_analytics_sessions (last_seen desc);

alter table public.site_analytics_events enable row level security;
alter table public.site_analytics_sessions enable row level security;
-- No policies for anon/authenticated: reads go through the owner-only admin with the
-- service role (which bypasses RLS). Writes go through the collect route with the
-- service role. Neither role is exposed to the browser.

-- Retention helper: delete events older than 13 months (run manually or via pg_cron).
create or replace function public.purge_site_analytics(older_than interval default interval '13 months')
returns integer
language sql
security definer
set search_path = public
as $$
  with deleted as (
    delete from public.site_analytics_events where created_at < now() - older_than returning 1
  )
  select count(*)::integer from deleted;
$$;
revoke all on function public.purge_site_analytics(interval) from public;

commit;
