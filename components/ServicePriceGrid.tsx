import Link from 'next/link';
import { ServicePriceValues } from './ServicePricing';
import { FESTIVE_PRICING_BADGE, SERVICE_PRICE_BANDS } from '@/lib/service-pricing';

export default function ServicePriceGrid() {
  return (
    <ul className="kv-grid svc-price-grid" aria-label="Festive service prices in US dollars">
      {SERVICE_PRICE_BANDS.map(({ slug, label, budgetBand, standardBudgetBand }, index) => (
        <li key={slug}>
          <Link className="kv-card svc-price-card" href={`/services/${slug}`}>
            <span className="kv-label">
              0{index + 1} / {label}
            </span>
            <div
              className="svc-price-card-prices"
              role="group"
              aria-label={`Festive offer pricing for ${label}, in US dollars`}
            >
              <span className="svc-promo-kicker">{FESTIVE_PRICING_BADGE}</span>
              <ServicePriceValues currentPrice={budgetBand} standardPrice={standardBudgetBand} />
            </div>
            <span className="kv-text-link">View service details →</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
