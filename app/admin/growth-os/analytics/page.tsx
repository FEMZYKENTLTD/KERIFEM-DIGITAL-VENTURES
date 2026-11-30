import Link from 'next/link';
import { requireOwner } from '@/lib/admin-auth';
import { stages } from '@/lib/growthos';
import {
  analyzeCampaignPerformance,
  buildBusinessPerformanceSummary,
  INTELLIGENCE_DISCLAIMER,
} from '@/lib/growth/intelligence';
export default async function AnalyticsPage() {
  const db = await requireOwner();
  const { data: attribution, error: attributionError } = await db
    .from('growth_campaign_attribution')
    .select('*')
    .limit(25);
  const attributionRows = (attribution || []) as Array<{
    campaign: string;
    enquiries: number;
    first_enquiry_at: string | null;
    last_enquiry_at: string | null;
  }>;
  const fourteenDaysOut = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
  const num = (r: { count: number | null; error: unknown }): number | null =>
    r.error ? null : (r.count ?? 0);
  const [enquiriesCount, sentCount, acceptedCount, activeCount, completedCount, retentionCount] =
    await Promise.all([
      db.from('enquiries').select('*', { count: 'exact', head: true }).is('deleted_at', null),
      db.from('growth_proposals').select('*', { count: 'exact', head: true }).eq('status', 'sent'),
      db
        .from('growth_proposals')
        .select('*', { count: 'exact', head: true })
        .eq('status', 'accepted'),
      db
        .from('growth_projects')
        .select('*', { count: 'exact', head: true })
        .in('status', ['planning', 'active', 'on_hold']),
      db
        .from('growth_projects')
        .select('*', { count: 'exact', head: true })
        .in('status', ['delivered', 'closed']),
      db
        .from('growth_retention_reviews')
        .select('*', { count: 'exact', head: true })
        .lte('review_on', fourteenDaysOut),
    ]);
  const enquiriesTotal = num(enquiriesCount);
  const proposalsSent = num(sentCount);
  const proposalsAccepted = num(acceptedCount);
  const activeProjects = num(activeCount);
  const completedProjects = num(completedCount);
  const retentionReviewsDue = num(retentionCount);
  const analysis = analyzeCampaignPerformance(attributionRows);
  const summary = buildBusinessPerformanceSummary({
    periodLabel: 'all recorded time',
    enquiries: enquiriesTotal,
    proposalsSent,
    proposalsAccepted,
    activeProjects,
    completedProjects,
    retentionReviewsDue,
    website: null,
    pipelineValue: null,
  });
  const results = await Promise.all(
    stages.map(async ([key, label]) => {
      const { count, error } = await db
        .from('growth_prospects')
        .select('*', { count: 'exact', head: true })
        .eq('stage', key);
      return { key, label, count, error };
    }),
  );
  const error = results.some((r) => r.error);
  const total = results.reduce((n, r) => n + (r.count ?? 0), 0);
  return (
    <div className="growth-content">
      <div className="page-heading">
        <div>
          <div className="kicker">
            <span /> PERFORMANCE & INSIGHT
          </div>
          <h1>
            Analytics<span className="gold">.</span>
          </h1>
          <p>A clear view of the information you’ve recorded, without invented numbers.</p>
        </div>
      </div>
      {error && (
        <div className="alert">Analytics are unavailable. Check the GrowthOS database setup.</div>
      )}
      <section className="growth-panel analytics-panel">
        <div className="panel-heading">
          <div>
            <div className="kicker">PIPELINE SNAPSHOT</div>
            <h2>Prospects by stage</h2>
            <p>Current manually assigned stages · {error ? 'Unavailable' : `${total} total`}</p>
          </div>
        </div>
        <div className="analytics-list">
          {results.map((r) => (
            <div key={r.key}>
              <Link href={`/admin/growth-os/prospects?stage=${r.key}`}>{r.label}</Link>
              <div className="bar-track">
                <div
                  style={{ width: `${!error && total ? ((r.count ?? 0) / total) * 100 : 0}%` }}
                />
              </div>
              <b>{error ? '—' : r.count}</b>
            </div>
          ))}
        </div>
      </section>
      <section className="growth-panel analytics-panel">
        <div className="panel-heading">
          <div>
            <div className="kicker">CAMPAIGN ATTRIBUTION</div>
            <h2>Enquiries by campaign</h2>
            <p>
              Computed live from enquiry attribution data (first-touch UTM). No counters are
              maintained by hand. Untagged enquiries are bucketed separately.
            </p>
          </div>
        </div>
        {attributionError ? (
          <div className="alert">
            Campaign attribution is unavailable. Check the lifecycle migration.
          </div>
        ) : attributionRows.length ? (
          <div className="analytics-list">
            {attributionRows.map((row) => (
              <div key={row.campaign}>
                <span>{row.campaign}</span>
                <div className="bar-track">
                  <div
                    style={{
                      width: `${attributionRows[0].enquiries ? (row.enquiries / attributionRows[0].enquiries) * 100 : 0}%`,
                    }}
                  />
                </div>
                <b>{row.enquiries}</b>
              </div>
            ))}
          </div>
        ) : (
          <p className="muted">
            No attributable enquiries yet. Tag campaign links with UTM parameters to populate this.
          </p>
        )}
      </section>
      <section className="growth-panel analytics-panel">
        <div className="panel-heading">
          <div>
            <div className="kicker">DETERMINISTIC ANALYSIS</div>
            <h2>What the recorded attribution data says</h2>
            <p>
              Computed from the figures above — no model, no estimates. UTM attribution shows
              association, not causation.
            </p>
          </div>
        </div>
        <ul className="intel-list">
          {analysis.insights.map((insight) => (
            <li key={insight.title} data-tone={insight.tone}>
              <div className="intel-head">
                <b>{insight.title}</b>
                <span className="badge">{insight.confidence} confidence</span>
              </div>
              <p>{insight.detail}</p>
            </li>
          ))}
        </ul>
      </section>
      <section className="growth-panel analytics-panel">
        <div className="panel-heading">
          <div>
            <div className="kicker">BUSINESS PERFORMANCE SUMMARY</div>
            <h2>Recorded performance at a glance</h2>
            <p>{INTELLIGENCE_DISCLAIMER}</p>
          </div>
        </div>
        <p className="intel-headline">
          <b>{summary.headline}</b> <span className="badge">{summary.confidence} confidence</span>
        </p>
        <ul className="intel-list">
          {summary.lines.map((line) => (
            <li key={line.heading} data-tone="neutral">
              <div className="intel-head">
                <b>{line.heading}</b>
              </div>
              <p>{line.text}</p>
            </li>
          ))}
        </ul>
        <p className="print-hidden" style={{ marginTop: '12px' }}>
          <a className="gold-button" href="/admin/export/business-summary">
            Export CSV
          </a>
        </p>
        {summary.gaps.length > 0 && (
          <p className="muted">
            Not measured yet: {summary.gaps.join(', ')}. These stay blank until the data exists —
            they are never estimated.
          </p>
        )}
      </section>
      <div className="safety-banner">
        <div>
          <b>More insight requires more data</b>
          <p>
            Email delivery and revenue are not tracked yet. Site traffic, sessions and conversions
            live under <Link href="/admin/analytics">Owner dashboard → Analytics</Link>.
          </p>
        </div>
      </div>
    </div>
  );
}
