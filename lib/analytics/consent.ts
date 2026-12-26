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

export function clearAnalyticsTrackingData(): void {
  if (typeof window === 'undefined') return;
  for (const key of TRACKING_STORAGE_KEYS) {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // Best effort: analytics remains disabled even when storage is unavailable.
    }
    try {
      window.sessionStorage.removeItem(key);
    } catch {
      // Each browser storage area can be blocked independently.
    }
  }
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
