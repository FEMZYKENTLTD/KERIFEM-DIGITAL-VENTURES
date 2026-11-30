import { ownerSession } from '@/lib/admin-auth';
import {
  analyzeCampaignPerformance,
  buildBusinessPerformanceSummary,
} from '@/lib/growth/intelligence';

export const dynamic = 'force-dynamic';

const esc = (value: string) => `"${value.replaceAll('"', '""')}"`;
const row = (cells: Array<string | number | null | undefined>) =>
  cells.map((c) => esc(c == null ? '' : String(c))).join(',');

/**
 * Owner-only CSV export of the business performance summary.
 * Every figure comes from recorded data; missing inputs export as empty cells
 * with "not measured" labels — nothing is estimated.
 */
export async function GET() {
  const db = await ownerSession();
  if (!db) return new Response('Unauthorized', { status: 401 });

  const fourteenDaysOut = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
  const num = (r: { count: number | null; error: unknown }): number | null =>
    r.error ? null : (r.count ?? 0);

  const [
    enquiriesCount,
    sentCount,
    acceptedCount,
    activeCount,
    completedCount,
    retentionCount,
    attributionResult,
  ] = await Promise.all([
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
    db.from('growth_campaign_attribution').select('*').limit(50),
  ]);

  const summary = buildBusinessPerformanceSummary({
    periodLabel: 'all recorded time',
    enquiries: num(enquiriesCount),
    proposalsSent: num(sentCount),
    proposalsAccepted: num(acceptedCount),
    activeProjects: num(activeCount),
    completedProjects: num(completedCount),
    retentionReviewsDue: num(retentionCount),
    website: null,
    pipelineValue: null,
  });
  const attribution = (attributionResult.data ?? []) as Array<{
    campaign: string;
    enquiries: number;
    first_enquiry_at: string | null;
    last_enquiry_at: string | null;
  }>;
  const analysis = analyzeCampaignPerformance(attribution);

  const stamp = new Date().toISOString().slice(0, 10);
  const lines = [
    row(['KERIFEM DIGITAL VENTURES — business performance summary']),
    row(['Generated', stamp]),
    row(['Scope', 'All recorded time (not a financial statement)']),
    '',
    row(['Headline', summary.headline]),
    row(['Confidence', summary.confidence]),
    '',
    row(['Section', 'Detail']),
    ...summary.lines.map((l) => row([l.heading, l.text])),
    '',
    row(['Not measured', summary.gaps.join('; ') || 'none']),
    '',
    row(['Campaign', 'Enquiries', 'First enquiry', 'Last enquiry']),
    ...attribution.map((r) =>
      row([r.campaign, r.enquiries, r.first_enquiry_at ?? '', r.last_enquiry_at ?? '']),
    ),
    '',
    row(['Deterministic analysis']),
    ...analysis.insights.map((i) =>
      row([i.tone, i.title, i.detail, `confidence: ${i.confidence}`]),
    ),
    '',
    row([
      'Note',
      'Figures computed from recorded data only. Indicative ranges, not quotes. Website analytics are reported separately at /admin/analytics.',
    ]),
  ];

  return new Response(lines.join('\r\n'), {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="kerifem-business-summary-${stamp}.csv"`,
      'cache-control': 'no-store',
    },
  });
}
