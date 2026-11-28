import assert from 'node:assert/strict';
import { paidProvidersAllowed } from '../lib/growth/cost-policy';
import { analyseProspect, type AnalysisProspect } from '../lib/growth/free-analysis';
assert.equal(paidProvidersAllowed({}), false);
assert.equal(paidProvidersAllowed({ GROWTHOS_ALLOW_PAID_PROVIDERS: 'false' }), false);
assert.equal(paidProvidersAllowed({ GROWTHOS_ALLOW_PAID_PROVIDERS: 'true' }), true);
const blank: AnalysisProspect = {
  name: 'Example Business',
  website: '',
  industry: '',
  location: '',
  email: '',
  notes: '',
  stage: 'new',
};
const missing = analyseProspect(blank, []);
assert.match(missing.reviewCategory, /presence/);
assert.match(missing.unknowns.join(' '), /does not establish/);
assert.doesNotMatch(missing.draft!, /you (?:have no|need a|lack)/i);
assert.ok(missing.draft?.includes('Example Business'));
const target = analyseProspect(
  { ...blank, website: 'https://example.com', industry: 'Real Estate' },
  [{ id: 'e1', kind: 'observed', claim: 'Example evidence', source_url: 'https://example.com' }],
);
assert.match(target.reviewCategory, /target-sector/);
assert.equal(target.evidence[0].id, 'e1');
assert.match(target.unknowns.join(' '), /quality/);
assert.equal(analyseProspect({ ...blank, stage: 'suppressed' }, []).draft, null);
assert.equal(
  analyseProspect({ ...blank, website: 'https://facebook.com/example' }, []).reviewCategory,
  'Review website presence first',
);
assert.equal(
  analyseProspect({ ...blank, website: 'https://example.com', industry: 'Plumbing' }, [])
    .reviewCategory,
  'Research before prioritising',
);
console.log('Free analysis checks passed; no provider or website requests were made.');
