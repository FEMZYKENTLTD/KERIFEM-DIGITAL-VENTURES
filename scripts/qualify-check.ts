/** GrowthOS qualification + proposal builder regression tests. Run with: npm run test:qualify */
import assert from 'node:assert/strict';
import { qualifyProspect } from '../lib/growth/qualify';
import { buildProposalOutline } from '../lib/growth/proposal';
import { BUDGET_BANDS } from '../lib/budget';

let passed = 0;
const check = (condition: unknown, message: string) => {
  assert.ok(condition, message);
  passed += 1;
};

console.log('— GrowthOS qualification & proposal checks —\n');

const empty = qualifyProspect(
  { name: '', website: '', industry: '', location: '', email: '', notes: '', stage: 'new' },
  [],
  false,
);
check(empty.score === 0, 'empty prospect scores 0');
check(empty.band === 'not ready', 'empty prospect is not ready');

const rich = qualifyProspect(
  {
    name: 'Knowledge Land Academy',
    website: 'https://knowledgeland.ng',
    industry: 'education',
    location: 'Lagos',
    email: 'info@knowledgeland.ng',
    notes: 'Owner discussed CBT replacement in January visit.',
    stage: 'qualified',
  },
  [
    { kind: 'observed', source_url: 'https://knowledgeland.ng' },
    { kind: 'inference', source_url: '' },
  ],
  true,
);
check(rich.score >= 80, 'rich prospect scores high');
check(rich.band === 'ready for owner review', 'rich prospect ready for review');
check(rich.checklist.length === 0, 'rich prospect has no open checklist items');

const partial = qualifyProspect(
  {
    name: 'Ada',
    website: 'https://ada.example.com',
    industry: '',
    location: 'Lagos',
    email: '',
    notes: '',
    stage: 'new',
  },
  [{ kind: 'observed', source_url: 'https://ada.example.com' }],
  false,
);
check(partial.score > 0 && partial.score < 70, 'partial prospect scores between bands');
check(partial.checklist.length > 0, 'partial prospect gets a checklist');

const outline = buildProposalOutline({
  prospectName: 'Knowledge Land Academy',
  serviceSlug: 'software',
  bandValue: '$1,000–$2,499',
  date: '28 November 2026',
});
check(
  typeof outline === 'string' && outline!.includes('Knowledge Land Academy'),
  'outline names the prospect',
);
check(outline!.includes('Custom Software & Application Development'), 'outline names the service');
check(outline!.includes('$1,000–$2,499'), 'outline carries the selected band');
check(/not sent, not binding/i.test(outline!), 'outline is marked as a non-binding draft');
check(/explicitly excludes|EXCLUSIONS/i.test(outline!), 'outline lists exclusions');

for (const band of BUDGET_BANDS) {
  const o = buildProposalOutline({
    prospectName: 'Test Co',
    serviceSlug: 'web',
    bandValue: band.value,
    date: '28 November 2026',
  });
  check(o !== null, `web proposal builds for band ${band.value}`);
}
check(
  buildProposalOutline({ prospectName: 'X', serviceSlug: 'nope', bandValue: '$100–$249' }) === null,
  'unknown service returns null',
);
check(
  buildProposalOutline({ prospectName: 'X', serviceSlug: 'web', bandValue: 'not-a-band' }) === null,
  'unknown band returns null',
);

console.log(`\nAll qualification & proposal checks passed: ${passed} assertions.`);
