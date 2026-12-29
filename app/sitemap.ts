import type { MetadataRoute } from 'next';
import { publicPages } from '@/lib/public-pages';
import { INDEXABLE, SITE_URL } from '@/lib/site';

// The sitemap must read SITE_URL at request time (server-side env var),
// so it must not be prerendered at build time.
export const dynamic = 'force-dynamic';

export default function sitemap(): MetadataRoute.Sitemap {
  return INDEXABLE ? publicPages.map((path) => ({ url: `${SITE_URL}${path}` })) : [];
}
