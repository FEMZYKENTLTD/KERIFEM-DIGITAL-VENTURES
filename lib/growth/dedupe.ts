/**
 * Duplicate detection for prospect records.
 *
 * Deterministic, offline, explainable. Matching signals:
 *  - website domain (normalised, subdomain-tolerant on registrable root-ish rules)
 *  - email (lower-cased, trimmed)
 *  - phone (digits only, country-code tolerant)
 *  - business name (lower-cased, company suffixes stripped, token overlap + edit distance)
 *  - location (same city/region token) as a supporting signal
 *
 * Strong matches short-circuit to "likely duplicate". Weaker name-only matches
 * need location support to avoid false positives. Nothing is ever merged
 * automatically — the owner always reviews.
 */
export type DedupeCandidate = {
  name: string;
  website?: string | null;
  email?: string | null;
  phone?: string | null;
  location?: string | null;
};

export type DedupeMatch = {
  index: number;
  score: number;
  severity: 'possible' | 'likely';
  reasons: string[];
};

export function normalizeDomain(value?: string | null) {
  if (!value) return '';
  let host = value.trim().toLowerCase();
  host = host.replace(/^[a-z]+:\/\//, '');
  host = host.split(/[/?#]/)[0];
  host = host.replace(/^www\./, '').replace(/\.$/, '');
  if (!host.includes('.')) return '';
  // Collapse sub-labels. Handle two-part public suffixes (co.uk, com.ng) heuristically.
  const labels = host.split('.').filter(Boolean);
  const secondLevel = ['co', 'com', 'net', 'org', 'gov', 'ac', 'edu'];
  if (labels.length >= 3 && labels.at(-1)!.length === 2 && secondLevel.includes(labels.at(-2)!)) {
    return labels.slice(-3).join('.');
  }
  if (labels.length > 2) return labels.slice(-2).join('.');
  return labels.join('.');
}

const COMPANY_SUFFIXES = new Set([
  'ltd',
  'limited',
  'llc',
  'inc',
  'incorporated',
  'plc',
  'gmbh',
  'sarl',
  'bv',
  'oy',
  'ab',
  'enterprise',
  'enterprises',
  'company',
  'co',
  'corp',
  'corporation',
  'group',
  'ventures',
  'nigeria',
  'ng',
  'the',
  '&',
  'and',
]);

export function normalizeName(value?: string | null) {
  if (!value) return [];
  return [
    ...new Set(
      value
        .normalize('NFKD')
        .replace(/\p{M}/gu, '')
        .toLowerCase()
        .replace(/&/g, ' and ')
        .replace(/[^a-z0-9 ]/g, ' ')
        .split(/\s+/)
        .filter((token) => token && !COMPANY_SUFFIXES.has(token)),
    ),
  ];
}

export function normalizeEmail(value?: string | null) {
  const email = value?.trim().toLowerCase();
  return email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : '';
}

export function normalizePhone(value?: string | null) {
  if (!value) return '';
  let digits = value.replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  // Normalise Nigerian local format to international for comparison.
  if (digits.startsWith('0') && digits.length === 11) digits = `234${digits.slice(1)}`;
  return digits.length >= 8 ? digits : '';
}

const locationTokens = (value?: string | null) =>
  (value ?? '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 2);

function levenshteinAtMost(a: string, b: string, limit: number) {
  if (Math.abs(a.length - b.length) > limit) return false;
  const m = a.length;
  const n = b.length;
  let prev = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i += 1) {
    const curr = [i];
    let rowMin = i;
    for (let j = 1; j <= n; j += 1) {
      curr[j] = Math.min(
        prev[j] + 1,
        curr[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      rowMin = Math.min(rowMin, curr[j]);
    }
    if (rowMin > limit) return false;
    prev = curr;
  }
  return prev[n] <= limit;
}

function tokenSimilarity(aTokens: string[], bTokens: string[]) {
  if (!aTokens.length || !bTokens.length) return 0;
  const bSet = new Set(bTokens);
  let hits = 0;
  for (const token of aTokens) {
    if (bSet.has(token)) {
      hits += 1;
      continue;
    }
    if (
      token.length >= 5 &&
      bTokens.some(
        (other) => Math.abs(other.length - token.length) <= 1 && levenshteinAtMost(token, other, 1),
      )
    )
      hits += 0.85;
  }
  return hits / Math.max(aTokens.length, bTokens.length);
}

export function matchCandidate(
  candidate: DedupeCandidate,
  existing: DedupeCandidate,
  index = 0,
): DedupeMatch | null {
  const reasons: string[] = [];
  let score = 0;

  const aDomain = normalizeDomain(candidate.website);
  const bDomain = normalizeDomain(existing.website);
  if (aDomain && bDomain && aDomain === bDomain) {
    score += 0.65;
    reasons.push(`same website domain (${aDomain})`);
  }

  const aEmail = normalizeEmail(candidate.email);
  const bEmail = normalizeEmail(existing.email);
  if (aEmail && bEmail && aEmail === bEmail) {
    score += 0.6;
    reasons.push('same email address');
  }

  const aPhone = normalizePhone(candidate.phone);
  const bPhone = normalizePhone(existing.phone);
  if (
    aPhone &&
    bPhone &&
    (aPhone === bPhone || aPhone.endsWith(bPhone) || bPhone.endsWith(aPhone))
  ) {
    score += 0.55;
    reasons.push('same phone number');
  }

  const aName = normalizeName(candidate.name);
  const bName = normalizeName(existing.name);
  const nameScore = tokenSimilarity(aName, bName);
  if (nameScore >= 0.99) {
    score += 0.45;
    reasons.push('same business name');
  } else if (nameScore >= 0.7) {
    score += 0.32;
    reasons.push('similar business name');
  } else if (nameScore >= 0.45) {
    score += 0.14;
    reasons.push('partly matching business name');
  }

  const aLoc = locationTokens(candidate.location);
  const bLoc = locationTokens(existing.location);
  if (aLoc.length && bLoc.length && aLoc.some((token) => bLoc.includes(token))) {
    score += 0.12;
    reasons.push('same location');
  }

  if (score < 0.3) return null;
  const severity = score >= 0.6 ? 'likely' : 'possible';
  return { index, score: Math.min(1, score), severity, reasons };
}

export function findPossibleDuplicates(
  candidate: DedupeCandidate,
  existing: DedupeCandidate[],
  limit = 3,
): DedupeMatch[] {
  return existing
    .map((entry, index) => matchCandidate(candidate, entry, index))
    .filter((match): match is DedupeMatch => Boolean(match))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}
