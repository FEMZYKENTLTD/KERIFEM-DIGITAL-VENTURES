import { serviceFunnel } from './service-funnel';
import { services } from './services';

export const FESTIVE_PRICING_BADGE = 'Festive offer · 50% off';
export const OVERALL_SERVICE_BUDGET_BAND = '$100–$10,000+';

/** Return the exact 2× display range for a customer-facing promotional price. */
export function doublePriceBand(currentBand: string) {
  if (!/^\$[\d,]+(?:–\$[\d,]+)?\+?$/.test(currentBand)) {
    throw new Error(`Unsupported service price range: ${currentBand}`);
  }

  return currentBand.replace(/\$([\d,]+)/g, (_match, amount: string) => {
    const doubled = Number(amount.replaceAll(',', '')) * 2;
    return `$${doubled.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
  });
}

export const OVERALL_SERVICE_STANDARD_BAND = doublePriceBand(OVERALL_SERVICE_BUDGET_BAND);

export const SERVICE_PRICE_BANDS: ReadonlyArray<{
  slug: string;
  label: string;
  budgetBand: string;
  standardBudgetBand: string;
}> = services.map(([slug, label]) => {
  const budgetBand = serviceFunnel[slug].budgetBand;
  return {
    slug,
    label,
    budgetBand,
    standardBudgetBand: doublePriceBand(budgetBand),
  };
});

export function servicePriceBandForLabel(serviceLabel?: string | null) {
  if (!serviceLabel) return undefined;
  return SERVICE_PRICE_BANDS.find(({ label }) => label === serviceLabel)?.budgetBand;
}

export function standardPriceBandForLabel(serviceLabel?: string | null) {
  if (!serviceLabel) return undefined;
  return SERVICE_PRICE_BANDS.find(({ label }) => label === serviceLabel)?.standardBudgetBand;
}
