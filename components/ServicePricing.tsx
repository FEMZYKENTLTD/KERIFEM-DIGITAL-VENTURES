import React from 'react';
import { doublePriceBand, FESTIVE_PRICING_BADGE } from '@/lib/service-pricing';

type PriceValuesProps = {
  currentPrice: string;
  standardPrice?: string;
};

type Props = {
  budgetBand: string;
  compact?: boolean;
  serviceLabel?: string;
};

export function ServicePriceValues({ currentPrice, standardPrice }: PriceValuesProps) {
  const standard = standardPrice ?? doublePriceBand(currentPrice);

  return (
    <>
      <p className="svc-promo-standard">
        <del>{standard} USD</del>
      </p>
      <p className="svc-promo-current">
        <strong>{currentPrice} USD</strong>
      </p>
    </>
  );
}

export default function ServicePricing({ budgetBand, compact = false, serviceLabel }: Props) {
  const standardPrice = doublePriceBand(budgetBand);
  const groupLabel = serviceLabel
    ? `Festive service pricing for ${serviceLabel}, in US dollars`
    : 'Festive service pricing in US dollars';

  return (
    <div
      className={compact ? 'svc-promo-price svc-promo-price--compact' : 'svc-promo-price'}
      role="group"
      aria-label={groupLabel}
    >
      <p className="svc-promo-kicker">{FESTIVE_PRICING_BADGE}</p>
      <ServicePriceValues currentPrice={budgetBand} standardPrice={standardPrice} />
    </div>
  );
}
