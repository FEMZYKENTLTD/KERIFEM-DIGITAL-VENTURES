/** First-party analytics regression tests. Run with: npm run test:analytics */
import assert from 'node:assert/strict';
import {
  aggregateEvents,
  referrerCategory,
  resolvePeriod,
  type AnalyticsEventRow,
} from '../lib/analytics/aggregate';
import { cases } from '../lib/cases';
import { QUOTE_EDITION_SLUGS } from '../lib/quote-editions';
import { services } from '../lib/services';
import {
  attributionSchema,
  parseAttribution,
  readClientAttribution,
  sanitizeStoredAttribution,
} from '../lib/attribution';
import {
  ANALYTICS_CONSENT_KEY,
  analyticsConsentGranted,
  clearAnalyticsTrackingData,
  readAnalyticsConsent,
  saveAnalyticsConsent,
} from '../lib/analytics/consent';
import {
  isSafeAnalyticsId,
  isSafeAnalyticsPath,
  sanitizeAnalyticsUrl,
  sanitizeCampaignValue,
  sanitizeLandingPath,
  sanitizeReferrerHost,
} from '../lib/analytics/privacy';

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

/* Tracking-data privacy boundaries */
check(isSafeAnalyticsPath('/'), 'homepage path is eligible for analytics');
check(isSafeAnalyticsPath('/services/software'), 'known public service paths are eligible');
check(isSafeAnalyticsPath('/portfolio/knowledge-land-cbt'), 'known public case paths are eligible');
check(
  !isSafeAnalyticsPath('/contact/thank-you/open-brief'),
  'quote receipt routes that encode budget choices are excluded from analytics',
);
check(
  cases.every(({ id }) => isSafeAnalyticsPath(`/portfolio/${id}`)),
  'analytics route allowlist matches every current public case',
);
check(
  services.every(([slug]) => isSafeAnalyticsPath(`/services/${slug}`)),
  'analytics route allowlist matches every current public service',
);
check(
  QUOTE_EDITION_SLUGS.every((slug) => !isSafeAnalyticsPath(`/contact/thank-you/${slug}`)),
  'no budget-specific quote receipt edition is stored as an analytics path',
);
check(
  !isSafeAnalyticsPath('/contact?email=person@example.com'),
  'query strings are rejected from analytics page paths',
);
check(!isSafeAnalyticsPath('/portfolio/person@example.com'), 'identifier paths are not tracked');
check(
  !isSafeAnalyticsPath('/portfolio/customer-record-123'),
  'unknown portfolio slugs are not tracked',
);
check(
  !isSafeAnalyticsPath('/services/customer-record-123'),
  'unknown service slugs are not tracked',
);
check(!isSafeAnalyticsPath('/admin/analytics'), 'admin routes are never tracked');
check(
  sanitizeAnalyticsUrl(
    'https://example.test/contact?email=person@example.com#form',
    'https://example.test',
  ) === 'https://example.test/contact',
  'third-party analytics URLs drop both query strings and fragments',
);
check(
  sanitizeAnalyticsUrl(
    'https://example.test/contact/thank-you/extended-scope',
    'https://example.test',
  ) === null,
  'third-party analytics excludes budget-coded quote receipt paths',
);
check(
  sanitizeAnalyticsUrl('https://other.test/contact', 'https://example.test') === null,
  'third-party analytics cannot send another origin as a page URL',
);
check(
  sanitizeAnalyticsUrl(
    'https://example.test/admin/../contact?token=private',
    'https://example.test',
  ) === 'https://example.test/contact',
  'third-party analytics uses the canonical eligible path only',
);
check(
  sanitizeAnalyticsUrl(null, 'https://example.test') === null,
  'non-string analytics URLs are rejected',
);
check(
  sanitizeAnalyticsUrl('/contact', 'not a valid origin') === null,
  'malformed analytics origins are rejected safely',
);
check(sanitizeLandingPath(null) === undefined, 'non-string landing paths are rejected');
check(
  sanitizeLandingPath('/services/customer-record-123') === undefined,
  'unknown landing routes are not eligible for attribution',
);
check(
  sanitizeReferrerHost(null) === null && sanitizeReferrerHost('   ') === null,
  'missing and blank referrers remain absent',
);
check(
  isSafeAnalyticsId('00000000-0000-4000-8000-000000000001'),
  'generated UUID analytics identifiers are accepted',
);
check(
  isSafeAnalyticsId('my4sp46u-2wh89g841r'),
  'generated fallback analytics identifiers are accepted',
);
check(!isSafeAnalyticsId('person@example.com'), 'personal text is not accepted as an analytics ID');
check(
  !isSafeAnalyticsId('e2e-session-001'),
  'arbitrary session labels are not accepted as analytics IDs',
);
check(
  sanitizeReferrerHost('www.google.com') === 'google.com',
  'known referrers are reduced to the approved root host',
);
check(
  sanitizeReferrerHost('customer-12345678.example.test') === 'other',
  'unknown referrer hosts are collapsed instead of stored verbatim',
);
check(
  sanitizeCampaignValue('launch-2026') === 'launch-2026',
  'short campaign slugs remain available for attribution',
);
check(
  sanitizeCampaignValue('person@example.com') === null,
  'email-shaped campaign values are discarded',
);
check(
  sanitizeCampaignValue('+234-802-123-4567') === null,
  'phone-shaped campaign values are discarded',
);
check(
  sanitizeCampaignValue('customer-12345678') === null,
  'long digit runs embedded in campaign slugs are discarded',
);
check(
  sanitizeCampaignValue('spring campaign') === null,
  'campaign values outside the slug format are discarded',
);
check(
  sanitizeCampaignValue('00000000-0000-4000-8000-000000000001') === null,
  'opaque UUID-like campaign values are discarded',
);
check(
  sanitizeCampaignValue('a'.repeat(48)) === null,
  'opaque token-like campaign values are discarded',
);
const safeAttribution = attributionSchema.parse({
  source: 'google',
  medium: 'cpc',
  campaign: 'spring_launch_2026',
  content: 'person@example.com',
  term: 'John Doe',
  landing: '/contact?email=person@example.com&token=private',
  capturedAt: '2026-12-06T12:00:00Z',
});
check(safeAttribution.source === 'google', 'safe campaign source is retained');
check(safeAttribution.content === undefined, 'personal query values are dropped from attribution');
check(safeAttribution.term === undefined, 'free-form search terms are dropped from attribution');
check(safeAttribution.landing === '/contact', 'attribution landing stores only the pathname');
const migratedAttribution = sanitizeStoredAttribution({
  source: 'google',
  content: 'private customer note',
  landing: '/contact?email=person@example.com&token=private',
  reference: 'https://example.test/private',
});
check(
  migratedAttribution?.landing === '/contact',
  'legacy stored landing queries are stripped before reuse',
);
check(
  migratedAttribution?.content === undefined &&
    !Object.hasOwn(migratedAttribution ?? {}, 'reference'),
  'unsafe and unknown legacy attribution fields are removed',
);
const parsedAttribution = parseAttribution(
  {
    utm_source: 'linkedin',
    utm_medium: 'social',
    utm_campaign: 'launch-2026',
    utm_term: 'person@example.com',
  },
  '/services/software?email=person@example.com',
);
check(parsedAttribution?.term === undefined, 'PII-like UTM terms are not retained');
check(
  parsedAttribution?.landing === '/services/software',
  'landing query is stripped before storage',
);

