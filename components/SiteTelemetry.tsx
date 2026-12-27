'use client';

import { Analytics } from '@vercel/analytics/next';
import { SpeedInsights } from '@vercel/speed-insights/next';
import { useAnalyticsConsent } from '@/components/AnalyticsConsentProvider';
import { usePathname } from 'next/navigation';
import { isSafeAnalyticsPath, sanitizeAnalyticsUrl } from '@/lib/analytics/privacy';

function stripUrlParameters<T extends { url: string }>(event: T): T | null {
  const url = sanitizeAnalyticsUrl(event.url, window.location.origin);
  return url ? { ...event, url } : null;
}

export default function SiteTelemetry() {
  const analyticsEnabled = useAnalyticsConsent();
  const pathname = usePathname();
  if (!analyticsEnabled || !isSafeAnalyticsPath(pathname)) return null;

  return (
    <>
      <Analytics beforeSend={stripUrlParameters} />
      <SpeedInsights beforeSend={stripUrlParameters} />
    </>
  );
}
