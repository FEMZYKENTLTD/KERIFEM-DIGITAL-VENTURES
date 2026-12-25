'use client';

/**
 * Mounts once in the root layout. Handles, without per-page code:
 * - pageview on every route change (App Router)
 * - scroll depth milestones (25/50/75/100) once per path per session
 * - visible-time engagement heartbeats and a final flush on pagehide
 * - delegated click tracking for [data-analytics] elements and common CTA/portfolio targets
 */
import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { SCROLL_KEY, serviceFromPath, track } from '@/lib/analytics/client';
import { useAnalyticsConsent } from '@/components/AnalyticsConsentProvider';

const DEPTHS = [25, 50, 75, 100] as const;
const HEARTBEAT_MS = 15000;

function readScrollSent(path: string): number[] {
  try {
    const raw = window.sessionStorage.getItem(SCROLL_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, number[]>) : {};
    return Array.isArray(parsed?.[path]) ? parsed[path] : [];
  } catch {
    return [];
  }
}

function writeScrollSent(path: string, sent: number[]) {
  try {
    const raw = window.sessionStorage.getItem(SCROLL_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, number[]>) : {};
    parsed[path] = sent.slice(-12);
    window.sessionStorage.setItem(SCROLL_KEY, JSON.stringify(parsed));
  } catch {
    // best-effort
  }
}

function currentScrollDepth(): number {
  const doc = document.documentElement;
  const scrollable = doc.scrollHeight - window.innerHeight;
  if (scrollable <= 0) return 100;
  return Math.min(
    100,
    Math.max(0, Math.round(((window.scrollY || doc.scrollTop) / scrollable) * 100)),
  );
}

function isInternalAdmin(path: string) {
  return path === '/admin' || path.startsWith('/admin/');
}

export default function AnalyticsTracker() {
  const pathname = usePathname();
  const analyticsEnabled = useAnalyticsConsent();

  useEffect(() => {
    if (!analyticsEnabled || isInternalAdmin(pathname)) return;
    const service = serviceFromPath(pathname);
    track({ event: 'pageview', path: pathname, service });
  }, [analyticsEnabled, pathname]);

  useEffect(() => {
    if (!analyticsEnabled || isInternalAdmin(pathname)) return;
    let sent = readScrollSent(pathname);
    const onScroll = () => {
      const depth = currentScrollDepth();
      for (const milestone of DEPTHS) {
        if (depth >= milestone && !sent.includes(milestone)) {
          sent = [...sent, milestone];
          writeScrollSent(pathname, sent);
          track({
            event: 'scroll_depth',
            path: pathname,
            scrollDepth: milestone,
            service: serviceFromPath(pathname),
          });
        }
      }
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener('scroll', onScroll);
  }, [analyticsEnabled, pathname]);

  useEffect(() => {
    if (!analyticsEnabled || isInternalAdmin(pathname)) return;
    let visibleSince = document.visibilityState === 'visible' ? Date.now() : 0;
    let pending = 0;
    const flush = (final: boolean) => {
      const now = Date.now();
      if (visibleSince) pending += now - visibleSince;
      visibleSince = document.visibilityState === 'visible' ? now : 0;
      if (pending >= 1000 || (final && pending > 0)) {
        track({
          event: 'engagement',
          path: pathname,
          engagementMs: Math.round(pending),
          service: serviceFromPath(pathname),
        });
        pending = 0;
      }
    };
    const onVisibility = () => flush(document.visibilityState !== 'visible');
    const onPageHide = () => flush(true);
    const timer = window.setInterval(() => flush(false), HEARTBEAT_MS);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
      flush(true);
    };
  }, [analyticsEnabled, pathname]);

  useEffect(() => {
    if (!analyticsEnabled) return;
    const onClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target || isInternalAdmin(window.location.pathname)) return;
      const explicit = target.closest<HTMLElement>('[data-analytics]');
      let name = explicit?.dataset.analytics ?? null;
      if (!name) {
        const anchor = target.closest<HTMLAnchorElement>('a[href]');
        const href = anchor?.getAttribute('href') ?? '';
        if (href.startsWith('#contact') || href === '/#contact' || href.startsWith('/contact')) {
          name = 'cta_click';
        } else if (/^\/portfolio(\/|$)/.test(href)) {
          name = 'portfolio_click';
        } else if (/^\/services\/[a-z0-9-]+/.test(href)) {
          name = 'nav_click';
        }
      }
      if (!name) return;
      track({ event: name.slice(0, 40), path: window.location.pathname });
    };
    document.addEventListener('click', onClick, { capture: true });
    return () => document.removeEventListener('click', onClick, { capture: true });
  }, [analyticsEnabled]);

  return null;
}
