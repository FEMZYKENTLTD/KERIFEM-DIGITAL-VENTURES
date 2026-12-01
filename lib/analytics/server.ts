/**
 * Server-side persistence + reporting for the first-party analytics system.
 * Reads aggregate in JS after fetching a bounded row window — no table scans
 * in the browser, and no raw event dump to admin pages.
 */
import 'server-only';
import { restStore } from '@/lib/enquiry-store';
import {
  aggregateEvents,
  resolvePeriod,
  type Aggregated,
  type AnalyticsEventRow,
} from './aggregate';

const ROW_LIMIT = 5000;

function analyticsStoreConfig() {
  // Mirror lib/enquiry-store.ts: never combine credentials from different projects.
  const integrationUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const integrationKey = process.env.SUPABASE_SECRET_KEY;
  if (integrationUrl && integrationKey) return { url: integrationUrl, key: integrationKey };
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return url && key ? { url, key } : null;
}
export function analyticsStoreConfigured(): boolean {
  return Boolean(analyticsStoreConfig());
}
async function fetchRows(
  start: Date,
  end: Date,
  cap: number,
): Promise<{ rows: AnalyticsEventRow[]; capped: boolean }> {
  const spanBefore = Math.min(cap, ROW_LIMIT);
  const params = new URLSearchParams();
  params.set(
    'select',
    'created_at,event,session_id,visitor_id,path,referrer_host,utm_source,utm_medium,utm_campaign,scroll_depth,engagement_ms,service',
  );
  params.set('created_at', `gte.${start.toISOString()}`);
  params.append('created_at', `lt.${end.toISOString()}`);
  params.set('order', 'created_at.asc');
  params.set('limit', String(spanBefore));
  let response: Response;
  try {
    response = await restStore(`site_analytics_events?${params.toString()}`, { cache: 'no-store' });
  } catch {
    return { rows: [], capped: false };
  }
  const parsed = (await response.json()) as AnalyticsEventRow[];
  return {
    rows: Array.isArray(parsed) ? parsed : [],
    capped: Array.isArray(parsed) && parsed.length >= spanBefore,
  };
}

function service(ua: string): boolean {
  return /bot|crawler|spider|headless|preview|lighthouse|pingdom|uptime|slurp|bingpreview/i.test(
    ua,
  );
}
export { service as isLikelyBot };

export type AnalyticsReport = {
  configured: boolean;
  period: { id: string; label: string; start: string; end: string };
  generatedAt: string;
  aggregated: Aggregated | null;
  trackingHealth: 'ok' | 'stale' | 'empty' | 'unavailable';
  lastEventAt: string | null;
  enquiryCount: number | null;
};

export async function buildReport(
  periodParam: string | undefined,
  from: string | undefined,
  to: string | undefined,
  enquiryCount: number | null,
): Promise<AnalyticsReport> {
  const range = resolvePeriod(periodParam, from, to);
  if (!analyticsStoreConfigured()) {
    return {
      configured: false,
      period: {
        id: range.id,
        label: range.label,
        start: range.start.toISOString(),
        end: range.end.toISOString(),
      },
      generatedAt: new Date().toISOString(),
      aggregated: null,
      trackingHealth: 'unavailable',
      lastEventAt: null,
      enquiryCount,
    };
  }
  const { rows, capped } = await fetchRows(range.start, range.end, ROW_LIMIT);
  const aggregated = aggregateEvents(rows, { capped });
  const lastEventAt = rows.length ? rows[rows.length - 1].created_at : null;
  let trackingHealth: AnalyticsReport['trackingHealth'] = 'ok';
  if (rows.length === 0) trackingHealth = 'empty';
  else if (lastEventAt && Date.now() - new Date(lastEventAt).getTime() > 1000 * 60 * 60 * 24 * 2) {
    trackingHealth = 'stale';
  }
  return {
    configured: true,
    period: {
      id: range.id,
      label: range.label,
      start: range.start.toISOString(),
      end: range.end.toISOString(),
    },
    generatedAt: new Date().toISOString(),
    aggregated,
    trackingHealth,
    lastEventAt,
    enquiryCount,
  };
}
