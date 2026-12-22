/**
 * Budget bands for project enquiries.
 *
 * Stored value is the band's `value` string (persisted inside the enquiry
 * `payload` JSON — never rewrites history). Bands are indicative scope
 * guidance, not fixed packages and not a quote.
 *
 * Historical enquiries used the legacy ranges below. They remain valid on
 * input and are displayed verbatim (flagged as legacy) — never rewritten.
 */
export const BUDGET_BANDS = [
  {
    value: '$100–$249',
    level: 'Entry-Level',
    description: 'Focused tasks, small improvements and clearly bounded deliverables.',
  },
  {
    value: '$250–$499',
    level: 'Growth',
    description: 'Small projects and meaningful feature development.',
  },
  {
    value: '$500–$999',
    level: 'Professional',
    description: 'More complete deliverables and multi-stage work.',
  },
  {
    value: '$1,000–$2,499',
    level: 'Advanced',
    description: 'Larger builds, integrations and more involved requirements.',
  },
  {
    value: '$2,500–$9,999',
    level: 'Enterprise',
    description: 'Complex systems, multiple workstreams and structured delivery.',
  },
  {
    value: '$10,000+',
    level: 'Full Commitment',
    description: 'Extensive engagements, strategic builds and longer-term delivery.',
  },
  {
    value: 'Undecided',
    level: 'Help Me Scope It',
    description:
      "You have a goal but aren't sure of the figure — that's fine, share it and we'll scope it together.",
  },
] as const;
export type BudgetBand = (typeof BUDGET_BANDS)[number];

export const BUDGET_OPTIONS = BUDGET_BANDS.map((band) => band.value) as readonly string[];

/** Ranges published before November 2026. Kept for backward compatibility. */
export const LEGACY_BUDGET_OPTIONS = [
  '$100 – $250',
  '$251 – $500',
  '$501 – $1,000',
  '$1,001 – $2,500',
  '$2,501 – $5,000',
  '$5,001 – $10,000',
  '$10,000+',
  'Not sure yet',
] as const;

const bandByValue = new Map(BUDGET_BANDS.map((band) => [band.value, band]));

/** Short label for tables and charts, e.g. "$250–$499 · Growth". */
export function budgetLabel(value?: string | null) {
  if (!value) return '—';
  const band = bandByValue.get(value as BudgetBand['value']);
  if (band) return `${band.value} · ${band.level}`;
  if ((LEGACY_BUDGET_OPTIONS as readonly string[]).includes(value)) return `${value} (legacy)`;
  return value;
}

/** Longer label for detail views, with the band explanation. */
export function budgetDetail(value?: string | null) {
  if (!value) return 'Not specified';
  const band = bandByValue.get(value as BudgetBand['value']);
  if (band) return `${band.value} — ${band.level}: ${band.description}`;
  if ((LEGACY_BUDGET_OPTIONS as readonly string[]).includes(value))
    return `${value} (legacy range, kept as submitted)`;
  return value;
}

export const BUDGET_DISCLAIMER =
  'These bands are indicative scope guidance, not fixed packages and not a quotation. The final price depends on scope, complexity, integrations, timeline and support. You are never charged for selecting a band.';
