import { doubleReferenceBudgetBand } from '@/lib/service-pricing';

type Props = {
  budgetBand: string;
  compact?: boolean;
};

export default function ServicePricing({ budgetBand, compact = false }: Props) {
  const referenceBand = doubleReferenceBudgetBand(budgetBand);

  return (
    <div
      className={compact ? 'svc-promo-price svc-promo-price--compact' : 'svc-promo-price'}
      role="group"
      aria-label="Festive period rush promotional pricing"
    >
      <p className="svc-promo-kicker">Festive period rush promo</p>
      <p className="svc-promo-line svc-promo-reference">
        <span className="svc-promo-label">2× reference:</span>
        <del>{referenceBand} USD</del>
      </p>
      <p className="svc-promo-line svc-promo-current">
        <span className="svc-promo-label">Indicative:</span>
        <strong>{budgetBand} USD</strong>
      </p>
      <p className="svc-promo-note">
        {compact
          ? 'Current range unchanged. The 2× reference is not a previous quote.'
          : 'Your current indicative range is unchanged. The crossed-out range is a 2× comparison, not a previous quote or a fixed package price. Final pricing is agreed after scoping.'}
      </p>
    </div>
  );
}
