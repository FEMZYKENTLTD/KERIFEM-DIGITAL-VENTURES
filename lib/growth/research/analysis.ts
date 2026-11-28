import type { WebsiteFindings } from './website';

// Review aid only. Page text, metadata and contacts are untrusted claims, not
// validated business facts. Nothing here invokes a provider or sends a message.
export type ResearchReview = {
  observations: { label: string; value: string; source: string }[];
  unknowns: string[];
  outreachGuidance: string[];
};
export function reviewWebsiteFindings(findings: WebsiteFindings): ResearchReview {
  const observations: ResearchReview['observations'] = [];
  if (findings.title)
    observations.push({ label: 'Page title', value: findings.title, source: findings.source });
  if (findings.description)
    observations.push({
      label: 'Page description',
      value: findings.description,
      source: findings.source,
    });
  if (findings.textExcerpt)
    observations.push({
      label: 'Homepage text excerpt',
      value: findings.textExcerpt,
      source: findings.source,
    });
  for (const value of findings.emails)
    observations.push({
      label: 'Email seen on homepage (unverified)',
      value,
      source: findings.source,
    });
  for (const value of findings.phones)
    observations.push({
      label: 'Phone linked on homepage (unverified)',
      value,
      source: findings.source,
    });
  const unknowns = [
    'Whether this site and contacts belong to the intended business.',
    'Website quality, accessibility, responsiveness and business performance were not assessed.',
    'Interest, budget, decision-maker identity, current contact accuracy and permission to email are unknown.',
    'Only the homepage was inspected; missing information may exist elsewhere.',
  ];
  return {
    observations,
    unknowns,
    outreachGuidance: [
      'Confirm identity and independently check the cited page before using any finding.',
      'Use only a relevant, verified business contact and review applicable outreach rules.',
      'Avoid claiming the website is broken or the business needs a service without supporting evidence.',
      'Prepare a human-reviewed message; no sending or opt-out processing is implemented here.',
    ],
  };
}
