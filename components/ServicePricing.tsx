import React from 'react';
import { INDICATIVE_PRICING_LABEL } from '@/lib/service-pricing';

type Props = {
  budgetBand: string;
  compact?: boolean;
  serviceLabel?: string;
};

export default function ServicePricing({ budgetBand, compact = false, serviceLabel }: Props) {
  const priceLabel = serviceLabel ? `Indicative price for ${serviceLabel}` : 'Indicative price';

  return (
    <div
      className={compact ? 'svc-promo-price svc-promo-price--compact' : 'svc-promo-price'}
      role="group"
      aria-label={`${INDICATIVE_PRICING_LABEL}${serviceLabel ? ` for ${serviceLabel}` : ''}; price range in US dollars`}
    >
      <p className="svc-promo-kicker">{INDICATIVE_PRICING_LABEL}</p>
      <p className="svc-promo-line svc-promo-current">
        <span className="svc-promo-label">{priceLabel}:</span>
        <strong>{budgetBand} USD</strong>
      </p>
      <p className="svc-promo-note">
        {compact
          ? 'Prices are in USD. The final figure is agreed after scope is confirmed.'
          : 'Prices are in USD. This range guides scoping; it is not a fixed package or a quotation. Deliverables, timeline and final price are agreed before work starts.'}
      </p>
    </div>
  );
}
