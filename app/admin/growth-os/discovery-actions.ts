'use server';
import { revalidatePath } from 'next/cache';
import { requireOwner } from '@/lib/admin-auth';
import {
  discoverCompanies,
  hunterQuery,
  HunterError,
  type HunterCompany,
} from '@/lib/growth/hunter';

export type DiscoveryState = { message: string; companies: HunterCompany[] };
export async function searchHunter(
  _previous: DiscoveryState,
  fields: FormData,
): Promise<DiscoveryState> {
  const db = await requireOwner();
  const empty = (message: string) => ({ message, companies: [] });
  const query = hunterQuery.safeParse(fields.get('query'));
  if (!query.success || fields.get('confirm') !== 'yes')
    return empty('Enter a search and confirm the conditions below.');
  if (!process.env.HUNTER_API_KEY || process.env.HUNTER_FREE_DISCOVERY_ENABLED !== 'true')
    return empty('Hunter discovery is not configured and enabled on the server.');
  // Fail closed if the audited, database-backed limiter is unavailable. Never call
  // Hunter unless a request slot was durably recorded first.
  const start = await db.rpc('growth_begin_discovery');
  if (start.error || start.data !== true)
    return empty('Discovery is unavailable or rate limited. Check setup or try later.');
  try {
    const companies = await discoverCompanies(query.data, process.env.HUNTER_API_KEY);
    if (!companies.length) return empty('No companies returned. Try a different search.');
    // Atomic import skips possible duplicates without overwriting existing research or suppression.
    let saved;
    try {
      saved = await db.rpc('growth_import_prospects', {
        p_rows: companies.map((c) => ({
          name: c.name.slice(0, 160),
          website: `https://${c.domain}`,
          industry: '',
          location: '',
          email: '',
          email_source: '',
          notes: `Hunter Discover result (unverified). Search: ${query.data}. Review the business and its website independently.`,
        })),
      });
    } catch {
      return {
        message:
          'Results could not be saved. Copy these names and domains before leaving this page; do not repeat the search just to save them.',
        companies,
      };
    }
    if (
      saved.error ||
      !saved.data ||
      typeof saved.data.imported !== 'number' ||
      typeof saved.data.skipped !== 'number'
    ) {
      return {
        message:
          'Results could not be saved. Copy these names and domains before leaving this page; do not repeat the search just to save them.',
        companies,
      };
    }
    revalidatePath('/admin/growth-os', 'layout');
    return {
      message: `Saved ${saved.data.imported} prospects; ${saved.data.skipped} possible duplicates skipped without changes. Review provider claims independently.`,
      companies,
    };
  } catch (error) {
    const code = error instanceof HunterError ? error.code : 'unavailable';
    return empty(
      code === 'denied'
        ? 'Hunter rejected access or the plan does not support discovery.'
        : code === 'limited'
          ? 'Hunter usage limit reached.'
          : 'Hunter discovery failed; no results were saved.',
    );
  }
}