/* Consent remains fail-closed when there is no browser storage at all. */
clearAnalyticsTrackingData();
saveAnalyticsConsent('accepted');
check(!analyticsConsentGranted(), 'server-side consent storage cannot grant analytics');

/* Consent withdrawal remains effective when localStorage cannot replace stale acceptance. */
const consentStorage = new Map<string, string>([[ANALYTICS_CONSENT_KEY, 'accepted']]);
const sessionStorage = new Map<string, string>([
  ['kerifem-attribution-v1', '{"campaign":"launch-2026"}'],
]);
let rejectConsentWrite = false;
const fakeStorage = (values: Map<string, string>, local = false) =>
  ({
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key: string) => values.get(key) ?? null,
    key: (index: number) => [...values.keys()][index] ?? null,
    removeItem: (key: string) => values.delete(key),
    setItem: (key: string, value: string) => {
      if (local && rejectConsentWrite && key === ANALYTICS_CONSENT_KEY) {
        throw new Error('simulated storage quota failure');
      }
      values.set(key, String(value));
    },
  }) as Storage;
const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
Object.defineProperty(globalThis, 'window', {
  configurable: true,
  value: {
    localStorage: fakeStorage(consentStorage, true),
    sessionStorage: fakeStorage(sessionStorage),
    dispatchEvent: () => true,
  } as unknown as Window,
});
try {
  check(analyticsConsentGranted(), 'stored analytics acceptance is read normally');
  rejectConsentWrite = true;
  saveAnalyticsConsent('declined');
  check(
    readAnalyticsConsent() === 'declined' && !analyticsConsentGranted(),
    'failed consent writes cannot leave stale acceptance active',
  );
  check(
    readClientAttribution() === undefined && !sessionStorage.has('kerifem-attribution-v1'),
    'failed consent withdrawal blocks attribution and clears its stored value',
  );
} finally {
  rejectConsentWrite = false;
  if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
  else Reflect.deleteProperty(globalThis, 'window');
  readAnalyticsConsent('declined');
}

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
