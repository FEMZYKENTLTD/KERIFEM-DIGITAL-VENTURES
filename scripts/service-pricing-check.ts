import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ServicePricing from '../components/ServicePricing';
import { serviceFunnel } from '../lib/service-funnel';
import {
  INDICATIVE_PRICING_LABEL,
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
assert.equal(INDICATIVE_PRICING_LABEL, 'Indicative pricing');
assert.deepEqual(
  Object.fromEntries(
    Object.entries(serviceFunnel).map(([slug, funnel]) => [slug, funnel.budgetBand]),
  ),
  expectedPriceBands,
  'all seven public service bands match the approved indicative prices',
);
assert.deepEqual(
  SERVICE_PRICE_BANDS.map(({ slug, budgetBand }) => [slug, budgetBand]),
  Object.entries(expectedPriceBands),
  'the enquiry form uses the same service price bands',
);

for (const [slug, funnel] of Object.entries(serviceFunnel)) {
  assert.doesNotMatch(funnel.budgetBand, /\bUSD\b/, `${slug} stores a currency-free range`);
  const service = SERVICE_PRICE_BANDS.find((item) => item.slug === slug);
  assert.ok(service, `${slug} is available as a customer-facing service option`);
  assert.equal(
    servicePriceBandForLabel(service.label),
    expectedPriceBands[slug],
    `${slug} service selection resolves to its published price band`,
  );

  const markup = renderToStaticMarkup(
    createElement(ServicePricing, {
      budgetBand: funnel.budgetBand,
      serviceLabel: service.label,
    }),
  );
  assert.match(markup, /Indicative pricing/);
  assert.match(markup, /Indicative price/);
  assert.ok(markup.includes(`${funnel.budgetBand} USD`), `${slug} shows its exact USD range`);
  assert.doesNotMatch(
    markup,
    /<del\b|reference|saving|discount|2×|2x/i,
    `${slug} does not imply a previous price, comparison or saving`,
  );
}

const overallMarkup = renderToStaticMarkup(
  createElement(ServicePricing, { budgetBand: OVERALL_SERVICE_BUDGET_BAND, compact: true }),
);
assert.ok(overallMarkup.includes('$100–$10,000+ USD'));
assert.doesNotMatch(overallMarkup, /<del\b|reference|saving|discount|2×|2x/i);

console.log(
  'All seven service bands, the overall $100 minimum, enquiry mapping, and honest indicative-price display are consistent.',
);
