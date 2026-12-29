import type { MetadataRoute } from 'next';
import { publicPages } from '@/lib/public-pages';
import { INDEXABLE, SITE_URL } from '@/lib/site';

/**
 * Sitemap route.
 *
 * Implemented as a Route Handler (not the `app/sitemap.ts` metadata route) so
 * the response is produced by a normal server function on every request. The
 * metadata-route pipeline can fail on Vercel preview deployments even when the
 * build succeeds and the same code returns 200 under `next start`, so this
 * handler keeps the sitemap reliable across environments while preserving the
 * exact same URL set and exclusions.
 *
 * Must read SITE_URL at request time (server-side env var), so it is dynamic.
 */
export const dynamic = 'force-dynamic';

function sitemapEntries(): MetadataRoute.Sitemap {
  return INDEXABLE ? publicPages.map((path) => ({ url: `${SITE_URL}${path}` })) : [];
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function GET() {
  const entries = sitemapEntries();
  const body = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...entries.map((entry) => `  <url><loc>${escapeXml(entry.url)}</loc></url>`),
    '</urlset>',
    '',
  ].join('\n');

  return new Response(body, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=0, must-revalidate',
    },
  });
}
