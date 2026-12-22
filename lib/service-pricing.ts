import { serviceFunnel } from './service-funnel';
import { services } from './services';

export const INDICATIVE_PRICING_LABEL = 'Indicative pricing';
export const OVERALL_SERVICE_BUDGET_BAND = '$100–$10,000+';

export const SERVICE_PRICE_BANDS: ReadonlyArray<{
  slug: string;
  label: string;
  budgetBand: string;
}> = services.map(([slug, label]) => ({
  slug,
  label,
  budgetBand: serviceFunnel[slug].budgetBand,
}));

export function servicePriceBandForLabel(serviceLabel?: string | null) {
  if (!serviceLabel) return undefined;
  return SERVICE_PRICE_BANDS.find(({ label }) => label === serviceLabel)?.budgetBand;
}
