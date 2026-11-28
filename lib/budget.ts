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

/** Service-aware guidance shown next to the selector (advisory only). */
export function serviceBudgetNote(serviceLabel?: string) {
  const label = (serviceLabel ?? '').toLowerCase();
  if (/artificial intelligence|ai integration|ai/.test(label))
    return 'AI integration is usually scoped from $500 upward — model usage costs, evaluation and human-review workflows add up. $100–$249 rarely covers more than a small proof of concept.';
  if (/api|automation/.test(label))
    return 'Automation and API work typically starts around $250–$500. Multi-system syncs with retries and duplicate-event handling usually sit in the Professional band or above.';
  if (/software/.test(label))
    return 'Custom software and internal systems are rarely entry-level. Most engagements land in the Advanced or Enterprise band, depending on scope and integrations.';
  if (/web/.test(label))
    return 'A focused landing page can fit Growth or Professional bands; full corporate sites, e-commerce and portals usually need Advanced or above.';
  if (/design|graphic/.test(label))
    return 'Design tasks can fit Entry-Level to Growth bands; brand systems and campaign suites usually need Professional or above.';
  if (/writing|documentation/.test(label))
    return 'Writing scope depends on length and research. Proposals, reports and documentation often fit Growth to Professional bands.';
  if (/training|tutoring|education/.test(label))
    return 'Tutoring is commonly scoped per session or per programme — share your goals and we’ll suggest a fitting band.';
  return null;
}

export const BUDGET_DISCLAIMER =
  'These bands are indicative scope guidance, not fixed packages and not a quotation. The final price depends on scope, complexity, integrations, timeline and support. You are never charged for selecting a band.';
