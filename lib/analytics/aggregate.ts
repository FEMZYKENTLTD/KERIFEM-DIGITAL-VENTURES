/**
 * Pure aggregation for the first-party analytics system.
 * Definitions (see docs/analytics.md):
 * - pageViews      = events with event='pageview'
 * - sessions       = distinct session_id seen in range
 * - uniqueVisitors = distinct visitor_id (events without one are ignored;
 *                    visitor is an anonymous first-party id, never fingerprinting)
 * - interactions   = cta_click + portfolio_click + scroll_depth + form_start + nav_click
 * - conversions    = form_start (starts) and form_submit (submissions); rate = submissions / starts
 * - session engagement ≈ sum(engagement_ms) / sessions
 */
export type AnalyticsEventRow = {
  created_at: string;
  event: string;
  session_id: string;
  visitor_id: string | null;
  path: string;
  referrer_host: string | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  scroll_depth: number | null;
  engagement_ms: number | null;
  service: string | null;
};
export type PeriodId =
  | 'today'
  | 'yesterday'
  | '7d'
  | '30d'
  | 'month'
  | 'prev_month'
  | 'year'
  | 'prev_year'
  | 'custom';

export const PERIODS: Array<{ id: PeriodId; label: string }> = [
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: '7d', label: 'Last 7 days' },
  { id: '30d', label: 'Last 30 days' },
  { id: 'month', label: 'This month' },
  { id: 'prev_month', label: 'Previous month' },
  { id: 'year', label: 'This year' },
  { id: 'prev_year', label: 'Previous year' },
];

const pad = (n: number) => String(n).padStart(2, '0');
const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

export function resolvePeriod(
  period: string | undefined,
  from?: string,
  to?: string,
  now: Date = new Date(),
): { id: PeriodId; start: Date; end: Date; label: string } {
  const id = (PERIODS.find((p) => p.id === period)?.id ??
    (period === 'custom' ? 'custom' : '30d')) as PeriodId;
  const today = startOfDay(now);
  const end = new Date(now.getTime());
  switch (id) {
    case 'today':
      return { id, start: today, end, label: 'Today' };
    case 'yesterday': {
      const start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
      return { id, start, end: today, label: 'Yesterday' };
    }
    case '7d':
      return {
        id,
        start: new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6),
        end,
        label: 'Last 7 days',
      };
    case 'month':
      return {
        id,
        start: new Date(today.getFullYear(), today.getMonth(), 1),
        end,
        label: 'This month',
      };
    case 'prev_month': {
      const start = new Date(today.getFullYear(), today.getMonth() - 1, 1);
      const prevEnd = new Date(today.getFullYear(), today.getMonth(), 1);
      return { id, start, end: prevEnd, label: 'Previous month' };
    }
    case 'year':
      return { id, start: new Date(today.getFullYear(), 0, 1), end, label: 'This year' };
    case 'prev_year': {
      const start = new Date(today.getFullYear() - 1, 0, 1);
      const yearEnd = new Date(today.getFullYear(), 0, 1);
      return { id, start, end: yearEnd, label: 'Previous year' };
    }
    case 'custom': {
      const parse = (v?: string) => {
        const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v ?? '');
        if (!match) return null;
        const d = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
        return Number.isNaN(d.getTime()) ? null : d;
      };
      const start = parse(from) ?? new Date(today.getFullYear(), today.getMonth(), 1);
      const customTo = parse(to);
      const customEnd = customTo
        ? new Date(customTo.getFullYear(), customTo.getMonth(), customTo.getDate() + 1)
        : end;
      const safeEnd = customEnd > start ? customEnd : new Date(start.getTime() + 86_400_000);
      return {
        id,
        start,
        end: safeEnd,
        label: `${dayKey(start)} → ${customTo ? dayKey(customTo) : dayKey(new Date(safeEnd.getTime() - 1))}`,
      };
    }
    case '30d':
    default:
      return {
        id: '30d',
        start: new Date(today.getFullYear(), today.getMonth(), today.getDate() - 29),
        end,
        label: 'Last 30 days',
      };
  }
}

export function referrerCategory(host: string | null | undefined): string {
  if (!host) return 'Direct';
  const h = host.toLowerCase();
  if (
    /(^|\.)(google|bing|duckduckgo|ecosia|search)\./.test(h) ||
    /^(google|bing|duckduckgo|yahoo|ecosia|baidu|yandex|ask)\b/.test(h)
  )
    return 'Search';
  if (
    /(^|\.)(x\.com|twitter\.com|t\.co|linkedin\.com|facebook\.com|instagram\.com|tiktok\.com|youtube\.com|reddit\.com|whatsapp\.com|t\.me)$|(^|\.)(social)\./.test(
      h,
    )
  )
    return 'Social';
  if (/(^|\.)(github\.com|gitlab\.com|bitbucket\.org)$/.test(h)) return 'Code / GitHub';
  if (/kerifem-digital-ventures/.test(h)) return 'Internal';
  return 'Other';
}

