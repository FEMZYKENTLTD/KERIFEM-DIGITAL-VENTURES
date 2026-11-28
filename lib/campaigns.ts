import { z } from 'zod';
import { services } from './services';

export const CAMPAIGN_STATUSES = ['draft', 'live', 'paused', 'completed', 'archived'] as const;
export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number];

export const SERVICE_SLUGS = services.map(([slug]) => slug) as string[];

export const campaignSchema = z.object({
  name: z.string().trim().min(2, 'Name is too short').max(160),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9][a-z0-9-]{1,60}[a-z0-9]$/, 'Use lowercase letters, numbers and hyphens'),
  service: z.string().trim().min(1).max(80),
  audience: z.string().trim().max(500).default(''),
  market: z.string().trim().max(120).default(''),
  source: z.string().trim().max(120).default(''),
  medium: z.string().trim().max(120).default(''),
  landing_page: z
    .string()
    .trim()
    .max(500)
    .refine(
      (value) => !value || value.startsWith('/'),
      'Landing page must be a site path like /services/ai',
    )
    .default(''),
  creative_ref: z.string().trim().max(500).default(''),
  utm_source: z.string().trim().max(120).default(''),
  utm_medium: z.string().trim().max(120).default(''),
  utm_campaign: z.string().trim().max(160).default(''),
  starts_on: z
    .string()
    .trim()
    .refine((value) => !value || /^\d{4}-\d{2}-\d{2}$/.test(value), 'Use YYYY-MM-DD')
    .default(''),
  ends_on: z
    .string()
    .trim()
    .refine((value) => !value || /^\d{4}-\d{2}-\d{2}$/.test(value), 'Use YYYY-MM-DD')
    .default(''),
  owner_notes: z.string().trim().max(5000).default(''),
});
export type CampaignInput = z.infer<typeof campaignSchema>;

export type Campaign = CampaignInput & {
  id: string;
  status: CampaignStatus;
  created_at: string;
  updated_at: string;
};

export const campaignStatusLabel = (status: string) =>
  ({
    draft: 'Draft',
    live: 'Live',
    paused: 'Paused',
    completed: 'Completed',
    archived: 'Archived',
  })[status] ?? status;
