/**
 * Deterministic draft-proposal outline builder.
 *
 * The output is a DRAFT in the owner's browser — nothing is stored, sent, or shared.
 * Every external step (sending, follow-ups, calendar invites) requires explicit owner
 * approval and action outside this tool. Budget figures are indicative band guidance
 * from lib/budget — never a quoted price.
 */
import { services } from '../services';
import { serviceDetails } from '../service-details';
import { serviceExpanded } from '../service-expanded';
import { serviceFunnel } from '../service-funnel';
import { BUDGET_BANDS } from '../budget';

export type ProposalInput = {
  prospectName: string;
  serviceSlug: string;
  bandValue: string;
  date?: string;
};

export function buildProposalOutline({
  prospectName,
  serviceSlug,
  bandValue,
  date,
}: ProposalInput): string | null {
  const service = services.find(([id]) => id === serviceSlug);
  const funnel = serviceFunnel[serviceSlug];
  const details = serviceDetails[serviceSlug as keyof typeof serviceDetails];
  const expanded = serviceExpanded[serviceSlug as keyof typeof serviceExpanded];
  const band = BUDGET_BANDS.find((b) => b.value === bandValue);
  if (!service || !funnel || !details || !expanded || !band) return null;
  const [, , title] = service;
  const today =
    date ??
    new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  const [, discovery, delivery, output] = details;

  return [
    `PROPOSAL OUTLINE — ${title}`,
    `Prepared by KERIFEM DIGITAL VENTURES for ${prospectName} · ${today}`,
    '',
    'Status: DRAFT for owner review — not sent, not binding, not an invoice.',
    '',
    '1. UNDERSTOOD NEED (edit before use)',
    `${expanded.introduction}`,
    '',
    '2. PROPOSED APPROACH',
    `Starting point: ${discovery}`,
    `How we work: ${delivery}`,
    '',
    '3. DELIVERABLES',
    ...funnel.deliverables.map((d) => `- ${d}`),
    '',
    '4. WHAT YOU RECEIVE AT HANDOVER',
    output,
    '',
    '5. INDICATIVE COMMERCIALS (not a quote)',
    `Band: ${band.value} USD — ${band.level}: ${band.description}`,
    `${funnel.budgetNote}`,
    'Final figures are agreed per project after a short brief and confirmed in writing before work begins.',
    '',
    '6. EXPLICIT EXCLUSIONS (unless agreed in writing)',
    '- Hosting, domains, third-party licences and subscription fees',
    '- Work outside the agreed first release and change requests',
    '- Ongoing maintenance after handover',
    '- Guaranteed rankings, traffic, revenue or other outcomes',
    '',
    '7. TIMELINE',
    'Agreed per project after the brief. We confirm an honest estimate before starting; we do not pad or invent schedules.',
    '',
    '8. NEXT STEPS',
    '1. You review this outline and edit anything that misses the mark.',
    '2. We hold a short scope call and confirm the written quotation.',
    '3. Work begins only after the quotation is accepted in writing.',
    '',
    'Valid for 30 days. Questions: femzykenterprisesltd@gmail.com · +234 902 115 6310 (WhatsApp)',
  ].join('\n');
}
