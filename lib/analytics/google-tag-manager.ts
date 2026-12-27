import { EVENT_ALLOWLIST } from './aggregate';
import { analyticsConsentGranted } from './consent';
import {
  GTM_CONTAINER_ID,
  GTM_DATA_LAYER_EVENT,
  GTM_PRODUCTION_ORIGIN,
  GTM_SCRIPT_ID,
  type GtmConsentState,
} from './gtm-contract';
import {
  isSafeAnalyticsPath,
  sanitizeCampaignValue,
  sanitizeReferrerHost,
  type CampaignField,
} from './privacy';
import { services } from '../services';

const DENIED_CONSENT = {
  analytics_storage: 'denied',
  ad_storage: 'denied',
  ad_user_data: 'denied',
  ad_personalization: 'denied',
} as const;
const GRANTED_CONSENT = { ...DENIED_CONSENT, analytics_storage: 'granted' } as const;
const ALLOWED_SERVICES = new Set<string>(services.map(([id]) => id));

export type GoogleTagManagerEvent = {
  event: string;
  path: string;
  service?: string;
  scrollDepth?: number;
  engagementMs?: number;
  referrerHost?: unknown;
  campaign?: Partial<Record<CampaignField, unknown>>;
};

type ExistingGoogleScripts = {
  directGtag: boolean;
  containerIds: Map<string, number>;
};

/** This production container must never receive events from local or preview origins. */
export function isGtmProductionOrigin(origin: unknown): origin is string {
  return origin === GTM_PRODUCTION_ORIGIN;
}

function inspectGoogleScripts(): ExistingGoogleScripts {
  const result: ExistingGoogleScripts = { directGtag: false, containerIds: new Map() };
  if (typeof window === 'undefined' || typeof document === 'undefined') return result;

  for (const script of Array.from(document.querySelectorAll<HTMLScriptElement>('script[src]'))) {
    const source = script.src || script.getAttribute('src') || '';
    if (!source) continue;
    try {
      const url = new URL(source, window.location.origin);
      if (!['www.googletagmanager.com', 'googletagmanager.com'].includes(url.hostname)) continue;
      if (url.pathname === '/gtag/js') result.directGtag = true;
      if (url.pathname === '/gtm.js') {
        const id = url.searchParams.get('id');
        if (id) result.containerIds.set(id, (result.containerIds.get(id) ?? 0) + 1);
      }
    } catch {
      // A malformed script URL is not an approved Google tag implementation.
    }
  }
  return result;
}

function hasConflictingGoogleImplementation(): boolean {
  const scripts = inspectGoogleScripts();
  if (scripts.directGtag) return true;
  if ([...scripts.containerIds.keys()].some((id) => id !== GTM_CONTAINER_ID)) return true;
  if ([...scripts.containerIds.values()].some((count) => count > 1)) return true;
  if (scripts.containerIds.has(GTM_CONTAINER_ID) && !window.__kerifemGtmScriptAdded) return true;
  if (window.dataLayer && !window.__kerifemGtmLayerInitialized) return true;
  if (
    typeof window.gtag === 'function' &&
    !window.__kerifemGtmLayerInitialized &&
    !window.__kerifemGtmScriptAdded
  ) {
    return true;
  }
  return false;
}

function initializeDataLayer(): boolean {
  if (typeof window === 'undefined' || !isGtmProductionOrigin(window.location.origin)) return false;
  if (!Array.isArray(window.dataLayer)) window.dataLayer = [];
  if (typeof window.gtag !== 'function') {
    window.gtag = (...args: unknown[]) => {
      window.dataLayer?.push(args);
    };
  }
  return true;
}

function queueConsentState(state: GtmConsentState): boolean {
  if (typeof window === 'undefined' || !isGtmProductionOrigin(window.location.origin)) return false;
  if (state === 'denied' && !window.__kerifemGtmLayerInitialized) return false;
  if (hasConflictingGoogleImplementation() || !initializeDataLayer()) return false;

  const gtag = window.gtag;
  if (!gtag || !window.dataLayer) return false;

  if (!window.__kerifemGtmLayerInitialized) {
    gtag('consent', 'default', DENIED_CONSENT);
    window.__kerifemGtmLayerInitialized = true;
    window.__kerifemGtmConsentState = 'denied';
  }
  if (window.__kerifemGtmConsentState !== state) {
    gtag('consent', 'update', state === 'granted' ? GRANTED_CONSENT : DENIED_CONSENT);
    window.__kerifemGtmConsentState = state;
  }
  if (!window.__kerifemGtmStartQueued) {
    window.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
    window.__kerifemGtmStartQueued = true;
  }
  return true;
}

