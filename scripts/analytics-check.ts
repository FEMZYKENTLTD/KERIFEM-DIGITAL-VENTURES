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
import {
  isGtmProductionOrigin,
  loadGoogleTagManager,
  pushGoogleTagManagerEvent,
  syncGoogleTagManager,
} from '../lib/analytics/google-tag-manager';
import {
  attribution as readAnalyticsAttribution,
  track as trackAnalyticsEvent,
} from '../lib/analytics/client';
import {
  GTM_CONTAINER_ID,
  GTM_DATA_LAYER_EVENT,
  GTM_PRODUCTION_ORIGIN,
} from '../lib/analytics/gtm-contract';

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

/* Server rendering and incomplete DOMs never initialize the browser container. */
const windowBeforeNoDom = Object.getOwnPropertyDescriptor(globalThis, 'window');
const documentBeforeNoDom = Object.getOwnPropertyDescriptor(globalThis, 'document');
try {
  Reflect.deleteProperty(globalThis, 'window');
  Reflect.deleteProperty(globalThis, 'document');
  check(
    !loadGoogleTagManager('/contact') &&
      !syncGoogleTagManager(true, '/contact') &&
      !pushGoogleTagManagerEvent({ event: 'pageview', path: '/contact' }),
    'GTM APIs fail closed when the browser window is unavailable',
  );
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { location: { origin: GTM_PRODUCTION_ORIGIN } },
  });
  check(
    !loadGoogleTagManager('/contact'),
    'GTM does not initialize when the browser document is unavailable',
  );
} finally {
  if (windowBeforeNoDom) Object.defineProperty(globalThis, 'window', windowBeforeNoDom);
  else Reflect.deleteProperty(globalThis, 'window');
  if (documentBeforeNoDom) Object.defineProperty(globalThis, 'document', documentBeforeNoDom);
  else Reflect.deleteProperty(globalThis, 'document');
}

/* GTM loader is opt-in, production-origin-only, single-install, and data-minimized. */
check(isGtmProductionOrigin(GTM_PRODUCTION_ORIGIN), 'official GA4 production origin is recognized');
check(
  !isGtmProductionOrigin('https://kerifem-preview.vercel.app'),
  'Vercel preview origins cannot load the production GTM container',
);
type FakeScript = {
  id: string;
  async: boolean;
  src: string;
  referrerPolicy: string;
  dataset: Record<string, string>;
  getAttribute: (name: string) => string | null;
};
const fakeScript = (src = ''): FakeScript => {
  const script: FakeScript = {
    id: '',
    async: false,
    src,
    referrerPolicy: '',
    dataset: {},
    getAttribute: (name) => (name === 'src' ? script.src : null),
  };
  return script;
};
const fakeDocument = (scripts: FakeScript[], cookies: Map<string, string>): Document =>
  ({
    head: {
      appendChild: (node: Node) => {
        scripts.push(node as unknown as FakeScript);
        return node;
      },
    },
    createElement: () => fakeScript() as unknown as HTMLElement,
    querySelectorAll: (selector: string) =>
      (selector === 'script[src]' ? scripts : []) as unknown as NodeListOf<Element>,
    get cookie() {
      return [...cookies.entries()].map(([name, value]) => `${name}=${value}`).join('; ');
    },
    set cookie(value: string) {
      const pair = value.split(';')[0] ?? '';
      const separator = pair.indexOf('=');
      if (separator < 1) return;
      const name = pair.slice(0, separator).trim();
      const cookieValue = pair.slice(separator + 1);
      if (/max-age\s*=\s*0/i.test(value)) cookies.delete(name);
      else cookies.set(name, cookieValue);
    },
  }) as unknown as Document;
const dataLayerQueue = (): unknown[] => {
  const queue = Reflect.get(window, 'dataLayer');
  return Array.isArray(queue) ? (queue as unknown[]) : [];
};
const previousWindowForGtm = Object.getOwnPropertyDescriptor(globalThis, 'window');
const previousDocumentForGtm = Object.getOwnPropertyDescriptor(globalThis, 'document');
const previousNavigatorForGtm = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
const scriptWithOnlySrcAttribute = fakeScript();
scriptWithOnlySrcAttribute.getAttribute = (name) =>
  name === 'src' ? 'https://www.googletagmanager.com/gtm.js?id=GTM-OTHER' : null;