export type Aggregated = {
  pageViews: number;
  sessions: number;
  uniqueVisitors: number;
  interactions: number;
  formStarts: number;
  formSubmissions: number;
  conversionRate: number | null;
  avgEngagementSeconds: number | null;
  topPages: Array<{ path: string; views: number }>;
  topEngaged: Array<{ path: string; interactions: number }>;
  referrers: Array<{ category: string; sessions: number }>;
  campaigns: Array<{ key: string; views: number }>;
  scrollReach: Array<{ depth: number; sessions: number }>;
  serviceInterest: Array<{ service: string; events: number }>;
  hourly: number[];
  daily: Array<{ day: string; views: number }>;
  capped: boolean;
};

export const EVENT_ALLOWLIST = new Set([
  'pageview',
  'engagement',
  'scroll_depth',
  'cta_click',
  'quote_click',
  'portfolio_click',
  'nav_click',
  'form_start',
  'form_submit',
]);
const INTERACTIONS = new Set([
  'cta_click',
  'quote_click',
  'portfolio_click',
  'nav_click',
  'scroll_depth',
  'form_start',
  'form_submit',
]);

export function aggregateEvents(
  rows: AnalyticsEventRow[],
  options: { capped?: boolean } = {},
): Aggregated {
  const pageViews = rows.filter((r) => r.event === 'pageview');
  const sessionCount = new Set(rows.map((r) => r.session_id)).size;
  const visitorCount = new Set(rows.map((r) => r.visitor_id).filter(Boolean)).size;
  const interactions = rows.filter((r) => INTERACTIONS.has(r.event)).length;
  const formStarts = rows.filter((r) => r.event === 'form_start').length;
  const formSubmissions = rows.filter((r) => r.event === 'form_submit').length;
  const engagementTotal = rows.reduce((sum, r) => sum + (r.engagement_ms ?? 0), 0);

  const viewsByPath = new Map<string, number>();
  for (const r of pageViews) viewsByPath.set(r.path, (viewsByPath.get(r.path) ?? 0) + 1);

  const interactionsByPath = new Map<string, number>();
  for (const r of rows) {
    if (INTERACTIONS.has(r.event))
      interactionsByPath.set(r.path, (interactionsByPath.get(r.path) ?? 0) + 1);
  }

  const referrerSessions = new Map<string, Set<string>>();
  const seenReferrerPerSession = new Map<string, string>();
  for (const r of rows) {
    if (!seenReferrerPerSession.has(r.session_id)) {
      seenReferrerPerSession.set(r.session_id, referrerCategory(r.referrer_host));
    }
  }
  for (const [session, category] of seenReferrerPerSession) {
    if (!referrerSessions.has(category)) referrerSessions.set(category, new Set());
    referrerSessions.get(category)!.add(session);
  }

  const campaignViews = new Map<string, number>();
  for (const r of pageViews) {
    if (r.utm_campaign)
      campaignViews.set(r.utm_campaign, (campaignViews.get(r.utm_campaign) ?? 0) + 1);
  }

  const scrollSessions = new Map<number, Set<string>>();
  for (const r of rows) {
    if (r.event === 'scroll_depth' && r.scroll_depth) {
      if (!scrollSessions.has(r.scroll_depth)) scrollSessions.set(r.scroll_depth, new Set());
      scrollSessions.get(r.scroll_depth)!.add(r.session_id);
    }
  }

  const serviceEvents = new Map<string, number>();
  for (const r of rows) {
    if (r.service) serviceEvents.set(r.service, (serviceEvents.get(r.service) ?? 0) + 1);
  }

  const hourly = new Array(24).fill(0);
  const viewsByDay = new Map<string, number>();
  for (const r of pageViews) {
    const d = new Date(r.created_at);
    hourly[d.getHours()] += 1;
    viewsByDay.set(dayKey(d), (viewsByDay.get(dayKey(d)) ?? 0) + 1);
  }

  return {
    pageViews: pageViews.length,
    sessions: sessionCount,
    uniqueVisitors: visitorCount,
    interactions,
    formStarts,
    formSubmissions,
    conversionRate: formStarts > 0 ? formSubmissions / formStarts : null,
    avgEngagementSeconds: sessionCount > 0 ? engagementTotal / sessionCount / 1000 : null,
    topPages: [...viewsByPath.entries()]
      .map(([path, views]) => ({ path, views }))
      .sort((a, b) => b.views - a.views)
      .slice(0, 10),
    topEngaged: [...interactionsByPath.entries()]
      .map(([path, interactionCount]) => ({ path, interactions: interactionCount }))
      .sort((a, b) => b.interactions - a.interactions)
      .slice(0, 10),
    referrers: [...referrerSessions.entries()]
      .map(([category, set]) => ({ category, sessions: set.size }))
      .sort((a, b) => b.sessions - a.sessions),
    campaigns: [...campaignViews.entries()]
      .map(([key, views]) => ({ key, views }))
      .sort((a, b) => b.views - a.views)
      .slice(0, 8),
    scrollReach: [25, 50, 75, 100].map((depth) => ({
      depth,
      sessions: scrollSessions.get(depth)?.size ?? 0,
    })),
    serviceInterest: [...serviceEvents.entries()]
      .map(([service, events]) => ({ service, events }))
      .sort((a, b) => b.events - a.events)
      .slice(0, 10),
    hourly,
    daily: [...viewsByDay.entries()]
      .map(([day, views]) => ({ day, views }))
      .sort((a, b) => a.day.localeCompare(b.day)),
    capped: options.capped ?? false,
  };
}