/**
 * Load the official GTM container only after explicit consent, on an allowlisted
 * public route, and on the exact production origin. There is deliberately no
 * noscript iframe: that would transmit before the consent manager can run.
 */
export function loadGoogleTagManager(path: unknown): boolean {
  if (
    typeof window === 'undefined' ||
    typeof document === 'undefined' ||
    !document.head ||
    !analyticsConsentGranted() ||
    !isGtmProductionOrigin(window.location.origin) ||
    !isSafeAnalyticsPath(path)
  ) {
    return false;
  }

  if (window.__kerifemGtmScriptAdded) return queueConsentState('granted');

  const existing = inspectGoogleScripts();
  if (existing.directGtag || existing.containerIds.size > 0) return false;
  if (!queueConsentState('granted')) return false;

  const script = document.createElement('script');
  script.id = GTM_SCRIPT_ID;
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtm.js?id=${GTM_CONTAINER_ID}`;
  script.referrerPolicy = 'origin';
  script.dataset.kerifemGtm = 'consent-gated';

  try {
    window.__kerifemGtmScriptAdded = true;
    document.head.appendChild(script);
    return true;
  } catch {
    window.__kerifemGtmScriptAdded = false;
    return false;
  }
}

/** Keep GTM consent synchronized with the consent choice and the route allowlist. */
export function syncGoogleTagManager(consentEnabled: boolean, path: unknown): boolean {
  if (typeof window === 'undefined' || !isGtmProductionOrigin(window.location.origin)) return false;
  if (!consentEnabled || !isSafeAnalyticsPath(path)) {
    queueConsentState('denied');
    return false;
  }
  return loadGoogleTagManager(path);
}

/** Send only screened, consented event data to the GTM data layer. */
export function pushGoogleTagManagerEvent(payload: GoogleTagManagerEvent): boolean {
  if (
    typeof window === 'undefined' ||
    !analyticsConsentGranted() ||
    !isGtmProductionOrigin(window.location.origin) ||
    !isSafeAnalyticsPath(payload.path) ||
    !EVENT_ALLOWLIST.has(payload.event) ||
    !loadGoogleTagManager(payload.path) ||
    !queueConsentState('granted')
  ) {
    return false;
  }

  const eventName = payload.event === 'pageview' ? 'page_view' : payload.event;
  const referrerHost = sanitizeReferrerHost(payload.referrerHost);
  const event: Record<string, string | number> = {
    event: GTM_DATA_LAYER_EVENT,
    analytics_event: eventName,
    page_location: `${window.location.origin}${payload.path}`,
    page_path: payload.path,
    page_referrer: referrerHost && referrerHost !== 'other' ? `https://${referrerHost}/` : '',
  };

  if (referrerHost) event.referrer_host = referrerHost;
  if (payload.service && ALLOWED_SERVICES.has(payload.service)) event.service = payload.service;

  const campaignParams: Array<[CampaignField, string, number]> = [
    ['source', 'campaign_source', 80],
    ['medium', 'campaign_medium', 80],
    ['campaign', 'campaign_name', 80],
    ['content', 'campaign_content', 80],
    ['term', 'campaign_term', 40],
  ];
  for (const [field, key, maxLength] of campaignParams) {
    const value = sanitizeCampaignValue(payload.campaign?.[field], maxLength, field);
    if (value) event[key] = value;
  }

  if (typeof payload.scrollDepth === 'number' && Number.isFinite(payload.scrollDepth)) {
    event.scroll_depth = Math.min(100, Math.max(0, Math.round(payload.scrollDepth)));
  }
  if (typeof payload.engagementMs === 'number' && Number.isFinite(payload.engagementMs)) {
    event.engagement_time_msec = Math.min(3600000, Math.max(0, Math.round(payload.engagementMs)));
  }

  window.dataLayer?.push(event);
  return true;
}
