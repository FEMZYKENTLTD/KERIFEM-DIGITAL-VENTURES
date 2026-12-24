import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ServicePricing from '../components/ServicePricing';
import { BUDGET_OPTIONS } from '../lib/budget';
import { serviceFunnel } from '../lib/service-funnel';
import {
  OVERALL_SERVICE_BUDGET_BAND,
  SERVICE_PRICE_BANDS,
  servicePriceBandForLabel,
} from '../lib/service-pricing';

const expectedPriceBands: Record<string, string> = {
  software: '$1,000–$9,999+',
  web: '$250–$4,999+',
  ai: '$500–$10,000+',
  automation: '$500–$10,000+',
  design: '$250–$499+',
  writing: '$250–$499+',
  training: '$100–$299+',
};

assert.equal(OVERALL_SERVICE_BUDGET_BAND, '$100–$10,000+');
assert.deepEqual(
  Object.fromEntries(
    Object.entries(serviceFunnel).map(([slug, funnel]) => [slug, funnel.budgetBand]),
  ),
  expectedPriceBands,
  'all seven indicative planning bands remain unchanged',
);
assert.deepEqual(
  SERVICE_PRICE_BANDS.map(({ slug, budgetBand }) => [slug, budgetBand]),
  Object.entries(expectedPriceBands),
  'the service directory uses the same service planning bands',
);

for (const [slug, budgetBand] of Object.entries(expectedPriceBands)) {
  const label = SERVICE_PRICE_BANDS.find((service) => service.slug === slug)?.label;
  assert.ok(label, `${slug} has a service label`);
  assert.equal(servicePriceBandForLabel(label), budgetBand);

  const markup = renderToStaticMarkup(
    createElement(ServicePricing, {
      budgetBand,
      serviceLabel: label,
    }),
  );
  assert.match(markup, /Indicative USD planning band/);
  assert.ok(markup.includes(`<strong>${budgetBand} USD</strong>`));
  assert.match(markup, /role="group"/);
  assert.doesNotMatch(markup, /<del|<s(?:\s|>)|festive|50\s*%\s*off|standard price/i);
}

assert.deepEqual(BUDGET_OPTIONS, [
  '$100–$249',
  '$250–$499',
  '$500–$999',
  '$1,000–$2,499',
  '$2,500–$9,999',
  '$10,000+',
  'Undecided',
]);
assert.equal(servicePriceBandForLabel('Unknown service'), undefined);

const overallMarkup = renderToStaticMarkup(
  createElement(ServicePricing, { budgetBand: OVERALL_SERVICE_BUDGET_BAND, compact: true }),
);
assert.ok(overallMarkup.includes('<strong>$100–$10,000+ USD</strong>'));
assert.doesNotMatch(overallMarkup, /<del|<s(?:\s|>)|festive|50\s*%\s*off/i);

console.log(
  'All seven indicative USD service planning bands match their records; rendered pricing contains no discount or comparison-price claims; enquiry budget options are unchanged.',
);
