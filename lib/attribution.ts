import { z } from 'zod';
import { analyticsConsentGranted } from './analytics/consent';
import {
  sanitizeCampaignValue,
  sanitizeLandingPath,
  type CampaignField,
} from './analytics/privacy';

export const ATTRIBUTION_KEY = 'kerifem-attribution-v1';

/**
 * Campaign attribution captured from the landing URL.
 * Values are short, slug-shaped, and screened; arbitrary query strings never
 * become a stored landing URL. Invalid or contact-like values are dropped.
 */
const rawAttributionSchema = z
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

export const attributionSchema = rawAttributionSchema.transform((value) => {
  const capturedAt = value.capturedAt ? new Date(value.capturedAt) : null;
  return {
    source: sanitizeCampaignValue(value.source, 120, 'source') ?? undefined,
    medium: sanitizeCampaignValue(value.medium, 120, 'medium') ?? undefined,
    campaign: sanitizeCampaignValue(value.campaign, 160, 'campaign') ?? undefined,
    content: sanitizeCampaignValue(value.content, 160, 'content') ?? undefined,
    term: sanitizeCampaignValue(value.term, 160, 'term') ?? undefined,
    landing: sanitizeLandingPath(value.landing),
    capturedAt:
      capturedAt && Number.isFinite(capturedAt.getTime()) ? capturedAt.toISOString() : undefined,
  };
});

export type Attribution = z.infer<typeof attributionSchema>;

const UTM_MAP: Array<[CampaignField, string, number]> = [
  ['source', 'utm_source', 120],
  ['medium', 'utm_medium', 120],
  ['campaign', 'utm_campaign', 160],
  ['content', 'utm_content', 160],
  ['term', 'utm_term', 160],
];

/** Build an attribution object from URL params + landing path. Returns null when there is nothing to record. */
export function parseAttribution(
  params: Record<string, string | undefined>,
  landing: string,
): Attribution | null {
  const attribution: Record<string, string | undefined> = {};
  for (const [field, param, maxLength] of UTM_MAP) {
    attribution[field] = sanitizeCampaignValue(params[param], maxLength, field) ?? undefined;
  }
  attribution.landing = sanitizeLandingPath(landing);
  const hasUtm = UTM_MAP.some(([field]) => attribution[field]);
  if (!hasUtm && !attribution.landing) return null;
  if (hasUtm) attribution.capturedAt = new Date().toISOString();
  return attributionSchema.parse(attribution);
}

/** Validate and sanitize an attribution object read from browser storage. */
export function sanitizeStoredAttribution(value: unknown): Attribution | undefined {
  const parsed = attributionSchema.safeParse(value);
  if (!parsed.success) return undefined;
  const attribution = parsed.data;
  if (
    !attribution.source &&
    !attribution.medium &&
    !attribution.campaign &&
    !attribution.content &&
    !attribution.term &&
    !attribution.landing
  ) {
    return undefined;
  }
  return attribution;
}

/** Read the stored attribution on the client. Returns undefined when absent/invalid. */
export function readClientAttribution(): Attribution | undefined {
  if (!analyticsConsentGranted()) return undefined;
  try {
    const raw = window.sessionStorage.getItem(ATTRIBUTION_KEY);
    if (!raw) return undefined;
    return sanitizeStoredAttribution(JSON.parse(raw));
  } catch {
    return undefined;
  }
}
