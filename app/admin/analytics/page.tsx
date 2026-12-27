import Link from 'next/link';
import {
  Activity,
  ArrowUpRight,
  BarChart3,
  Clock3,
  Eye,
  Inbox,
  MousePointerClick,
  ShieldAlert,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { requireOwner } from '@/lib/admin-auth';
import { enquiryStore } from '@/lib/enquiry-store';
import { ACTIVE_ENQUIRIES } from '@/lib/workflow';
import { buildReport } from '@/lib/analytics/server';
import { PERIODS, resolvePeriod } from '@/lib/analytics/aggregate';

export const dynamic = 'force-dynamic';

async function enquiryCountInRange(startIso: string, endIso: string) {
  try {
    const response = await enquiryStore(
      `?select=id&${ACTIVE_ENQUIRIES}&created_at=gte.${encodeURIComponent(startIso)}&created_at=lt.${encodeURIComponent(endIso)}`,
      { method: 'HEAD', headers: { Prefer: 'count=exact' } },
    );
    const value = response.headers.get('content-range')?.split('/').pop();
    return value && /^\d+$/.test(value) ? Number(value) : null;
  } catch {
    return null;
  }
}

const pct = (value: number, max: number) =>
  max > 0 ? Math.max(2, Math.round((value / max) * 100)) : 0;

const fmtInt = (value: number | null | undefined) =>
  value == null ? '—' : new Intl.NumberFormat('en-NG').format(value);

const fmtRate = (value: number | null) =>
  value == null ? '—' : `${Math.round(value * 1000) / 10}%`;

const fmtSeconds = (value: number | null) => {
  if (value == null) return '—';
  if (value < 60) return `${Math.round(value)}s`;
  const minutes = Math.floor(value / 60);
  return `${minutes}m ${Math.round(value % 60)}s`;
};

export default async function AdminAnalyticsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireOwner();
  const params = await searchParams;
  const pick = (key: string) => {
    const value = params[key];
    return typeof value === 'string' && value.length ? value : undefined;
  };
  const periodId = pick('period') ?? '30d';
  const from = pick('from');
  const to = pick('to');
  const range = resolvePeriod(periodId, from, to);
  const startIso = range.start.toISOString();
  const endIso = range.end.toISOString();
  const enquiries = await enquiryCountInRange(startIso, endIso);
  const report = await buildReport(periodId, from, to, enquiries);
  const agg = report.aggregated;
  const maxDaily = Math.max(0, ...(agg?.daily.map((d) => d.views) ?? [0]));
  const maxHourly = Math.max(0, ...(agg?.hourly ?? [0]));
  const maxReferrer = Math.max(0, ...(agg?.referrers.map((r) => r.sessions) ?? [0]));
  const maxScroll = Math.max(1, ...(agg?.scrollReach.map((r) => r.sessions) ?? [1]));

  const health = report.trackingHealth;
  const healthCopy = {
    ok: { label: 'Collecting', tone: 'health-ok', icon: ShieldCheck },
    stale: { label: 'Stale — no events in 48h', tone: 'health-warn', icon: ShieldAlert },
    empty: { label: 'No events in range', tone: 'health-warn', icon: ShieldAlert },
    unavailable: {
      label: 'Store not configured / schema missing',
      tone: 'health-off',
      icon: ShieldAlert,
    },
  }[health];
  const HealthIcon = healthCopy.icon;

  const kpis: Array<{ label: string; value: string; hint: string }> = [
    { label: 'Page views', value: fmtInt(agg?.pageViews ?? null), hint: 'Every tracked pageview' },
    { label: 'Sessions', value: fmtInt(agg?.sessions ?? null), hint: '30-minute rolling visit' },
    {
      label: 'Unique visitors',
      value: fmtInt(agg?.uniqueVisitors ?? null),
      hint: 'Anonymous first-party id',
    },
    {
      label: 'Engagement (avg)',
      value: fmtSeconds(agg?.avgEngagementSeconds ?? null),
      hint: 'Visible time per session',
    },
    {
      label: 'Interactions',
      value: fmtInt(agg?.interactions ?? null),
      hint: 'CTA, portfolio, nav, scroll, form starts',
    },
    { label: 'Form starts', value: fmtInt(agg?.formStarts ?? null), hint: 'First field touched' },
    {
      label: 'Form submissions',
      value: fmtInt(agg?.formSubmissions ?? null),
      hint: 'Completed enquiry forms',
    },
    {
      label: 'Start → submit rate',
      value: fmtRate(agg?.conversionRate ?? null),
      hint: 'Submissions per start',
    },
  ];

  return (
    <div className="admin-analytics">
      <header className="admin-analytics-head">
        <div>
          <p className="admin-command-kicker">FIRST-PARTY · SUPABASE-BACKED</p>
          <h1>
            <BarChart3 size={22} aria-hidden="true" /> Website analytics
          </h1>
          <p>
            Privacy-conscious, first-party measurement of the public site. Page views, sessions and
            unique visitors are reported separately. No data exists until real traffic is recorded —
            missing metrics show “—”, never guesses.
          </p>
        </div>
        <div className={`admin-health ${healthCopy.tone}`} role="status">
          <HealthIcon size={18} aria-hidden="true" />
          <span>
            <strong>Tracking health</strong>
            {healthCopy.label}
            {report.lastEventAt && (
              <small>Last event {new Date(report.lastEventAt).toLocaleString('en-NG')}</small>
            )}
          </span>
        </div>
      </header>

      <nav className="admin-analytics-filters" aria-label="Reporting period">
        {PERIODS.map((p) => (
          <Link
            key={p.id}
            href={`/admin/analytics?period=${p.id}`}
            aria-current={range.id === p.id ? 'true' : undefined}
            className={range.id === p.id ? 'is-active' : undefined}
          >
            {p.label}
          </Link>
        ))}
        <form className="admin-analytics-custom" method="get" action="/admin/analytics">
          <input type="hidden" name="period" value="custom" />
          <label>
            From <input type="date" name="from" defaultValue={from} required />
          </label>
          <label>
            To <input type="date" name="to" defaultValue={to} required />
          </label>
          <button type="submit">Apply</button>
        </form>
      </nav>
      <p className="admin-analytics-range">
        Showing <strong>{range.label}</strong>
        {report.aggregated?.capped && (
          <span className="admin-analytics-capped">
            Capped at the 5,000 most recent events in range — export via Supabase for full history.
          </span>
        )}
      </p>

      <section className="admin-analytics-kpis" aria-label="Key metrics">
        {kpis.map((kpi) => (
          <div key={kpi.label} className="admin-kpi">
            <span className="admin-kpi-label">{kpi.label}</span>
            <strong className="admin-kpi-value">{kpi.value}</strong>
            <span className="admin-kpi-hint">{kpi.hint}</span>
          </div>
        ))}
      </section>

      <section className="admin-analytics-grid">
        <div className="admin-panel">
          <div className="admin-panel-head">
            <h2>Daily page views</h2>
            <Eye size={16} aria-hidden="true" />
          </div>
          {agg && agg.daily.length > 0 ? (
            <div className="admin-bars" role="img" aria-label="Daily page views">
              {agg.daily.slice(-60).map((d) => (
                <div key={d.day} className="admin-bar-row">
                  <span>{d.day.slice(5)}</span>
                  <div className="admin-chart-track">
                    <i style={{ width: `${pct(d.views, maxDaily)}%` }} />
                  </div>
                  <em>{d.views}</em>
                </div>
              ))}
            </div>
          ) : (
            <p className="admin-empty">No page views recorded in this range yet.</p>
          )}
        </div>

        <div className="admin-panel">
          <div className="admin-panel-head">
            <h2>Hourly traffic</h2>
            <Clock3 size={16} aria-hidden="true" />
          </div>
          {agg && agg.hourly.some((n) => n > 0) ? (
            <div className="admin-hourly" role="img" aria-label="Page views by hour">
              {agg.hourly.map((count, hour) => (
                <div key={hour} className="admin-hour-col" title={`${hour}:00 — ${count} views`}>
                  <i style={{ height: `${pct(count, maxHourly)}%` }} />
                  <span>{hour % 6 === 0 ? `${hour}h` : ''}</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="admin-empty">No hourly distribution yet.</p>
          )}
        </div>

        <div className="admin-panel">
          <div className="admin-panel-head">
            <h2>Top pages</h2>
            <Activity size={16} aria-hidden="true" />
          </div>
          {agg && agg.topPages.length > 0 ? (
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Path</th>
                  <th>Views</th>
                </tr>
              </thead>
              <tbody>
                {agg.topPages.map((row) => (
                  <tr key={row.path}>
                    <td>{row.path}</td>
                    <td>{row.views}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="admin-empty">No page data in range.</p>
          )}
        </div>

        <div className="admin-panel">
          <div className="admin-panel-head">
            <h2>Most engaged pages</h2>
            <MousePointerClick size={16} aria-hidden="true" />
          </div>
          {agg && agg.topEngaged.length > 0 ? (
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Path</th>
                  <th>Interactions</th>
                </tr>
              </thead>
              <tbody>
                {agg.topEngaged.map((row) => (
                  <tr key={row.path}>
                    <td>{row.path}</td>
                    <td>{row.interactions}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="admin-empty">No interaction data in range.</p>
          )}
        </div>

        <div className="admin-panel">
          <div className="admin-panel-head">
            <h2>Acquisition · referrers</h2>
            <Users size={16} aria-hidden="true" />
          </div>
          {agg && agg.referrers.length > 0 ? (
            <div className="admin-bars">
              {agg.referrers.map((row) => (
                <div key={row.category} className="admin-bar-row">
                  <span>{row.category}</span>
                  <div className="admin-chart-track">
                    <i style={{ width: `${pct(row.sessions, maxReferrer)}%` }} />
                  </div>
                  <em>{row.sessions}</em>
                </div>
              ))}
            </div>
          ) : (
            <p className="admin-empty">No referral data in range.</p>
          )}
        </div>

        <div className="admin-panel">
          <div className="admin-panel-head">
            <h2>Acquisition · campaigns (UTM)</h2>
            <ArrowUpRight size={16} aria-hidden="true" />
          </div>
          {agg && agg.campaigns.length > 0 ? (
            <table className="admin-table">
              <thead>
                <tr>
                  <th>utm_campaign</th>
                  <th>Views</th>
                </tr>
              </thead>
              <tbody>
                {agg.campaigns.map((row) => (
                  <tr key={row.key}>
                    <td>{row.key}</td>
                    <td>{row.views}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="admin-empty">
              No campaign-tagged traffic in range. Use short, non-identifying slug-shaped UTM labels
              on links you distribute; never include names, contact details, free text or customer
              identifiers.
            </p>
          )}
        </div>

        <div className="admin-panel">
          <div className="admin-panel-head">
            <h2>Scroll depth reach</h2>
            <Activity size={16} aria-hidden="true" />
          </div>
          {agg ? (
            <div className="admin-bars">
              {agg.scrollReach.map((row) => (
                <div key={row.depth} className="admin-bar-row">
                  <span>{row.depth}%</span>
                  <div className="admin-chart-track">
                    <i style={{ width: `${pct(row.sessions, maxScroll)}%` }} />
                  </div>
                  <em>{row.sessions} sessions</em>
                </div>
              ))}
            </div>
          ) : (
            <p className="admin-empty">No scroll data in range.</p>
          )}
        </div>

        <div className="admin-panel">
          <div className="admin-panel-head">
            <h2>Service interest</h2>
            <BarChart3 size={16} aria-hidden="true" />
          </div>
          {agg && agg.serviceInterest.length > 0 ? (
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Service page</th>
                  <th>Events</th>
                </tr>
              </thead>
              <tbody>
                {agg.serviceInterest.map((row) => (
                  <tr key={row.service}>
                    <td>{row.service}</td>
                    <td>{row.events}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="admin-empty">No service-page interaction data in range.</p>
          )}
        </div>

        <div className="admin-panel">
          <div className="admin-panel-head">
            <h2>Enquiries in range</h2>
            <Inbox size={16} aria-hidden="true" />
          </div>
          <p className="admin-analytics-enquiry">
            <strong>{fmtInt(enquiries)}</strong>
            <span>
              Enquiries saved to the inbox between {startIso.slice(0, 10)} and {endIso.slice(0, 10)}
              .
            </span>
          </p>
          <p className="admin-hint">
            Form submissions ({fmtInt(agg?.formSubmissions ?? null)}) should track this number;
            small gaps are normal (blocked beacons, JS disabled). Neither is back-filled with
            estimates.
          </p>
          <Link href="/admin/enquiries" className="admin-analytics-cta">
            Open enquiry inbox <ArrowUpRight size={15} aria-hidden="true" />
          </Link>
        </div>
      </section>

      <footer className="admin-analytics-foot">
        <h2>How to read this</h2>
        <ul>
          <li>
            <strong>Page views</strong> — every client-side route change. <strong>Sessions</strong>{' '}
            — 30-minute rolling visits. <strong>Unique visitors</strong> — anonymous random id
            stored on the visitor’s device; no fingerprinting, no cross-site ids.
          </li>
          <li>
            <strong>Conversion rate</strong> = form submissions ÷ form starts. Starts are counted
            once per form per session.
          </li>
          <li>
            Referrers are bucketed (Search / Social / GitHub / Direct / Other / Internal) from the
            referring hostname only.
          </li>
          <li>
            Events are stored in Supabase tables <code>site_analytics_events</code> /{' '}
            <code>site_analytics_sessions</code> (additive migration). Retention: 13 months via{' '}
            <code>purge_site_analytics()</code>. Definitions in <code>docs/analytics.md</code>.
          </li>
          <li>
            Bot traffic (headless, preview, uptime monitors) is dropped at the edge collector and
            never stored.
          </li>
        </ul>
      </footer>
    </div>
  );
}
