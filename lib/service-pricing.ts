const PRICE_RANGE = /^\$(?<minimum>[\d,]+)–\$(?<maximum>[\d,]+)(?<openEnded>\+)?$/;

function parseAmount(value: string) {
  const amount = Number(value.replaceAll(',', ''));
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw new Error(`Invalid service price amount: ${value}`);
  }
  return amount;
}

function formatAmount(value: number) {
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(value);
}

/**
 * Build the promotion's clearly labelled comparison range from the current
 * indicative band. The lower bound is doubled exactly; the upper threshold is
 * doubled and rounded up to one significant figure for a readable reference.
 * This is a comparison only, not a claim about a previously charged price.
 */
export function doubleReferenceBudgetBand(budgetBand: string) {
  const match = PRICE_RANGE.exec(budgetBand);
  if (!match?.groups) {
    throw new Error(`Unsupported indicative service price range: ${budgetBand}`);
  }

  const minimum = parseAmount(match.groups.minimum);
  const maximum = parseAmount(match.groups.maximum);
  if (minimum > maximum) {
    throw new Error(`Service price range minimum exceeds maximum: ${budgetBand}`);
  }

  const doubledMaximum = maximum * 2;
  const magnitude = 10 ** Math.floor(Math.log10(doubledMaximum));
  const roundedMaximum = Math.ceil(doubledMaximum / magnitude) * magnitude;
  const openEnded = match.groups.openEnded ?? '';

  return `$${formatAmount(minimum * 2)}–$${formatAmount(roundedMaximum)}${openEnded}`;
}
