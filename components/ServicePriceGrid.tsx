import Link from 'next/link';
import { ServicePriceValues } from './ServicePricing';
import { SERVICE_PRICE_BANDS } from '@/lib/service-pricing';

export default function ServicePriceGrid() {
  return (
    <ul
      className="kv-grid svc-price-grid"
      aria-label="Indicative service price bands in US dollars"
    >
      {SERVICE_PRICE_BANDS.map(({ slug, label, budgetBand }, index) => (
        <li key={slug}>
          <Link className="kv-card svc-price-card" href={`/services/${slug}`}>
            <span className="kv-label">
              0{index + 1} / {label}
            </span>
            <div
              className="svc-price-card-prices"
              role="group"
              aria-label={`Indicative USD planning band for ${label}`}
            >
              <span className="svc-price-band-label">Indicative USD planning band</span>
              <ServicePriceValues budgetBand={budgetBand} />
            </div>
            <span className="kv-text-link">View service details →</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
