/** First-party analytics regression tests. Run with: npm run test:analytics */
import assert from 'node:assert/strict';
import {
  aggregateEvents,
  referrerCategory,
  resolvePeriod,
  type AnalyticsEventRow,
} from '../lib/analytics/aggregate';

let passed = 0;
const check = (condition: unknown, message: string) => {
  assert.ok(condition, message);
  passed += 1;
};

const NOW = new Date(2026, 10, 30, 15, 30, 0); // 30 Nov 2026 15:30 local
const iso = (d: Date) => d.toISOString();
const day = (offset: number, hour = 10) => {
  const d = new Date(2026, 10, 30, hour, 0, 0);
  d.setDate(d.getDate() - offset);
  return d;
};
const row = (overrides: Partial<AnalyticsEventRow>): AnalyticsEventRow => ({
  created_at: iso(day(0, 9)),
  event: 'pageview',
  session_id: 's-1',
  visitor_id: 'v-1',
  path: '/',
  referrer_host: null,
  utm_source: null,
  utm_medium: null,
  utm_campaign: null,
  scroll_depth: null,
  engagement_ms: null,
  service: null,
  ...overrides,
});

console.log('— Analytics checks —\n');

/* Period resolution */
check(
  resolvePeriod('today', undefined, undefined, NOW).start.getDate() === 30,
  'today starts today',
);
check(
  resolvePeriod('yesterday', undefined, undefined, NOW).label === 'Yesterday',
  'yesterday label',
);
const week = resolvePeriod('7d', undefined, undefined, NOW);
const weekSpan = (week.end.getTime() - week.start.getTime()) / 86400000;
check(weekSpan >= 6 && weekSpan < 7, '7d covers today plus the six previous full days');
check(resolvePeriod('30d', undefined, undefined, NOW).id === '30d', 'default-ish 30d resolves');
check(
  resolvePeriod('nonsense', undefined, undefined, NOW).id === '30d',
  'unknown period falls back to 30d',
);
const month = resolvePeriod('month', undefined, undefined, NOW);
check(month.start.getDate() === 1 && month.start.getMonth() === 10, 'this month starts on the 1st');
const prevMonth = resolvePeriod('prev_month', undefined, undefined, NOW);
check(prevMonth.start.getMonth() === 9 && prevMonth.end.getMonth() === 10, 'previous month window');
const year = resolvePeriod('year', undefined, undefined, NOW);
check(year.start.getMonth() === 0, 'this year starts in January');
const prevYear = resolvePeriod('prev_year', undefined, undefined, NOW);
check(
  prevYear.start.getFullYear() === 2025 && prevYear.end.getFullYear() === 2026,
  'previous year window',
);
const custom = resolvePeriod('custom', '2026-11-01', '2026-11-15', NOW);
check(custom.label === '2026-11-01 → 2026-11-15', 'custom range label');
const badCustom = resolvePeriod('custom', 'nope', undefined, NOW);
check(
  badCustom.start.getDate() === 1 && badCustom.start.getMonth() === 10,
  'bad custom date falls back safely',
);

/* Referrer bucketing */
check(referrerCategory(null) === 'Direct', 'null referrer is Direct');
check(referrerCategory('www.google.com') === 'Search', 'google is Search');
check(referrerCategory('bing.com') === 'Search', 'bing is Search');
check(referrerCategory('t.co') === 'Social', 't.co is Social');
check(referrerCategory('www.linkedin.com') === 'Social', 'linkedin is Social');
check(referrerCategory('github.com') === 'Code / GitHub', 'github bucket');
check(referrerCategory('kerifem-digital-ventures.vercel.app') === 'Internal', 'internal traffic');
check(referrerCategory('partner-blog.com') === 'Other', 'unknown host is Other');

/* Aggregation */
const rows: AnalyticsEventRow[] = [
  row({
    created_at: iso(day(0, 9)),
    path: '/',
    session_id: 'a',
    visitor_id: 'va',
    referrer_host: 'www.google.com',
  }),
  row({
    created_at: iso(day(0, 9)),
    path: '/services/ai',
    session_id: 'a',
    visitor_id: 'va',
    service: 'ai',
  }),
  row({ created_at: iso(day(1, 14)), path: '/', session_id: 'b', visitor_id: 'vb' }),
  row({
    created_at: iso(day(1, 15)),
    path: '/services/ai',
    session_id: 'b',
    visitor_id: 'vb',
    event: 'scroll_depth',
    scroll_depth: 50,
  }),
  row({
    created_at: iso(day(1, 15)),
    path: '/services/ai',
    session_id: 'b',
    visitor_id: 'vb',
    event: 'cta_click',
    service: 'ai',
  }),
  row({
    created_at: iso(day(1, 16)),
    path: '/services/web-development',
    session_id: 'c',
    visitor_id: 'vc',
    event: 'form_start',
    engagement_ms: 4200,
    service: 'web-development',
  }),
  row({
    created_at: iso(day(1, 16)),
    path: '/services/web-development',
    session_id: 'c',
    visitor_id: 'vc',
    event: 'form_submit',
    engagement_ms: 3000,
    service: 'web-development',
  }),
  row({
    created_at: iso(day(1, 17)),
    path: '/portfolio',
    session_id: 'c',
    visitor_id: 'vc',
    event: 'engagement',
    engagement_ms: 5000,
  }),
  row({
    created_at: iso(day(2, 8)),
    path: '/',
    session_id: 'd',
    visitor_id: 'vd',
    utm_campaign: 'launch-2026',
  }),
];
const agg = aggregateEvents(rows, { capped: false });
check(agg.pageViews === 4, 'page views counted separately');
check(agg.sessions === 4, 'sessions counted distinctly');
check(agg.uniqueVisitors === 4, 'unique visitors counted distinctly');
check(agg.formStarts === 1 && agg.formSubmissions === 1, 'form funnel counted');
check(agg.conversionRate === 1, 'conversion rate = submissions / starts');
check(agg.interactions === 4, 'interactions = cta + scroll + form_start + form_submit');
check(
  agg.avgEngagementSeconds !== null && Math.abs(agg.avgEngagementSeconds - 12200 / 4 / 1000) < 1e-9,
  'avg engagement seconds per session',
);
check(agg.topPages[0]?.path === '/' && agg.topPages[0]?.views === 3, 'top page ranking');
check(
  agg.topEngaged.some((r) => r.path === '/services/web-development' && r.interactions === 2),
  'engaged page ranking includes form_start + form events bucket',
);
const direct = agg.referrers.find((r) => r.category === 'Direct');
const search = agg.referrers.find((r) => r.category === 'Search');
check(
  Boolean(direct && direct.sessions === 3 && search && search.sessions === 1),
  'referrer buckets use first row per session',
);
check(
  agg.campaigns[0]?.key === 'launch-2026' && agg.campaigns[0]?.views === 1,
  'campaign UTM counted',
);
check(agg.scrollReach.find((r) => r.depth === 50)?.sessions === 1, 'scroll depth milestone kept');
check(
  agg.serviceInterest.map((r) => r.service).includes('ai'),
  'service interest derived from service-tagged events',
);
check(agg.daily.length === 3 && agg.hourly.some((n) => n > 0), 'daily and hourly series populated');
const empty = aggregateEvents([], {});
check(
  empty.pageViews === 0 && empty.conversionRate === null && empty.sessions === 0,
  'empty input stays empty, no fake data',
);

console.log(`\n${passed} checks passed`);
