const PUBLIC_STATIC_PATHS = new Set([
  '/',
  '/about',
  '/portfolio',
  '/services',
  '/contact',
  '/privacy-policy',
  '/cookie-policy',
  '/terms-of-service',
]);

// Keep the path list exact: user-specific, unknown and quote-receipt routes are
// excluded. The regression check compares these paths with the route data.
const PUBLIC_DYNAMIC_PATHS = new Set([
  '/portfolio/knowledge-land-cbt',
  '/portfolio/femzyk-fleet',
  '/portfolio/resumerank',
  '/portfolio/contact-book-pro',
  '/portfolio/stock-analysis',
  '/portfolio/femzyk-ecommerce',
  '/portfolio/airline-whatsapp-ai-bot',
  '/portfolio/femzyk-chat',
  '/portfolio/femzyk-market',
  '/portfolio/civic-relay',
  '/portfolio/northline-contact-kit',
  '/portfolio/reflow-lab',
  '/portfolio/femzyk-weather',
  '/services/software',
  '/services/web',
  '/services/ai',
  '/services/automation',
  '/services/design',
  '/services/writing',
  '/services/training',
]);

export type CampaignField = 'source' | 'medium' | 'campaign' | 'content' | 'term';

const SAFE_CAMPAIGN_LABEL = /^[a-z0-9][a-z0-9._-]{0,119}$/i;
const UUID_LIKE = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const GENERATED_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const GENERATED_FALLBACK_ID = /^[a-z0-9]{8,10}-[a-z0-9]{10}$/i;
const EMAIL_LIKE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TOKEN_PREFIX =
  /(?:^|[._-])(?:sk|pk|ghp|gho|github_pat|xox[a-z]*|bearer|token|secret|password|api[_-]?key)(?:[._-]|$)/i;
const OPAQUE_TOKEN_SEGMENT = /(?:^|[._-])[a-z0-9]{24,}(?:$|[._-])/i;
const APPROVED_REFERRER_DOMAINS = [
  'google.com',
  'google.co.uk',
  'google.com.ng',
  'google.ca',
  'google.com.au',
  'google.de',
  'google.fr',
  'bing.com',
  'yahoo.com',
  'duckduckgo.com',
  'ecosia.org',
  'baidu.com',
  'yandex.com',
  'linkedin.com',
  'facebook.com',
  'instagram.com',
  'tiktok.com',
  'youtube.com',
  'x.com',
  'twitter.com',
  't.co',
  'reddit.com',
  'whatsapp.com',
  't.me',
  'github.com',
  'gitlab.com',
  'bitbucket.org',
  'kerifem-digital-ventures.vercel.app',
];

/** Only exact, known public routes without user-specific path segments are eligible. */
export function isSafeAnalyticsPath(value: unknown): value is string {
  if (
    typeof value !== 'string' ||
    value.length > 300 ||
    !value.startsWith('/') ||
    /[?#\\]/.test(value) ||
    /%(?:2f|5c|3f|23)/i.test(value)
  ) {
    return false;
  }
  return PUBLIC_STATIC_PATHS.has(value) || PUBLIC_DYNAMIC_PATHS.has(value);
}

/** Keep same-origin analytics URLs only, with an eligible path and no query or fragment. */
export function sanitizeAnalyticsUrl(value: unknown, origin: string): string | null {
  if (typeof value !== 'string') return null;
  try {
    const base = new URL(origin);
    const url = new URL(value, base);
    if (url.origin !== base.origin || !isSafeAnalyticsPath(url.pathname)) return null;
    return `${url.origin}${url.pathname}`;
  } catch {
    return null;
  }
}

/** Keep a landing pathname only; query strings and fragments are never retained. */
export function sanitizeLandingPath(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const delimiter = value.search(/[?#]/);
  const pathname = delimiter < 0 ? value : value.slice(0, delimiter);
  return isSafeAnalyticsPath(pathname) ? pathname : undefined;
}

/** Accept only identifiers in the formats produced by the client generator. */
export function isSafeAnalyticsId(value: unknown): value is string {
  return (
    typeof value === 'string' && (GENERATED_UUID.test(value) || GENERATED_FALLBACK_ID.test(value))
  );
}

/**
 * Keep only short slug-shaped campaign labels and discard common contact,
 * identifier, and credential patterns. This is a heuristic, not a PII detector.
 */
export function sanitizeCampaignValue(
  value: unknown,
  maxLength = 120,
  field: CampaignField = 'campaign',
): string | null {
  if (typeof value !== 'string' || !Number.isFinite(maxLength) || maxLength < 1) return null;
  const raw = value.trim();
  const normalized = raw.toLowerCase();
  const digits = normalized.replace(/\D/g, '');
  const phoneLike = /^[+()\d\s.-]+$/.test(raw) && digits.length >= 7;
  const safeMaxLength = Math.min(maxLength, field === 'term' ? 40 : 80);

  if (
    !raw ||
    raw.length > safeMaxLength ||
    !SAFE_CAMPAIGN_LABEL.test(raw) ||
    EMAIL_LIKE.test(raw) ||
    phoneLike ||
    /\d{7,}/.test(normalized) ||
    UUID_LIKE.test(normalized) ||
    TOKEN_PREFIX.test(normalized) ||
    OPAQUE_TOKEN_SEGMENT.test(normalized) ||
    /^[a-z0-9]{32,}$/i.test(normalized)
  ) {
    return null;
  }
  return normalized;
}

/** Collapse unknown referrer hosts so hostnames cannot carry customer identifiers. */
export function sanitizeReferrerHost(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const host = value
    .trim()
    .toLowerCase()
    .replace(/\.$/, '')
    .replace(/^www\./, '');
  if (!host) return null;
  if (host.length > 253 || !/^[a-z0-9.-]+$/.test(host) || host.includes('..')) return 'other';
  return (
    APPROVED_REFERRER_DOMAINS.find((domain) => host === domain || host.endsWith(`.${domain}`)) ??
    'other'
  );
}
