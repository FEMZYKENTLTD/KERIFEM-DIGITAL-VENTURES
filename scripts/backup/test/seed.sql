-- Seed data with tricky values (quotes, commas, newlines, unicode, long text).
-- Synthetic — these rows exist only in the disposable local cluster.
set app.uid = 'c4bc43b2-d5bd-448e-bac8-02f87df9dcc8';

insert into public.growth_prospects (name, website, industry, location, stage, notes) values
  ('Acme, Ltd. "Quoted Co."', 'https://example.com/\"quoted\"', 'Construction, Marine & Logistics', 'Lagos, NG', 'qualified', E'First line\nSecond line with, commas and "quotes"'),
  ('Unicode Test — Naira ₦1,000,000', 'https://example.org', 'Technology', 'Ikeja', 'researching', 'price: ₦2,500,000 — 50% deposit ✓ done'),
  ('Long Note Co', 'https://example.net', 'Catering', 'Abuja', 'won', repeat('Very long repeated sentence for integrity checks. ', 8));
insert into public.growth_prospects (name, stage) values ('Multi\nline\nname', 'new');

-- Two enquiries (service-role-only table; tricky payload content).
insert into public.enquiries (payload, workflow_status) values
  ('{"name":"Enquiry One","message":"Need a quote, urgent","attribution":{"campaign":"spring-2026"}}'::jsonb, 'pending'),
  ('{"name":"Enquiry Two","message":"Line 1\nLine 2, with commas — and ₦ amounts","attribution":{"campaign":"\"launch\" promo"}}'::jsonb, 'completed');

-- Keep byte counts deterministic for the restore row-count probes.
select count(*) as growth_prospects_seeded from public.growth_prospects;
