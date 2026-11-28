import { isSocialSite } from './osm-import';

// Deterministic, local analysis. Missing data is unknown, not a finding of absence.
// No external calls, inferred diagnoses, claims about budgets, or automatic sending.
export type AnalysisProspect = {
  name: string;
  website: string;
  industry: string;
  location: string;
  email: string;
  notes: string;
  stage: string;
};
export type AnalysisEvidence = { id: string; kind: string; claim: string; source_url: string };
export type FreeAnalysis = {
  reviewCategory: string;
  reason: string;
  known: string[];
  unknowns: string[];
  evidence: AnalysisEvidence[];
  draft: string | null;
};

const targetIndustry =
  /\b(real estate|realtor|property|construction|contractor|building|law|legal|attorney|lawyer|medical|health|clinic|physician|doctor|dental)\b/i;
export function analyseProspect(
  prospect: AnalysisProspect,
  evidence: AnalysisEvidence[],
): FreeAnalysis {
  const known: string[] = [];
  const unknowns: string[] = [];
  const hasSite = Boolean(prospect.website.trim());
  const socialOnly = hasSite && isSocialSite(prospect.website);
  const hasIndustry = Boolean(prospect.industry.trim());
  if (socialOnly)
    known.push('A social or directory URL is recorded; an independent website may also exist.');
  else if (hasSite)
    known.push(
      'A website URL is recorded; its quality and ownership have not been automatically checked.',
    );
  else
    unknowns.push(
      'No website is recorded. This does not establish that the business has no website.',
    );
  if (hasIndustry)
    known.push(
      `Recorded industry: ${prospect.industry}. This has not been independently verified.`,
    );
  else unknowns.push('Industry is not recorded.');
  if (!prospect.location.trim()) unknowns.push('Location is not recorded.');
  if (!prospect.email.trim())
    unknowns.push(
      'No business email is recorded in the profile; review any separately saved contacts.',
    );
  if (!prospect.notes.trim() && evidence.length === 0)
    unknowns.push('No research notes or evidence have been recorded.');
  unknowns.push(
    'Website quality, decision-maker, budget, interest and permission to contact are unknown until reviewed.',
  );
  const isTarget = hasIndustry && targetIndustry.test(prospect.industry);
  const reviewCategory =
    !hasSite || socialOnly
      ? 'Review website presence first'
      : isTarget
        ? 'Review target-sector fit'
        : 'Research before prioritising';
  const reason = socialOnly
    ? 'Prioritised for a manual presence check because only a social or directory URL is recorded; an independent site may exist.'
    : !hasSite
      ? 'Prioritised for a manual presence check because the profile has no recorded website; the field may be incomplete.'
      : isTarget
        ? 'The recorded industry resembles a target sector. This is a keyword match, not proof of need or fit.'
        : 'The available fields are insufficient to determine a website opportunity.';
  const suppressed = prospect.stage === 'suppressed';
  // Generic editable starting point. No evidence is automatically asserted in the email.
  const draft = suppressed
    ? null
    : `Subject: A question about your online presence\n\nHello ${prospect.name},\n\nI’m reaching out from KERIFEM Digital Ventures. We help businesses with websites and digital services. Would you be open to a brief conversation about your current online presence and priorities?\n\nIf this is not relevant, please let me know and I won’t follow up.\n\nBest,\nKERIFEM Digital Ventures`;
  return { reviewCategory, reason, known, unknowns, evidence: evidence.slice(0, 20), draft };
}
