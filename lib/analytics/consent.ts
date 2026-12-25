export const ANALYTICS_CONSENT_KEY = 'kerifem-analytics-consent-v1';
export const ANALYTICS_CONSENT_CHANGE_EVENT = 'kerifem-analytics-consent-change';
export type AnalyticsConsentChoice = 'accepted' | 'declined';

let volatileChoice: AnalyticsConsentChoice | null = null;

function isChoice(value: string | null): value is AnalyticsConsentChoice {
  return value === 'accepted' || value === 'declined';
}

/** No analytics runs until the visitor explicitly accepts. Storage failure stays opt-in only. */
export function readAnalyticsConsent(): AnalyticsConsentChoice | null {
  if (typeof window === 'undefined') return null;
  try {
    const value = window.localStorage.getItem(ANALYTICS_CONSENT_KEY);
    return isChoice(value) ? value : null;
  } catch {
    return volatileChoice;
  }
}

export function analyticsConsentGranted(): boolean {
  return readAnalyticsConsent() === 'accepted';
}

export function saveAnalyticsConsent(choice: AnalyticsConsentChoice): void {
  volatileChoice = choice;
  try {
    window.localStorage.setItem(ANALYTICS_CONSENT_KEY, choice);
  } catch {
    // The choice remains in memory for this tab; analytics IDs also fall back to memory.
  }

  if (typeof window === 'undefined') return;
  if (choice === 'declined') {
    for (const key of [
      'kerifem-analytics-session-v1',
      'kerifem-analytics-visitor-v1',
      'kerifem-analytics-scroll-v1',
      'kerifem-attribution-v1',
    ]) {
      try {
        window.localStorage.removeItem(key);
      } catch {
        // Best effort: analytics is disabled by the saved choice regardless of storage access.
      }
      try {
        window.sessionStorage.removeItem(key);
      } catch {
        // Each browser storage area can be blocked independently.
      }
    }
  }
  window.dispatchEvent(new CustomEvent(ANALYTICS_CONSENT_CHANGE_EVENT, { detail: choice }));
}