const conflictingScripts = [
  fakeScript('https://www.googletagmanager.com/gtag/js?id=G-M95LVKWDYW'),
  fakeScript(''),
  fakeScript('https://analytics.example.test/analytics.js'),
  fakeScript('http://['),
  scriptWithOnlySrcAttribute,
];
Object.defineProperty(globalThis, 'window', {
  configurable: true,
  value: {
    location: {
      origin: GTM_PRODUCTION_ORIGIN,
      protocol: 'https:',
      hostname: 'kerifem-digital-ventures.vercel.app',
    },
    localStorage: fakeStorage(new Map([[ANALYTICS_CONSENT_KEY, 'accepted']]), true),
    sessionStorage: fakeStorage(new Map()),
    dispatchEvent: () => true,
  } as unknown as Window,
});
Object.defineProperty(globalThis, 'document', {
  configurable: true,
  value: fakeDocument(conflictingScripts, new Map()),
});
try {
  const conflictingScriptCount = conflictingScripts.length;
  check(
    !loadGoogleTagManager('/contact') && conflictingScripts.length === conflictingScriptCount,
    'a pre-existing direct gtag.js implementation prevents duplicate Google tags',
  );
  check(
    Reflect.get(window, 'dataLayer') === undefined,
    'a conflicting direct tag does not initialize the GTM data layer',
  );

  conflictingScripts.length = 0;
  Reflect.set(window, 'dataLayer', []);
  check(
    !loadGoogleTagManager('/contact') && conflictingScripts.length === 0,
    'a pre-existing data layer without this app ownership marker fails closed',
  );
  Reflect.set(window, 'dataLayer', undefined);
  conflictingScripts.push(fakeScript('https://www.googletagmanager.com/gtm.js?id=GTM-OTHER'));
  check(
    !loadGoogleTagManager('/contact') && conflictingScripts.length === 1,
    'a different GTM container is not loaded alongside the official container',
  );

  conflictingScripts.length = 0;
  Reflect.set(window, 'dataLayer', undefined);
  Reflect.set(window, 'gtag', () => undefined);
  check(
    !loadGoogleTagManager('/contact'),
    'an existing gtag function without this app ownership marker fails closed',
  );
  Reflect.set(window, 'gtag', undefined);
  Reflect.set(window.location, 'origin', 'https://kerifem-preview.vercel.app');
  check(
    !loadGoogleTagManager('/contact'),
    'the production GTM container is never loaded on a preview origin',
  );
  Reflect.set(window.location, 'origin', GTM_PRODUCTION_ORIGIN);

  const originalAppendChild = document.head.appendChild;
  document.head.appendChild = (() => {
    throw new Error('simulated script insertion failure');
  }) as typeof document.head.appendChild;
  check(
    !loadGoogleTagManager('/contact') && Reflect.get(window, '__kerifemGtmScriptAdded') === false,
    'a container insertion error fails safely and clears the installed flag',
  );
  document.head.appendChild = originalAppendChild;
  check(
    loadGoogleTagManager('/contact') && conflictingScripts.length === 1,
    'a later consented retry can insert the container after a transient failure',
  );
} finally {
  if (previousWindowForGtm) Object.defineProperty(globalThis, 'window', previousWindowForGtm);
  else Reflect.deleteProperty(globalThis, 'window');
  if (previousDocumentForGtm) Object.defineProperty(globalThis, 'document', previousDocumentForGtm);
  else Reflect.deleteProperty(globalThis, 'document');
}

