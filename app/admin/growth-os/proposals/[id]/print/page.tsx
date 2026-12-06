import { notFound } from 'next/navigation';
import { z } from 'zod';
import PrintButton from '@/components/admin/PrintButton';
import { loadProposalDocument } from '../load';

export const dynamic = 'force-dynamic';

/**
 * Print-optimised proposal document. Owner-only — the owner prints to PDF
 * (browser print dialog) and shares it manually. Nothing is emailed and no
 * public link exists from here.
 */
export default async function PrintableProposalPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();
  const proposal = await loadProposalDocument(id);
  if (!proposal) notFound();
  const today = new Date().toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  const budget =
    proposal.budget_min != null || proposal.budget_max != null
      ? `${proposal.currency} ${proposal.budget_min ?? 0} – ${proposal.budget_max ?? '—'} (indicative range, not a fixed quotation)`
      : 'To be scoped together';
  const accepted = proposal.status === 'accepted';
  return (
    <div className="growth-content">
      <div className="print-hidden" style={{ marginBottom: '12px' }}>
        <PrintButton label="Print / Save as PDF" />
      </div>
      <article className="print-sheet">
        <header>
          <h1>KERIFEM DIGITAL VENTURES</h1>
          <div className="print-meta">
            <span>Proposal · v{proposal.version}</span>
            <span>Date: {today}</span>
            {proposal.clientName ? <span>Prepared for: {proposal.clientName}</span> : null}
            {proposal.clientLocation ? <span>Location: {proposal.clientLocation}</span> : null}
          </div>
        </header>
        <h2>{proposal.title}</h2>
        <h2>Understood need</h2>
        <p style={{ whiteSpace: 'pre-wrap' }}>
          {proposal.scope || 'Scope to be confirmed together.'}
        </p>
        <h2>Deliverables</h2>
        <p style={{ whiteSpace: 'pre-wrap' }}>{proposal.deliverables || '—'}</p>
        {proposal.assumptions ? (
          <>
            <h2>Working assumptions</h2>
            <p style={{ whiteSpace: 'pre-wrap' }}>{proposal.assumptions}</p>
          </>
        ) : null}
        <h2>Indicative commercials</h2>
        <p>{budget}</p>
        <p>
          Service area: {proposal.service || '—'} · Valid until{' '}
          {proposal.valid_until ?? 'further notice'}. All figures are indicative planning ranges,
          not a binding quotation; final scope and commercials are agreed in writing before work
          begins.
        </p>
        <div className="print-status-line">
          {accepted
            ? `Recorded as ACCEPTED (version ${proposal.version}). Delivery follows the accepted scope.`
            : `Status: ${proposal.status.toUpperCase()} — this document is for discussion and is not binding, not an invoice and not an acceptance of any obligation.`}
        </div>
        <footer className="print-footer">
          KERIFEM DIGITAL VENTURES · kerifemdigitalventures@gmail.com ·
          kerifem-digital-ventures.vercel.app · Proposal v{proposal.version} generated {today}.
        </footer>
      </article>
    </div>
  );
}
