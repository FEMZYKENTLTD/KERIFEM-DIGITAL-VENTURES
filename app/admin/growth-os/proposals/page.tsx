import Link from 'next/link';
import { ArrowRight, FileText } from 'lucide-react';
import { requireOwner } from '@/lib/admin-auth';

export const dynamic = 'force-dynamic';

const STATUSES = ['draft', 'sent', 'accepted', 'declined', 'expired'] as const;

export default async function ProposalsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const db = await requireOwner();
  const params = await searchParams;
  const status = typeof params.status === 'string' ? params.status : undefined;
  let query = db
    .from('growth_proposals')
    .select(
      'id,title,service,currency,budget_min,budget_max,status,version,valid_until,prospect_id,updated_at,growth_prospects(name)',
    )
    .order('updated_at', { ascending: false })
    .limit(100);
  if (status && (STATUSES as readonly string[]).includes(status))
    query = query.eq('status', status);
  const { data: proposals, error } = await query;
  return (
    <div className="growth-content">
      <div className="page-heading">
        <div>
          <div className="kicker">
            <span /> PROPOSALS & QUOTATIONS
          </div>
          <h1>
            Proposals<span className="gold">.</span>
          </h1>
          <p>
            Budgets shown are indicative ranges, never fixed quotes. Only you can send a proposal —
            this workspace records status, it does not email anyone.
          </p>
        </div>
        <FileText size={26} aria-hidden="true" />
      </div>
      {error && (
        <div className="alert" role="alert">
          Proposals are unavailable. Check the lifecycle migration and database connection.
        </div>
      )}
      <nav className="crm-status-filters" aria-label="Filter by status">
        <Link href="/admin/growth-os/proposals" className={!status ? 'is-active' : undefined}>
          All
        </Link>
        {STATUSES.map((value) => (
          <Link
            key={value}
            href={`/admin/growth-os/proposals?status=${value}`}
            className={status === value ? 'is-active' : undefined}
          >
            {value}
          </Link>
        ))}
      </nav>
      {proposals && proposals.length > 0 ? (
        <div className="projects-grid">
          {proposals.map((proposal) => {
            const client = Array.isArray(proposal.growth_prospects)
              ? proposal.growth_prospects[0]
              : proposal.growth_prospects;
            return (
              <Link
                key={proposal.id}
                href={`/admin/growth-os/prospects/${proposal.prospect_id}`}
                className="project-card"
              >
                <div className="crm-opportunity-head">
                  <b>{proposal.title}</b>
                  <span className="badge">
                    {proposal.status} · v{proposal.version}
                  </span>
                </div>
                <small>
                  {client?.name ? `For ${client.name} · ` : ''}
                  {proposal.service ? `${proposal.service} · ` : ''}
                  {proposal.budget_min != null || proposal.budget_max != null
                    ? `${proposal.currency} ${proposal.budget_min ?? 0}–${proposal.budget_max ?? '—'} (indicative) · `
                    : ''}
                  {proposal.valid_until ? `valid until ${proposal.valid_until}` : 'no expiry'}
                </small>
                <span className="project-progress-label">
                  Manage on prospect page <ArrowRight size={13} aria-hidden="true" />
                </span>
              </Link>
            );
          })}
        </div>
      ) : (
        !error && (
          <p className="muted">No proposals{status ? ` with status “${status}”` : ''} yet.</p>
        )
      )}
    </div>
  );
}