const gtmLocal = new Map<string, string>();
const gtmSession = new Map<string, string>();
const gtmScripts: FakeScript[] = [];
const gtmCookies = new Map<string, string>([
  ['_ga', 'GA1.2.synthetic'],
  ['_ga_ABC123', 'GS1.1.synthetic'],
  ['_gcl_au', 'synthetic'],
  ['site_preference', 'keep'],
]);
Object.defineProperty(globalThis, 'window', {
  configurable: true,
  value: {
    location: {
      origin: GTM_PRODUCTION_ORIGIN,
      protocol: 'https:',
      hostname: 'kerifem-digital-ventures.vercel.app',
      pathname: '/contact',
      search:
        '?utm_source=google&utm_medium=cpc&utm_campaign=launch-2026&utm_content=person%40example.com&utm_term=John%20Doe&email=private%40example.com',
    },
    localStorage: fakeStorage(gtmLocal, true),
    sessionStorage: fakeStorage(gtmSession),
    dispatchEvent: () => true,
  } as unknown as Window,
});
const firstPartyBeacons: Array<{ url: string | URL; body?: BodyInit | null }> = [];
const gtmDocument = fakeDocument(gtmScripts, gtmCookies);
Object.defineProperty(gtmDocument, 'referrer', {
  configurable: true,
  value: 'https://www.google.com/search?q=private%40example.com',
});
Object.defineProperty(globalThis, 'document', {
  configurable: true,
  value: gtmDocument,
});
Object.defineProperty(globalThis, 'navigator', {
  configurable: true,
  value: {
    sendBeacon: (url: string | URL, body?: BodyInit | null) => {
      firstPartyBeacons.push({ url, body });
      return true;
    },
  } as Navigator,
});
try {
  check(
    !syncGoogleTagManager(false, '/contact') &&
      !loadGoogleTagManager('/contact') &&
      !pushGoogleTagManagerEvent({ event: 'pageview', path: '/contact' }),
    'GTM loader and event bridge remain idle before consent',
  );
  check(
    Reflect.get(window, 'dataLayer') === undefined && gtmScripts.length === 0,
    'no pre-consent data layer or GTM script is created',
  );
  check(
    Object.values(readAnalyticsAttribution()).every((value) => value === undefined),
    'campaign attribution is not exposed by the client before consent',
  );

  saveAnalyticsConsent('accepted');
  const landingCampaign = readAnalyticsAttribution();
  check(
    landingCampaign.utmSource === 'google' &&
      landingCampaign.utmMedium === 'cpc' &&
      landingCampaign.utmCampaign === 'launch-2026' &&
      landingCampaign.utmContent === undefined &&
      landingCampaign.utmTerm === undefined,
    'first-page campaign values are available after consent and PII-like values are screened',
  );
  check(
    syncGoogleTagManager(true, '/contact'),
    'GTM loads after explicit acceptance on a safe route',
  );
  check(gtmScripts.length === 1, 'exactly one GTM container script is installed');
  check(
    gtmScripts[0]?.src === `https://www.googletagmanager.com/gtm.js?id=${GTM_CONTAINER_ID}` &&
      gtmScripts[0]?.referrerPolicy === 'origin',
    'official container URL is loaded with a reduced referrer policy',
  );
  const queued = dataLayerQueue();
  const consentCommands = queued.filter((entry): entry is unknown[] => Array.isArray(entry));
  check(
    consentCommands[0]?.[0] === 'consent' &&
      consentCommands[0]?.[1] === 'default' &&
      (consentCommands[0]?.[2] as Record<string, string>)?.analytics_storage === 'denied',
    'Google Consent Mode defaults to denied before GTM initialization',
  );
  check(
    consentCommands[1]?.[0] === 'consent' &&
      consentCommands[1]?.[1] === 'update' &&
      (consentCommands[1]?.[2] as Record<string, string>)?.analytics_storage === 'granted',
    'explicit opt-in grants analytics_storage while advertising consent stays denied',
  );

  check(
    pushGoogleTagManagerEvent({
      event: 'pageview',
      path: '/contact',
      service: 'ai',
      scrollDepth: 50,
      engagementMs: 4200,
      referrerHost: 'www.google.com',
      campaign: {
        source: 'google',
        medium: 'cpc',
        campaign: 'launch-2026',
        content: 'person@example.com',
        term: 'John Doe',
      },
    }),
    'consented page view queues one sanitized GTM event',
  );
  const gtmEvent = dataLayerQueue().find(
    (entry): entry is Record<string, unknown> =>
      entry !== null &&
      typeof entry === 'object' &&
      !Array.isArray(entry) &&
      'event' in entry &&
      entry.event === GTM_DATA_LAYER_EVENT,
  );
  check(
    gtmEvent?.analytics_event === 'page_view' &&
      gtmEvent.page_location === `${GTM_PRODUCTION_ORIGIN}/contact` &&
      gtmEvent.page_path === '/contact' &&
      gtmEvent.page_referrer === 'https://google.com/',
    'GA4 page view uses only canonical path and approved referrer host',
  );
  check(
    gtmEvent?.campaign_source === 'google' &&
      gtmEvent.campaign_medium === 'cpc' &&
      gtmEvent.campaign_name === 'launch-2026' &&
      !Object.hasOwn(gtmEvent ?? {}, 'campaign_content') &&
      !Object.hasOwn(gtmEvent ?? {}, 'campaign_term'),
    'only screened campaign labels reach the GTM data layer',
  );
  check(
    gtmEvent?.service === 'ai' &&
      gtmEvent.scroll_depth === 50 &&
      gtmEvent.engagement_time_msec === 4200 &&
      !Object.hasOwn(gtmEvent ?? {}, 'sessionId') &&
      !Object.hasOwn(gtmEvent ?? {}, 'visitorId'),
    'GTM event values are bounded and contain no first-party identifiers',
  );
  check(
    pushGoogleTagManagerEvent({
      event: 'form_start',
      path: '/contact',
      referrerHost: 'customer-123.private.example.test',
    }),
    'allowlisted non-pageview event is forwarded',
  );
  const sanitizedReferrerEvent = dataLayerQueue().find(
    (entry): entry is Record<string, unknown> =>
      entry !== null &&
      typeof entry === 'object' &&
      !Array.isArray(entry) &&
      'event' in entry &&
      entry.event === GTM_DATA_LAYER_EVENT &&
      (entry as Record<string, unknown>).analytics_event === 'form_start',
  );
  check(
    sanitizedReferrerEvent?.page_referrer === '' &&
      sanitizedReferrerEvent.referrer_host === 'other',
    'unknown referrer values are reduced without exposing a raw hostname',
  );

  const gtmEventCount = () =>
    dataLayerQueue().filter(
      (entry) =>
        entry &&
        typeof entry === 'object' &&
        !Array.isArray(entry) &&
        'event' in entry &&
        entry.event === GTM_DATA_LAYER_EVENT,
    ).length;
  const countBeforeClientTrack = gtmEventCount();
  trackAnalyticsEvent({ event: 'pageview', path: '/contact' });
  const clientTrackEvents = dataLayerQueue().filter(
    (entry): entry is Record<string, unknown> =>
      entry !== null &&
      typeof entry === 'object' &&
      !Array.isArray(entry) &&
      'event' in entry &&
      entry.event === GTM_DATA_LAYER_EVENT,
  );
  const clientTrackEvent = clientTrackEvents.at(-1);
  check(
    gtmEventCount() === countBeforeClientTrack + 1 &&
      clientTrackEvent?.analytics_event === 'page_view' &&
      clientTrackEvent.page_path === '/contact' &&
      clientTrackEvent.campaign_source === 'google' &&
      clientTrackEvent.page_referrer === 'https://google.com/' &&
      !Object.hasOwn(clientTrackEvent ?? {}, 'utmSource') &&
      !Object.hasOwn(clientTrackEvent ?? {}, 'visitorId'),
    'first-party tracker forwards exactly one sanitized SPA page view to GTM',
  );
  check(
    firstPartyBeacons.length === 1 && firstPartyBeacons[0]?.url === '/api/analytics/collect',
    'adding GTM forwarding preserves the existing first-party collector request',
  );

  const eventCountBeforeAdminRoutes = gtmEventCount();
  check(
    !pushGoogleTagManagerEvent({ event: 'form_submit', path: '/admin/analytics' }),
    'admin events are excluded from GTM',
  );
  check(
    !pushGoogleTagManagerEvent({ event: 'pageview', path: '/unlisted-public-route' }),
    'unknown public routes are excluded from GTM',
  );
  check(
    gtmEventCount() === eventCountBeforeAdminRoutes,
    'admin and unknown routes add no GTM events',
  );

  const priorConsent = window.__kerifemGtmConsentState;
  check(
    !syncGoogleTagManager(true, '/contact/thank-you/open-brief'),
    'budget-coded receipt routes are excluded from GTM',
  );
  check(
    window.__kerifemGtmConsentState === 'denied' && priorConsent === 'granted',
    'excluded SPA routes revoke analytics consent in GTM',
  );
  check(syncGoogleTagManager(true, '/contact'), 'safe SPA route restores analytics consent');

  Reflect.set(window, '__kerifemGtmScriptAdded', false);
  check(
    !syncGoogleTagManager(false, '/contact'),
    'a pre-existing container without this app ownership marker fails closed on withdrawal',
  );
  Reflect.set(window, '__kerifemGtmScriptAdded', true);

  const lateDirectGtag = fakeScript('https://www.googletagmanager.com/gtag/js?id=G-M95LVKWDYW');
  gtmScripts.push(lateDirectGtag);
  check(
    !syncGoogleTagManager(true, '/contact'),
    'a late direct gtag.js script blocks duplicate Google measurement',
  );
  gtmScripts.pop();

  const lateOtherContainer = fakeScript('https://www.googletagmanager.com/gtm.js?id=GTM-OTHER');
  gtmScripts.push(lateOtherContainer);
  check(
    !syncGoogleTagManager(true, '/contact'),
    'a late second GTM container blocks duplicate Google measurement',
  );
  gtmScripts.pop();

  const duplicateScript = fakeScript(
    `https://www.googletagmanager.com/gtm.js?id=${GTM_CONTAINER_ID}`,
  );
  gtmScripts.push(duplicateScript);
  check(!syncGoogleTagManager(true, '/contact'), 'duplicate GTM container script fails closed');
  gtmScripts.pop();
  check(
    syncGoogleTagManager(true, '/contact'),
    'existing single container remains usable after duplicate is removed',
  );

  const eventCountBeforeRejectedPaths = gtmEventCount();
  check(
    !pushGoogleTagManagerEvent({ event: 'pageview', path: '/contact?email=person@example.com' }) &&
      !pushGoogleTagManagerEvent({ event: 'pageview', path: '/contact/thank-you/open-brief' }) &&
      !syncGoogleTagManager(true, '/contact/thank-you/open-brief'),
    'query-bearing and budget-coded paths do not reach GTM',
  );
  check(
    gtmEventCount() === eventCountBeforeRejectedPaths,
    'excluded-route transitions emit no GA4 event',
  );
  check(
    syncGoogleTagManager(true, '/services/ai') && gtmScripts.length === 1,
    'returning to a safe SPA route restores consent without loading a duplicate container',
  );

  gtmLocal.set('kerifem-analytics-visitor-v1', 'synthetic-visitor');
  gtmSession.set('kerifem-analytics-session-v1', 'synthetic-session');
  gtmSession.set('kerifem-attribution-v1', '{"campaign":"launch-2026"}');
  gtmLocal.set('_ga', 'GA1.2.synthetic');
  gtmLocal.set('_ga_ABC123', 'GS1.1.synthetic');
  gtmSession.set('_gcl_au', 'synthetic');
  saveAnalyticsConsent('declined');
  syncGoogleTagManager(false, '/services/ai');
  check(
    !analyticsConsentGranted() &&
      !pushGoogleTagManagerEvent({ event: 'pageview', path: '/services/ai' }),
    'withdrawal denies the GTM bridge and prevents subsequent analytics events',
  );
  check(
    !gtmLocal.has('kerifem-analytics-visitor-v1') &&
      !gtmSession.has('kerifem-analytics-session-v1') &&
      !gtmSession.has('kerifem-attribution-v1') &&
      !gtmLocal.has('_ga') &&
      !gtmLocal.has('_ga_ABC123') &&
      !gtmSession.has('_gcl_au'),
    'withdrawal removes app tracking keys and known GA storage keys',
  );
  check(
    !gtmCookies.has('_ga') &&
      !gtmCookies.has('_ga_ABC123') &&
      !gtmCookies.has('_gcl_au') &&
      gtmCookies.has('site_preference'),
    'withdrawal expires Google analytics cookies without clearing unrelated preferences',
  );
  check(
    !dataLayerQueue().some(
      (entry) =>
        entry &&
        typeof entry === 'object' &&
        !Array.isArray(entry) &&
        'event' in entry &&
        entry.event === GTM_DATA_LAYER_EVENT,
    ),
    'withdrawal removes queued application GTM events',
  );
} finally {
  if (previousWindowForGtm) Object.defineProperty(globalThis, 'window', previousWindowForGtm);
  else Reflect.deleteProperty(globalThis, 'window');
  if (previousDocumentForGtm) Object.defineProperty(globalThis, 'document', previousDocumentForGtm);
  else Reflect.deleteProperty(globalThis, 'document');
  if (previousNavigatorForGtm)
    Object.defineProperty(globalThis, 'navigator', previousNavigatorForGtm);
  else Reflect.deleteProperty(globalThis, 'navigator');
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
