import { z } from 'zod';

export const ATTRIBUTION_KEY = 'kerifem-attribution-v1';

/**
 * Campaign attribution captured from the landing URL.
 * Values are capped and pattern-checked; anything else is rejected silently.
 */
export const attributionSchema = z
  .object({
    source: z.string().trim().max(120).optional(),
    medium: z.string().trim().max(120).optional(),
    campaign: z.string().trim().max(160).optional(),
    content: z.string().trim().max(160).optional(),
    term: z.string().trim().max(160).optional(),
    landing: z.string().trim().max(500).optional(),
    capturedAt: z.string().trim().max(40).optional(),
  })
  .strip();

export type Attribution = z.infer<typeof attributionSchema>;

const UTM_MAP: Array<[keyof Omit<Attribution, 'landing' | 'capturedAt'>, string]> = [
  ['source', 'utm_source'],
  ['medium', 'utm_medium'],
  ['campaign', 'utm_campaign'],
  ['content', 'utm_content'],
  ['term', 'utm_term'],
];

function clean(value: string | undefined) {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  // Keep printable tokens only; drop control characters and angle brackets.
  const safe = trimmed.replace(/[^\p{L}\p{N} _.,:/()-]/gu, '').slice(0, 160);
  return safe || undefined;
}

/** Build an attribution object from URL params + landing path. Returns null when there is nothing to record. */
export function parseAttribution(
  params: Record<string, string | undefined>,
  landing: string,
): Attribution | null {
  const attribution: Attribution = {};
  for (const [field, param] of UTM_MAP) attribution[field] = clean(params[param]);
  attribution.landing = clean(landing)?.slice(0, 500);
  const hasUtm = UTM_MAP.some(([field]) => attribution[field]);
  if (!hasUtm && !attribution.landing) return null;
  if (hasUtm) attribution.capturedAt = new Date().toISOString();
  return attribution;
}

/** Read the stored attribution on the client. Returns undefined when absent/invalid. */
export function readClientAttribution(): Attribution | undefined {
  try {
    const raw = window.sessionStorage.getItem(ATTRIBUTION_KEY);
    if (!raw) return undefined;
    const parsed = attributionSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}
