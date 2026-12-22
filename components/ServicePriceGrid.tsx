import Link from 'next/link';
import { serviceFunnel } from '@/lib/service-funnel';
import { services } from '@/lib/services';

export default function ServicePriceGrid() {
  return (
    <ul
      className="kv-grid svc-price-grid"
      aria-label="Indicative service price ranges in US dollars"
    >
      {services.map(([slug, label], index) => (
        <li key={slug}>
          <Link className="kv-card svc-price-card" href={`/services/${slug}`}>
            <span className="kv-label">
              0{index + 1} / {label}
            </span>
            <strong>{serviceFunnel[slug].budgetBand} USD</strong>
            <span className="kv-text-link">View service details →</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
