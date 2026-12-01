import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { ArrowLeft, ArrowRight, History } from 'lucide-react';
import PrintButton from '@/components/admin/PrintButton';
import { loadProposalDocument } from './load';

export const dynamic = 'force-dynamic';

export default async function ProposalDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();
  const proposal = await loadProposalDocument(id);
  if (!proposal) notFound();
  const budget =
    proposal.budget_min != null || proposal.budget_max != null
      ? `${proposal.currency} ${proposal.budget_min ?? 0}–${proposal.budget_max ?? '—'} (indicative, not a quote)`
      : 'Not specified';
  return (
    <div className="growth-content">
      <Link href="/admin/growth-os/proposals" className="back-link print-hidden">
        <ArrowLeft size={16} /> All proposals
      </Link>
      <div className="page-heading">
        <div>
          <div className="kicker">
            <span /> PROPOSAL DETAIL
          </div>
          <h1>
            {proposal.title}
            <span className="gold">.</span>
          </h1>
          <p>
            Version {proposal.version} · {proposal.status}
            {proposal.clientName ? ` · prepared for ${proposal.clientName}` : ''}
          </p>
        </div>
        <PrintButton />
      </div>
      <div className="profile-grid">
        <section className="growth-panel">
          <div className="kicker">COMMERCIALS</div>
          <h2>Overview</h2>
          <dl className="crm-facts">
            <div>
              <dt>Service</dt>
              <dd>{proposal.service || '—'}</dd>
            </div>
            <div>
              <dt>Indicative budget</dt>
              <dd>{budget}</dd>
            </div>
            <div>
              <dt>Valid until</dt>
              <dd>{proposal.valid_until ?? 'No expiry recorded'}</dd>
            </div>
            <div>
              <dt>Last updated</dt>
              <dd>{proposal.updated_at?.slice(0, 10) ?? '—'}</dd>
            </div>
          </dl>
          <div className="kicker" style={{ marginTop: '18px' }}>
            SCOPE
          </div>
          <p>{proposal.scope || 'Scope not recorded.'}</p>
          <div className="kicker" style={{ marginTop: '18px' }}>
            DELIVERABLES
          </div>
          <p style={{ whiteSpace: 'pre-wrap' }}>{proposal.deliverables || '—'}</p>
          {proposal.assumptions ? (
            <>
              <div className="kicker" style={{ marginTop: '18px' }}>
                ASSUMPTIONS
              </div>
              <p style={{ whiteSpace: 'pre-wrap' }}>{proposal.assumptions}</p>
            </>
          ) : null}
          <p className="field-hint print-hidden">
            Budget figures are indicative ranges. Nothing here is a fixed quotation, invoice or
            binding offer.
          </p>
        </section>
        <section className="growth-panel">
          <div className="panel-heading">
            <div>
              <div className="kicker">
                <History size={13} aria-hidden="true" /> VERSION HISTORY
              </div>
              <h2>Revision history</h2>
              <p>
                Every recorded status change and its note — {proposal.revisions.length} entr
                {proposal.revisions.length === 1 ? 'y' : 'ies'}.
              </p>
            </div>
          </div>
          {proposal.revisions.length ? (
            <div className="timeline">
              {proposal.revisions.map((rev) => (
                <div key={rev.version}>
                  <span className="timeline-dot" />
                  <p>
                    <b>v{rev.version}</b> — {rev.summary || 'revision recorded'}
                    <br />
                    <span className="muted">{rev.created_at?.slice(0, 10) ?? ''}</span>
                  </p>
                </div>
              ))}
            </div>
          ) : (
            <p className="muted">
              No revisions recorded yet. Marking the proposal sent or accepted records one
              automatically.
            </p>
          )}
          <div className="print-hidden" style={{ marginTop: '18px' }}>
            <Link className="gold-button" href={`/admin/growth-os/proposals/${proposal.id}/print`}>
              Open printable proposal <ArrowRight size={14} aria-hidden="true" />
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
}
