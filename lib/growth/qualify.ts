/**
 * Deterministic data-completeness scorecard for a prospect.
 *
 * This is NOT a judgement on the business, its intent or its value — it measures how
 * much verified context exists to support an owner decision. Missing data is unknown,
 * never automatically disqualifying, and stage never changes without the owner.
 */
export type QualificationInput = {
  name: string;
  website: string;
  industry: string;
  location: string;
  email: string;
  notes: string;
  stage: string;
};

export type QualificationEvidence = { kind: string; source_url: string };

export type Qualification = {
  score: number;
  band: 'not ready' | 'gathering context' | 'ready for owner review';
  reasons: Array<{ points: number; detail: string }>;
  checklist: string[];
};

export function qualifyProspect(
  prospect: QualificationInput,
  evidence: QualificationEvidence[],
  hasCompletedServiceMatch: boolean,
): Qualification {
  const reasons: Array<{ points: number; detail: string }> = [];
  const checklist: string[] = [];
  const add = (points: number, detail: string, done: boolean) => {
    if (done) reasons.push({ points, detail });
    else checklist.push(detail);
  };

  add(10, 'Website URL recorded', Boolean(prospect.website.trim()));
  add(5, 'Location recorded', Boolean(prospect.location.trim()));
  add(5, 'Industry recorded', Boolean(prospect.industry.trim()));
  add(10, 'Business email recorded', Boolean(prospect.email.trim()));
  add(10, 'Research notes recorded', Boolean(prospect.notes.trim()));
  add(15, 'At least one piece of sourced evidence', evidence.length >= 1);
  add(
    10,
    'Evidence from two or more independent kinds',
    new Set(evidence.map((e) => e.kind)).size >= 2,
  );
  add(15, 'A completed service-match review exists', hasCompletedServiceMatch);
  add(10, 'Stage advanced past first capture', !['new', 'researching'].includes(prospect.stage));
  add(10, 'Name is specific enough to act on', prospect.name.trim().length >= 5);

  const score = Math.min(
    100,
    reasons.reduce((sum, reason) => sum + reason.points, 0),
  );
  const band =
    score >= 70 ? 'ready for owner review' : score >= 40 ? 'gathering context' : 'not ready';
  return { score, band, reasons, checklist };
}
