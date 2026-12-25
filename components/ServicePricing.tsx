import React from 'react';

type PriceValuesProps = {
  budgetBand: string;
};

type Props = {
  budgetBand: string;
  compact?: boolean;
  serviceLabel?: string;
};

export function ServicePriceValues({ budgetBand }: PriceValuesProps) {
  return (
    <p className="svc-price-band-amount">
      <strong>{budgetBand} USD</strong>
    </p>
  );
}

export default function ServicePricing({ budgetBand, compact = false, serviceLabel }: Props) {
  const groupLabel = serviceLabel
    ? `Indicative USD planning band for ${serviceLabel}`
    : 'Indicative USD planning band across services';

  return (
    <div
      className={compact ? 'svc-price-band svc-price-band--compact' : 'svc-price-band'}
      role="group"
      aria-label={groupLabel}
    >
      <p className="svc-price-band-label">Indicative USD planning band</p>
      <ServicePriceValues budgetBand={budgetBand} />
    </div>
  );
}
