import { restStore, enquiryStoreConfigured } from '@/lib/enquiry-store';
import { isLikelyBot } from '@/lib/analytics/server';
import { EVENT_ALLOWLIST } from '@/lib/analytics/aggregate';
import {
  isSafeAnalyticsId,
  isSafeAnalyticsPath,
  sanitizeCampaignValue,
  sanitizeReferrerHost,
  type CampaignField,
} from '@/lib/analytics/privacy';
import { services } from '@/lib/services';

const MAX_BODY = 4096;
const ALLOWED_EVENTS = EVENT_ALLOWLIST;
const ALLOWED_SERVICES = new Set<string>(services.map(([id]) => id));

const str = (value: unknown, max: number): string | null => {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().slice(0, max);
  return trimmed.length ? trimmed : null;
};

export async function POST(request: Request) {
  const empty = () => new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
  if (request.headers.get('sec-fetch-site') === 'cross-site') return empty();
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') return empty();
  const ua = request.headers.get('user-agent') ?? '';
  if (isLikelyBot(ua)) return empty();
  const reader = request.body?.getReader();
  if (!reader) return empty();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_BODY) {
        await reader.cancel();
        return empty();
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
  } catch {
    return empty();
  }
  let body: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return empty();
    body = parsed as Record<string, unknown>;
  } catch {
    return empty();
  }
  const event = str(body.event, 40);
  const sessionId = str(body.sessionId, 64);
  const visitorId = str(body.visitorId, 64);
  const path = str(body.path, 300);
  if (
    !event ||
    !ALLOWED_EVENTS.has(event) ||
    !isSafeAnalyticsId(sessionId) ||
    !isSafeAnalyticsId(visitorId) ||
    !isSafeAnalyticsPath(path)
  ) {
    return empty();
  }
  if (!enquiryStoreConfigured()) return empty();

  const referrerHost = sanitizeReferrerHost(str(body.referrerHost, 120));
  const utm = (key: string, field: CampaignField) => sanitizeCampaignValue(body[key], 120, field);
  const scrollDepth =
    typeof body.scrollDepth === 'number' && Number.isFinite(body.scrollDepth)
      ? Math.min(100, Math.max(0, Math.round(body.scrollDepth)))
      : null;
  const engagementMs =
    typeof body.engagementMs === 'number' && Number.isFinite(body.engagementMs)
      ? Math.min(3600000, Math.max(0, Math.round(body.engagementMs)))
      : null;
  const requestedService = str(body.service, 60);
  const service =
    requestedService && ALLOWED_SERVICES.has(requestedService) ? requestedService : null;

  // Dedupe key: same session + event + path within the same minute is stored once.
  const minute = new Date();
  minute.setSeconds(0, 0);
  const dedupeKey = `${sessionId}:${event}:${path}:${minute.toISOString()}`.slice(0, 220);

  const row = {
    event,
    session_id: sessionId,
    visitor_id: visitorId,
    path,
    referrer_host: referrerHost,
    utm_source: utm('utmSource', 'source'),
    utm_medium: utm('utmMedium', 'medium'),
    utm_campaign: utm('utmCampaign', 'campaign'),
    utm_content: utm('utmContent', 'content'),
    utm_term: utm('utmTerm', 'term'),
    scroll_depth: scrollDepth,
    engagement_ms: engagementMs,
    service,
    dedupe_key: dedupeKey,
  };

  try {
    await restStore('site_analytics_events', {
      method: 'POST',
      headers: { Prefer: 'return=minimal, resolution=ignore-duplicates' },
      body: JSON.stringify(row),
    });
    const sessionPatch = {
      session_id: sessionId,
      last_seen: new Date().toISOString(),
      referrer_host: referrerHost,
      utm_source: utm('utmSource', 'source'),
      utm_medium: utm('utmMedium', 'medium'),
      utm_campaign: utm('utmCampaign', 'campaign'),
      entry_path: path,
    };
    // Upsert is best-effort; a conflict on session_id updates last_seen.
    await restStore('site_analytics_sessions', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates, return=minimal' },
      body: JSON.stringify(sessionPatch),
    });
  } catch {
    // Analytics must never break the page; the admin dashboard reports store health.
    return empty();
  }
  return empty();
}
