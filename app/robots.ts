import type { MetadataRoute } from 'next';
import { INDEXABLE, SITE_URL } from '@/lib/site';

/**
 * Robots rules for the public site.
 *
 * The MCP endpoint is an API, not content: it is disallowed for crawlers.
 * Admin, API and quote-receipt routes are excluded as well. On non-indexable
 * previews every route is disallowed so preview deployments stay out of search
 * results.
 */
// Must read SITE_URL at request time (server-side env var), so no prerender.
export const dynamic = 'force-dynamic';

export default function robots(): MetadataRoute.Robots {
  return INDEXABLE
    ? {
        rules: {
          userAgent: '*',
          allow: '/',
          disallow: ['/admin/', '/api/', '/mcp', '/contact/thank-you/'],
        },
        sitemap: `${SITE_URL}/sitemap.xml`,
      }
    : { rules: { userAgent: '*', disallow: '/' } };
}
