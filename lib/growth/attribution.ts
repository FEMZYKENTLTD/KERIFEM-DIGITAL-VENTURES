/**
 * Server-side reader for the growth_campaign_attribution view via the service
 * role (REST), never via the owner JWT — the view is intentionally restricted.
 * Additive-only change: swaps the PostgREST reader, keeps response shapes.
 */
import { restStore } from '@/lib/enquiry-store';

export type CampaignAttributionRow = {
  campaign: string;
  enquiries: number;
  first_enquiry_at: string | null;
  last_enquiry_at: string | null;
};

export async function campaignAttribution(
  limit = 25,
): Promise<{ rows: CampaignAttributionRow[]; error: string | null }> {
  try {
    const response = await restStore(`growth_campaign_attribution?select=*&limit=${limit}`);
    if (!response.ok) return { rows: [], error: `HTTP ${response.status}` };
    const data = (await response.json()) as CampaignAttributionRow[];
    return { rows: Array.isArray(data) ? data : [], error: null };
  } catch (cause) {
    return {
      rows: [],
      error: cause instanceof Error ? cause.message : 'Attribution reader failed',
    };
  }
}
