import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ServicePricing from '../components/ServicePricing';
import { BUDGET_OPTIONS } from '../lib/budget';
import { serviceFunnel } from '../lib/service-funnel';
import {
  doublePriceBand,
  FESTIVE_PRICING_BADGE,
  OVERALL_SERVICE_BUDGET_BAND,
  OVERALL_SERVICE_STANDARD_BAND,
  SERVICE_PRICE_BANDS,
  servicePriceBandForLabel,
  standardPriceBandForLabel,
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

const expectedStandardBands: Record<string, string> = {
  software: '$2,000–$19,998+',
  web: '$500–$9,998+',
  ai: '$1,000–$20,000+',
  automation: '$1,000–$20,000+',
  design: '$500–$998+',
  writing: '$500–$998+',
  training: '$200–$598+',
};

assert.equal(OVERALL_SERVICE_BUDGET_BAND, '$100–$10,000+');
assert.equal(OVERALL_SERVICE_STANDARD_BAND, '$200–$20,000+');
assert.equal(FESTIVE_PRICING_BADGE, 'Festive offer · 50% off');
assert.deepEqual(
  Object.fromEntries(
    Object.entries(serviceFunnel).map(([slug, funnel]) => [slug, funnel.budgetBand]),
  ),
  expectedPriceBands,
  'all seven existing selling ranges remain unchanged',
);
assert.deepEqual(
  Object.fromEntries(
    SERVICE_PRICE_BANDS.map(({ slug, standardBudgetBand }) => [slug, standardBudgetBand]),
  ),
  expectedStandardBands,
  'each displayed standard range is exactly twice the existing selling range',
);
assert.deepEqual(
  SERVICE_PRICE_BANDS.map(({ slug, budgetBand }) => [slug, budgetBand]),
  Object.entries(expectedPriceBands),
  'the enquiry form uses the exact existing selling ranges',
);
assert.deepEqual(
  SERVICE_PRICE_BANDS.map(({ slug, standardBudgetBand }) => [slug, standardBudgetBand]),
  Object.entries(expectedStandardBands),
  'the service directory uses the same doubled standard ranges',
);

for (const [slug, currentPrice] of Object.entries(expectedPriceBands)) {
  const label = SERVICE_PRICE_BANDS.find((service) => service.slug === slug)?.label;
  assert.ok(label, `${slug} has a service label`);
  assert.equal(servicePriceBandForLabel(label), currentPrice);
  assert.equal(standardPriceBandForLabel(label), expectedStandardBands[slug]);
  assert.equal(doublePriceBand(currentPrice), expectedStandardBands[slug]);

  const markup = renderToStaticMarkup(
    createElement(ServicePricing, {
      budgetBand: currentPrice,
      serviceLabel: label,
    }),
  );
  const standardIndex = markup.indexOf(`<del>${expectedStandardBands[slug]} USD</del>`);
  const currentIndex = markup.indexOf(`<strong>${currentPrice} USD</strong>`);
  assert.ok(standardIndex >= 0, `${slug} displays the doubled standard price with del markup`);
  assert.ok(currentIndex > standardIndex, `${slug} displays the selling price directly afterwards`);
  assert.match(markup, /Festive offer · 50% off/);
  assert.match(markup, /role="group"/);
  assert.doesNotMatch(
    markup,
    /indicative pricing|current range unchanged|2\s*[×x]\s*reference|previous quote|scoping aid|fixed package|not a quotation/i,
  );
  assert.doesNotMatch(markup, /<p class="svc-promo-note/);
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
assert.equal(doublePriceBand('$100–$10,000+'), OVERALL_SERVICE_STANDARD_BAND);
assert.throws(() => doublePriceBand('undecided'), /Unsupported service price range/);
assert.equal(servicePriceBandForLabel('Unknown service'), undefined);
assert.equal(standardPriceBandForLabel('Unknown service'), undefined);

const overallMarkup = renderToStaticMarkup(
  createElement(ServicePricing, { budgetBand: OVERALL_SERVICE_BUDGET_BAND, compact: true }),
);
assert.ok(overallMarkup.includes('<del>$200–$20,000+ USD</del>'));
assert.ok(overallMarkup.includes('<strong>$100–$10,000+ USD</strong>'));

console.log(
  'All seven current selling prices, exact 2× standard prices, promotional markup, overall $100 minimum, and unchanged enquiry budget bands are consistent.',
);
