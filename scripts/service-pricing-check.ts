import assert from 'node:assert/strict';
import { serviceFunnel } from '../lib/service-funnel';
import { doubleReferenceBudgetBand } from '../lib/service-pricing';

const expectedReferenceBands: Record<string, string> = {
  software: '$2,000–$20,000+',
  web: '$500–$10,000+',
  ai: '$1,000–$20,000+',
  automation: '$1,000–$20,000+',
  design: '$500–$1,000+',
  writing: '$500–$1,000+',
  training: '$200–$600+',
};

assert.deepEqual(Object.keys(serviceFunnel).sort(), Object.keys(expectedReferenceBands).sort());

for (const [slug, funnel] of Object.entries(serviceFunnel)) {
  assert.doesNotMatch(funnel.budgetBand, /\bUSD\b/, `${slug} stores a currency-free range`);
  assert.equal(
    doubleReferenceBudgetBand(funnel.budgetBand),
    expectedReferenceBands[slug],
    `${slug} reference range is doubled and rounded as requested`,
  );

  const currentPrice = `Indicative: ${funnel.budgetBand} USD`;
  const referencePrice = `2× reference: ${doubleReferenceBudgetBand(funnel.budgetBand)} USD`;
  assert.equal(
    (currentPrice.match(/\bUSD\b/g) ?? []).length,
    1,
    `${slug} current price has one USD`,
  );
  assert.equal(
    (referencePrice.match(/\bUSD\b/g) ?? []).length,
    1,
    `${slug} reference price has one USD`,
  );
}

assert.equal(doubleReferenceBudgetBand('$250–$4,999+'), '$500–$10,000+');
assert.equal(doubleReferenceBudgetBand('$100–$10,000+'), '$200–$20,000+');
console.log(
  'All seven service price bands, the overview band, 2× references, and USD labels are consistent.',
);
