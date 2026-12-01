import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { requireOwner } from '@/lib/admin-auth';
import { stages, type Prospect } from '@/lib/growthos';
const opportunityStages = [
  ['lead', 'Lead'],
  ['qualified', 'Qualified'],
  ['discovery', 'Discovery'],
  ['proposal', 'Proposal'],
  ['negotiation', 'Negotiation'],
  ['won', 'Won'],
  ['lost', 'Lost'],
] as const;
type Opportunity = {
  id: string;
  name: string;
  service: string;
  currency: string;
  budget_min: number | null;
  budget_max: number | null;
  probability: number;
  expected_close: string | null;
  stage: string;
  prospect_id: string;
  growth_prospects: { name: string } | { name: string }[] | null;
};
export default async function PipelinePage() {
  const db = await requireOwner();
  const opportunityResults = await Promise.all(
    opportunityStages.map(async ([key, label]) => {
      const [count, rows] = await Promise.all([
        db
          .from('growth_opportunities')
          .select('*', { count: 'exact', head: true })
          .eq('stage', key),
        db
          .from('growth_opportunities')
          .select('*, growth_prospects(name)')
          .eq('stage', key)
          .order('expected_close', { ascending: true, nullsFirst: false })
          .limit(5),
      ]);
      return {
        key,
        label,
        count: count.count,
        rows: rows.data as Opportunity[] | null,
        error: count.error || rows.error,
      };
    }),
  );
  const weighted = opportunityResults.reduce((sum, r) => {
    if (r.error || !r.rows) return sum;
    return (
      sum +
      r.rows.reduce((stageSum, o) => {
        const midpoint =
          o.budget_min != null && o.budget_max != null
            ? (Number(o.budget_min) + Number(o.budget_max)) / 2
            : null;
        return stageSum + (midpoint ?? 0) * (o.probability / 100);
      }, 0)
    );
  }, 0);
  const results = await Promise.all(
    stages.map(async ([key, label]) => {
      const [count, rows] = await Promise.all([
        db.from('growth_prospects').select('*', { count: 'exact', head: true }).eq('stage', key),
        db
          .from('growth_prospects')
          .select('id,name,industry,location')
          .eq('stage', key)
          .order('updated_at', { ascending: false })
          .limit(5),
      ]);
      return {
        key,
        label,
        count: count.count,
        rows: rows.data as Pick<Prospect, 'id' | 'name' | 'industry' | 'location'>[] | null,
        error: count.error || rows.error,
      };
    }),
  );
  return (
    <div className="growth-content">
      <div className="page-heading">
        <div>
          <div className="kicker">
            <span /> OPPORTUNITY TRACKING
          </div>
          <h1>
            Your pipeline<span className="gold">.</span>
          </h1>
          <p>Follow every relationship, from first research to a meaningful outcome.</p>
        </div>
        <Link href="/admin/growth-os/prospects" className="outline-button">
          View all prospects <ArrowRight size={16} />
        </Link>
      </div>
      {results.some((r) => r.error) && (
        <div className="alert" role="alert">
          Pipeline data is unavailable. Check the GrowthOS database setup.
        </div>
      )}
      <div className="pipeline-grid">
        {results.map((r) => (
          <section className="pipeline-column" key={r.key}>
            <div className="pipeline-title">
              <b>{r.label}</b>
              <span>{r.error ? '—' : r.count}</span>
            </div>
            {r.rows?.map((p) => (
              <Link
                className="pipeline-item"
                key={p.id}
                href={`/admin/growth-os/prospects/${p.id}`}
              >
                <b>{p.name}</b>
                <small>
                  {[p.industry, p.location].filter(Boolean).join(' · ') || 'No details yet'}
                </small>
                <span>Open profile →</span>
              </Link>
            ))}
            {!r.error && !r.rows?.length && (
              <p className="pipeline-empty">No prospects in this stage</p>
            )}
            {!r.error && (r.count ?? 0) > 5 && (
              <Link href={`/admin/growth-os/prospects?stage=${r.key}`}>View all {r.count} →</Link>
            )}
          </section>
        ))}
      </div>

      <div className="section-heading" style={{ marginTop: 40 }}>
        <div>
          <div className="kicker">OPPORTUNITIES</div>
          <h2>Deal pipeline</h2>
          <p>
            Indicative value weighted by probability (midpoint of each range × probability).
            {weighted > 0
              ? ` Weighted open value in view: USD ${weighted.toLocaleString('en-GB', { maximumFractionDigits: 0 })}.`
              : ' No weighted value yet — add opportunities on prospect pages.'}
          </p>
        </div>
      </div>
      {opportunityResults.some((r) => r.error) && (
        <div className="alert" role="alert">
          Opportunities are unavailable. Check the lifecycle migration and database connection.
        </div>
      )}
      <div className="pipeline-grid">
        {opportunityResults.map((r) => (
          <section className="pipeline-column" key={r.key}>
            <div className="pipeline-title">
              <b>{r.label}</b>
              <span>{r.error ? '—' : r.count}</span>
            </div>
            {r.rows?.map((opportunity) => {
              const client = Array.isArray(opportunity.growth_prospects)
                ? opportunity.growth_prospects[0]
                : opportunity.growth_prospects;
              return (
                <Link
                  className="pipeline-item"
                  key={opportunity.id}
                  href={`/admin/growth-os/prospects/${opportunity.prospect_id}`}
                >
                  <b>{opportunity.name}</b>
                  <small>
                    {client?.name ?? 'Unknown client'}
                    {opportunity.budget_min != null || opportunity.budget_max != null
                      ? ` · ${opportunity.currency} ${opportunity.budget_min ?? 0}–${opportunity.budget_max ?? '—'} (indicative)`
                      : ''}
                    {` · ${opportunity.probability}%`}
                    {opportunity.expected_close ? ` · ${opportunity.expected_close}` : ''}
                  </small>
                  <span>Manage on prospect →</span>
                </Link>
              );
            })}
            {!r.error && !r.rows?.length && <p className="pipeline-empty">No opportunities here</p>}
          </section>
        ))}
      </div>
    </div>
  );
}
