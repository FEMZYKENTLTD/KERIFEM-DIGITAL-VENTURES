'use client';

import { useEffect } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { ATTRIBUTION_KEY, parseAttribution, sanitizeStoredAttribution } from '@/lib/attribution';
import { useAnalyticsConsent } from '@/components/AnalyticsConsentProvider';

/**
 * First-touch campaign attribution.
 *
 * Only after explicit optional-analytics consent, the first visited URL is
 * parsed and its UTM fields plus landing path are stored in sessionStorage for
 * this tab. Later internal navigation never overwrites the first capture. Quote
 * forms include it with the enquiry; declining or withdrawing consent clears
 * it, and storage failures never block navigation or submission.
 */
export default function Attribution() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const analyticsEnabled = useAnalyticsConsent();

  useEffect(() => {
    if (!analyticsEnabled) return;
    try {
      const stored = window.sessionStorage.getItem(ATTRIBUTION_KEY);
      if (stored) {
        let sanitized: ReturnType<typeof sanitizeStoredAttribution>;
        try {
          sanitized = sanitizeStoredAttribution(JSON.parse(stored));
        } catch {
          sanitized = undefined;
        }
        if (sanitized) {
          window.sessionStorage.setItem(ATTRIBUTION_KEY, JSON.stringify(sanitized));
          return;
        }
        window.sessionStorage.removeItem(ATTRIBUTION_KEY);
      }
      const attribution = parseAttribution(Object.fromEntries(searchParams.entries()), pathname);
      if (attribution) window.sessionStorage.setItem(ATTRIBUTION_KEY, JSON.stringify(attribution));
    } catch {
      // Storage blocked — attribution is best-effort and never blocks navigation.
    }
  }, [analyticsEnabled, pathname, searchParams]);

  return null;
}
