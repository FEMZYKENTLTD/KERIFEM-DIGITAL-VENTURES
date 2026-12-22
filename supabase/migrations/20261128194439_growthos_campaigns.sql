begin;
-- GrowthOS: first-class campaign records connected to public service funnels and UTM attribution.
-- Additive only. Owner-managed; the public site never reads this table.
-- Attribution continues to work without this table: every enquiry payload already carries
-- payload->>attribution (first-touch UTM) captured client-side since Nov 2026.
-- Campaign matching happens by UTM (utm_campaign). No automatic sending or ad-spend data.
create table if not exists public.growth_campaigns (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,60}[a-z0-9]$'),
  name text not null check (char_length(name) between 2 and 160),
  service text not null,
  audience text not null default '' check (char_length(audience) <= 500),
  market text not null default '' check (char_length(market) <= 120),
  source text not null default '' check (char_length(source) <= 120),   -- e.g. google, meta, newsletter, direct
  medium text not null default '' check (char_length(medium) <= 120),   -- e.g. cpc, social, email
  landing_page text not null default '' check (char_length(landing_page) <= 500), -- e.g. /services/ai
  creative_ref text not null default '' check (char_length(creative_ref) <= 500),
  utm_source text not null default '' check (char_length(utm_source) <= 120),
  utm_medium text not null default '' check (char_length(utm_medium) <= 120),
  utm_campaign text not null default '' check (char_length(utm_campaign) <= 160),
  status text not null default 'draft' check (status in ('draft', 'live', 'paused', 'completed', 'archived')),
  starts_on date,
  ends_on date,
  owner_notes text not null default '' check (char_length(owner_notes) <= 5000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists growth_campaigns_status_idx on public.growth_campaigns (status);
create index if not exists growth_campaigns_service_idx on public.growth_campaigns (service);

alter table public.growth_campaigns enable row level security;

-- Owner-only access, mirroring existing GrowthOS policies (growth_is_owner()).
revoke all on table public.growth_campaigns from public, anon, authenticated, service_role;
create policy growth_campaigns_owner_select on public.growth_campaigns
  for select to authenticated using (public.growth_is_owner());
create policy growth_campaigns_owner_insert on public.growth_campaigns
  for insert to authenticated with check (public.growth_is_owner());
create policy growth_campaigns_owner_update on public.growth_campaigns
  for update to authenticated using (public.growth_is_owner()) with check (public.growth_is_owner());
create policy growth_campaigns_owner_delete on public.growth_campaigns
  for delete to authenticated using (public.growth_is_owner());
grant select, insert, update, delete on public.growth_campaigns to authenticated;

-- Enquiries and GrowthOS share the same project, so application code can join
-- growth_campaigns.utm_campaign to enquiries.payload->'attribution'->>'utm_campaign' for reporting.

commit;
