'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { useAnalyticsConsent } from '@/components/AnalyticsConsentProvider';
import { syncGoogleTagManager } from '@/lib/analytics/google-tag-manager';

/** Consent-gated GTM loader; the loader itself enforces the production-origin allowlist. */
export default function GoogleTagManager() {
  const analyticsEnabled = useAnalyticsConsent();
  const pathname = usePathname();

  useEffect(() => {
    syncGoogleTagManager(analyticsEnabled, pathname);
  }, [analyticsEnabled, pathname]);

  return null;
}
