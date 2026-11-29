import { BUDGET_OPTIONS } from './budget';

/**
 * Receipt editions shown after a quote request is saved. The thank-you
 * routes remain static (see QUOTE_EDITION_SLUGS) so old links keep working;
 * unknown or legacy selections fall back to the open-brief edition.
 */
export const QUOTE_EDITION_SLUGS = [
  'first-step',
  'focused-brief',
  'clear-foundation',
  'planned-build',
  'connected-work',
  'phased-delivery',
  'extended-scope',
  'budget-discovery',
  'open-brief',
] as const;

const EDITION_INDEX = [0, 1, 2, 3, 4, 6, 7]; // Entry-Level … Undecided (budget-discovery)
const OPEN_BRIEF = QUOTE_EDITION_SLUGS.length - 1; // open-brief, for unknown/legacy/empty

export function quoteEditionIndex(budget?: string) {
  const index = BUDGET_OPTIONS.findIndex((option) => option === budget);
  if (index < 0) return OPEN_BRIEF;
  const edition = EDITION_INDEX[index];
  return edition === undefined ? OPEN_BRIEF : edition;
}

export function quoteReceiptPath(budget?: string) {
  return `/contact/thank-you/${QUOTE_EDITION_SLUGS[quoteEditionIndex(budget)]}`;
}
