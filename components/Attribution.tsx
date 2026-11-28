'use client';

import { useEffect } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { ATTRIBUTION_KEY, parseAttribution } from '@/lib/attribution';

/**
 * First-touch campaign attribution.
 *
 * When any page loads with UTM parameters, they (plus the landing path) are
 * stored in sessionStorage — the first capture wins for the tab, so later
 * internal navigation never overwrites it. Quote forms read the same key and
 * submit it with the enquiry. No network calls, no personal data beyond what
 * the visitor already chooses to send.
 */
export default function Attribution() {
  const pathname = usePathname();
  const searchParams = useSearchParams();

  useEffect(() => {
    try {
      if (window.sessionStorage.getItem(ATTRIBUTION_KEY)) return;
      const attribution = parseAttribution(
        Object.fromEntries(searchParams.entries()),
        `${pathname}${searchParams.toString() ? `?${searchParams.toString()}` : ''}`,
      );
      if (attribution) window.sessionStorage.setItem(ATTRIBUTION_KEY, JSON.stringify(attribution));
    } catch {
      // Storage blocked — attribution is best-effort and never blocks navigation.
    }
  }, [pathname, searchParams]);

  return null;
}
