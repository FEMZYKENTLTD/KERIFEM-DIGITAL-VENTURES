-- GrowthOS lifecycle wave — additive only.
-- Creates CRM/delivery tables used by the owner workspace. Existing tables untouched.
-- Applied to production 2026-11-30 (owner approved, additive).
-- Rollback:
--   drop view if exists public.growth_campaign_attribution;
--   drop table if exists public.growth_retention_reviews,
--     public.growth_onboarding_checklist, public.growth_project_tasks,
--     public.growth_milestones, public.growth_projects,
--     public.growth_proposal_revisions, public.growth_proposals,
--     public.growth_prospect_tags, public.growth_tags,
--     public.growth_notes, public.growth_communications,
--     public.growth_opportunities, public.growth_contacts;
begin;

create table if not exists public.growth_contacts (
  id uuid primary key default gen_random_uuid(),
  prospect_id uuid not null references public.growth_prospects(id) on delete cascade,
  name text not null check (char_length(name) <= 160),
  role text default '' check (char_length(role) <= 120),
  email text default '' check (char_length(email) <= 254),
  phone text default '' check (char_length(phone) <= 40),
  source text default '' check (char_length(source) <= 300),
  confidence smallint not null default 50 check (confidence between 0 and 100),
  notes text default '' check (char_length(notes) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid
);
create index if not exists growth_contacts_prospect_idx on public.growth_contacts (prospect_id);

create table if not exists public.growth_opportunities (
  id uuid primary key default gen_random_uuid(),
  prospect_id uuid not null references public.growth_prospects(id) on delete cascade,
  name text not null check (char_length(name) <= 200),
  service text default '' check (char_length(service) <= 60),
  currency char(3) not null default 'USD',
  budget_min numeric check (budget_min is null or budget_min >= 0),
  budget_max numeric check (budget_max is null or budget_max >= 0),
  indicative boolean not null default true,
  stage text not null default 'lead'
    check (stage in ('lead','qualified','discovery','proposal','negotiation','won','lost')),
  probability smallint not null default 20 check (probability between 0 and 100),
  expected_close date,
  owner text default 'owner' check (char_length(owner) <= 120),
  notes text default '' check (char_length(notes) <= 4000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists growth_opportunities_prospect_idx on public.growth_opportunities (prospect_id);
create index if not exists growth_opportunities_stage_idx on public.growth_opportunities (stage);

create table if not exists public.growth_communications (
  id uuid primary key default gen_random_uuid(),
  prospect_id uuid not null references public.growth_prospects(id) on delete cascade,
  contact_id uuid references public.growth_contacts(id) on delete set null,
  direction text not null default 'outbound' check (direction in ('inbound','outbound')),
  channel text not null default 'email' check (channel in ('email','phone','whatsapp','meeting','other')),
  summary text not null check (char_length(summary) <= 300),
  body text default '' check (char_length(body) <= 10000),
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  created_by uuid
);
create index if not exists growth_communications_prospect_idx
  on public.growth_communications (prospect_id, occurred_at desc);

create table if not exists public.growth_notes (
  id uuid primary key default gen_random_uuid(),
  prospect_id uuid not null references public.growth_prospects(id) on delete cascade,
  contact_id uuid references public.growth_contacts(id) on delete set null,
  body text not null check (char_length(body) <= 5000),
  created_at timestamptz not null default now(),
  created_by uuid
);
create index if not exists growth_notes_prospect_idx on public.growth_notes (prospect_id, created_at desc);

create table if not exists public.growth_tags (
  id uuid primary key default gen_random_uuid(),
  label text not null unique check (char_length(label) <= 60),
  created_at timestamptz not null default now()
);
create table if not exists public.growth_prospect_tags (
  prospect_id uuid not null references public.growth_prospects(id) on delete cascade,
  tag_id uuid not null references public.growth_tags(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (prospect_id, tag_id)
);

create table if not exists public.growth_proposals (
  id uuid primary key default gen_random_uuid(),
  prospect_id uuid not null references public.growth_prospects(id) on delete cascade,
  opportunity_id uuid references public.growth_opportunities(id) on delete set null,
  title text not null check (char_length(title) <= 200),
  service text default '' check (char_length(service) <= 60),
  currency char(3) not null default 'USD',
  budget_min numeric check (budget_min is null or budget_min >= 0),
  budget_max numeric check (budget_max is null or budget_max >= 0),
  scope text default '' check (char_length(scope) <= 10000),
  deliverables text default '' check (char_length(deliverables) <= 10000),
  assumptions text default '' check (char_length(assumptions) <= 10000),
  status text not null default 'draft' check (status in ('draft','sent','accepted','declined','expired')),
  version integer not null default 1 check (version >= 1),
  valid_until date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid
);
create index if not exists growth_proposals_prospect_idx on public.growth_proposals (prospect_id);
create index if not exists growth_proposals_status_idx on public.growth_proposals (status);

create table if not exists public.growth_proposal_revisions (
  id uuid primary key default gen_random_uuid(),
  proposal_id uuid not null references public.growth_proposals(id) on delete cascade,
  version integer not null check (version >= 1),
  summary text not null default '' check (char_length(summary) <= 2000),
  created_at timestamptz not null default now(),
  created_by uuid,
  unique (proposal_id, version)
);

create table if not exists public.growth_projects (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) <= 200),
  prospect_id uuid references public.growth_prospects(id) on delete set null,
  opportunity_id uuid references public.growth_opportunities(id) on delete set null,
  proposal_id uuid references public.growth_proposals(id) on delete set null,
  status text not null default 'planning' check (status in ('planning','active','on_hold','delivered','closed')),
  starts_on date,
  target_on date,
  progress smallint not null default 0 check (progress between 0 and 100),
  notes text default '' check (char_length(notes) <= 10000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists growth_projects_status_idx on public.growth_projects (status);

create table if not exists public.growth_milestones (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.growth_projects(id) on delete cascade,
  title text not null check (char_length(title) <= 200),
  due_date date,
  status text not null default 'pending' check (status in ('pending','in_progress','done')),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists growth_milestones_project_idx on public.growth_milestones (project_id, sort_order);

create table if not exists public.growth_project_tasks (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.growth_projects(id) on delete cascade,
  milestone_id uuid references public.growth_milestones(id) on delete cascade,
  title text not null check (char_length(title) <= 300),
  assignee text default '' check (char_length(assignee) <= 120),
  due_date date,
  status text not null default 'open' check (status in ('open','in_progress','done','blocked')),
  depends_on text default '' check (char_length(depends_on) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists growth_project_tasks_project_idx on public.growth_project_tasks (project_id, status);

create table if not exists public.growth_onboarding_checklist (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null unique references public.growth_projects(id) on delete cascade,
  items jsonb not null default '[]'::jsonb,
  status text not null default 'pending' check (status in ('pending','in_progress','complete')),
  notes text default '' check (char_length(notes) <= 5000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.growth_retention_reviews (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.growth_projects(id) on delete cascade,
  review_on date not null default current_date,
  outcome text default '' check (char_length(outcome) <= 2000),
  next_action text default '' check (char_length(next_action) <= 2000),
  created_at timestamptz not null default now(),
  created_by uuid
);
create index if not exists growth_retention_reviews_project_idx on public.growth_retention_reviews (project_id, review_on desc);

-- Campaign → enquiry attribution, computed from real records (no stored counters).
create or replace view public.growth_campaign_attribution
with (security_invoker = true) as
select
  coalesce(nullif(lower(payload->'attribution'->>'campaign'), ''), '(direct / untagged)') as campaign,
  count(*)::integer as enquiries,
  min(created_at) as first_enquiry_at,
  max(created_at) as last_enquiry_at
from public.enquiries
where deleted_at is null
group by 1
order by 2 desc;

alter table public.growth_contacts enable row level security;
alter table public.growth_opportunities enable row level security;
alter table public.growth_communications enable row level security;
alter table public.growth_notes enable row level security;
alter table public.growth_tags enable row level security;
alter table public.growth_prospect_tags enable row level security;
alter table public.growth_proposals enable row level security;
alter table public.growth_proposal_revisions enable row level security;
alter table public.growth_projects enable row level security;
alter table public.growth_milestones enable row level security;
alter table public.growth_project_tasks enable row level security;
alter table public.growth_onboarding_checklist enable row level security;
alter table public.growth_retention_reviews enable row level security;
-- No public/anon policies: owner-only access via the service role, as with existing growth_* tables.

commit;
