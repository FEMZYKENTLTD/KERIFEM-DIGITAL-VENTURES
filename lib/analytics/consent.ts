import { GTM_DATA_LAYER_EVENT } from './gtm-contract';

export const ANALYTICS_CONSENT_KEY = 'kerifem-analytics-consent-v1';
export const ANALYTICS_CONSENT_CHANGE_EVENT = 'kerifem-analytics-consent-change';
export type AnalyticsConsentChoice = 'accepted' | 'declined';

let volatileChoice: AnalyticsConsentChoice | null = null;
let volatileChoiceWriteFailed = false;

const TRACKING_STORAGE_KEYS = [
  'kerifem-analytics-session-v1',
  'kerifem-analytics-visitor-v1',
  'kerifem-analytics-scroll-v1',
  'kerifem-attribution-v1',
];

const GOOGLE_ANALYTICS_STORAGE_KEY = /^_(?:ga(?:_|$)|gid$|gat(?:_|$)|gcl_)/i;
const GOOGLE_ANALYTICS_COOKIE = /^_(?:ga(?:_|$)|gid$|gat(?:_|$)|gcl_)/i;

function clearGoogleAnalyticsStorage(storage: Storage): void {
  try {
    for (let index = storage.length - 1; index >= 0; index -= 1) {
      const key = storage.key(index);
      if (key && GOOGLE_ANALYTICS_STORAGE_KEY.test(key)) storage.removeItem(key);
    }
  } catch {
    // Browser storage may be blocked independently for each storage area.
  }
}

function clearGoogleAnalyticsCookies(): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  try {
    const names = new Set(
      document.cookie
        .split(';')
        .map((cookie) => cookie.split('=')[0]?.trim())
        .filter((name): name is string => Boolean(name && GOOGLE_ANALYTICS_COOKIE.test(name))),
    );
    const secure = window.location.protocol === 'https:' ? '; Secure' : '';
    for (const name of names) {
      document.cookie = `${name}=; Max-Age=0; Path=/; SameSite=Lax${secure}`;
      const hostname = window.location.hostname;
      if (hostname && hostname !== 'localhost' && !hostname.includes(':')) {
        document.cookie = `${name}=; Max-Age=0; Path=/; Domain=${hostname}; SameSite=Lax${secure}`;
      }
    }
  } catch {
    // Cookie deletion is best-effort; consent is still revoked and tracking stops.
  }
}

function clearQueuedGtmEvents(): void {
  try {
    const queue = window.dataLayer;
    if (!Array.isArray(queue)) return;
    for (let index = queue.length - 1; index >= 0; index -= 1) {
      const entry = queue[index];
      if (
        entry &&
        typeof entry === 'object' &&
        !Array.isArray(entry) &&
        'event' in entry &&
        entry.event === GTM_DATA_LAYER_EVENT
      ) {
        queue.splice(index, 1);
      }
    }
  } catch {
    // A partially initialized tag manager must not block consent withdrawal.
  }
}

export function clearAnalyticsTrackingData(): void {
  if (typeof window === 'undefined') return;
  for (const key of TRACKING_STORAGE_KEYS) {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // Best effort: analytics remains disabled when storage is unavailable.
    }
    try {
      window.sessionStorage.removeItem(key);
    } catch {
      // Each browser storage area can be blocked independently.
    }
  }
  try {
    clearGoogleAnalyticsStorage(window.localStorage);
  } catch {
    // localStorage access itself can throw in privacy-restricted contexts.
  }
  try {
    clearGoogleAnalyticsStorage(window.sessionStorage);
  } catch {
    // sessionStorage access itself can throw in privacy-restricted contexts.
  }
  clearGoogleAnalyticsCookies();
  clearQueuedGtmEvents();
}

function isChoice(value: string | null): value is AnalyticsConsentChoice {
  return value === 'accepted' || value === 'declined';
}

/** No analytics runs until explicit opt-in. Storage failures stay fail-closed. */
export function readAnalyticsConsent(
  storageEventValue?: string | null,
): AnalyticsConsentChoice | null {
  if (storageEventValue !== undefined) {
    // A storage event represents a decision made in another tab and supersedes any
    // tab-local fallback retained after a failed localStorage write.
    volatileChoice = null;
    volatileChoiceWriteFailed = false;
    return isChoice(storageEventValue) ? storageEventValue : null;
  }
  if (typeof window === 'undefined') return null;
  if (volatileChoiceWriteFailed) return volatileChoice;
  try {
    const value = window.localStorage.getItem(ANALYTICS_CONSENT_KEY);
    return isChoice(value) ? value : volatileChoice;
  } catch {
    return volatileChoice;
  }
}

export function analyticsConsentGranted(): boolean {
  return readAnalyticsConsent() === 'accepted';
}

export function saveAnalyticsConsent(choice: AnalyticsConsentChoice): void {
  if (typeof window === 'undefined') return;
  volatileChoice = choice;
  try {
    window.localStorage.setItem(ANALYTICS_CONSENT_KEY, choice);
    volatileChoice = null;
    volatileChoiceWriteFailed = false;
  } catch {
    // If writing fails, the explicit choice overrides a stale stored value in this tab.
    volatileChoiceWriteFailed = true;
  }

  if (choice === 'declined') clearAnalyticsTrackingData();
  window.dispatchEvent(new CustomEvent(ANALYTICS_CONSENT_CHANGE_EVENT, { detail: choice }));
}
