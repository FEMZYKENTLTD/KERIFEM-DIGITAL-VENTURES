'use client';

import { Analytics } from '@vercel/analytics/next';
import { SpeedInsights } from '@vercel/speed-insights/next';
import { useAnalyticsConsent } from '@/components/AnalyticsConsentProvider';
import { usePathname } from 'next/navigation';

function stripUrlParameters<T extends { url: string }>(event: T): T | null {
  const url = new URL(event.url, window.location.origin);
  if (url.pathname === '/admin' || url.pathname.startsWith('/admin/')) return null;
  return { ...event, url: event.url.replace(/[?#].*$/, '') };
}

export default function SiteTelemetry() {
  const analyticsEnabled = useAnalyticsConsent();
  const pathname = usePathname();
  if (!analyticsEnabled || pathname === '/admin' || pathname.startsWith('/admin/')) return null;

  return (
    <>
      <Analytics beforeSend={stripUrlParameters} />
      <SpeedInsights beforeSend={stripUrlParameters} />
    </>
  );
}
