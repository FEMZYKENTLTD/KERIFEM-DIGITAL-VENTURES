import { parse, type DefaultTreeAdapterTypes } from 'parse5';
import robotsParser from 'robots-parser';
import { z } from 'zod';
import { pinnedGet, researchOrigin, type SafeResponse } from './safe-https';

type Node = DefaultTreeAdapterTypes.Node;
export type WebsiteFindings = {
  source: string;
  title: string;
  description: string;
  emails: string[];
  phones: string[];
  textExcerpt: string;
};
const compact = (s: string, n: number) => s.replace(/\s+/g, ' ').trim().slice(0, n);
const attrs = (node: Node): Record<string, string> =>
  'attrs' in node ? Object.fromEntries(node.attrs.map((a) => [a.name.toLowerCase(), a.value])) : {};
const children = (node: Node): Node[] => ('childNodes' in node ? node.childNodes : []);
export function extractHomepage(html: string, source: string): WebsiteFindings {
  const document = parse(html);
  let title = '';
  let description = '';
  let disallowed = false;
  const text: string[] = [],
    emails: string[] = [],
    phones: string[] = [];
  const stack: { node: Node; skip: boolean }[] = [{ node: document, skip: false }];
  let processed = 0;
  while (stack.length) {
    if (++processed > 20000) throw new Error('too_many_nodes');
    const { node, skip } = stack.pop()!;
    const tag = 'tagName' in node ? node.tagName.toLowerCase() : '';
    const a = attrs(node);
    if (
      tag === 'meta' &&
      /^(robots|kerifemgrowthos)$/i.test(a.name || '') &&
      /(?:^|[,\s])(?:noindex|none)(?:$|[,\s])/i.test(a.content || '')
    )
      disallowed = true;
    if (tag === 'meta' && (a.name || '').toLowerCase() === 'description' && !description)
      description = compact(a.content || '', 500);
    if (tag === 'title' && !title)
      title = compact(
        children(node)
          .map((c) => ('value' in c ? c.value : ''))
          .join(' '),
        200,
      );
    const invisible =
      skip ||
      ['script', 'style', 'noscript', 'template', 'head', 'svg'].includes(tag) ||
      'hidden' in a ||
      (a['aria-hidden'] || '').toLowerCase() === 'true';
    if (!invisible && node.nodeName === '#text' && 'value' in node && text.length < 10000)
      text.push(node.value);
    if (!invisible && tag === 'a') {
      const href = a.href || '';
      if (/^mailto:/i.test(href)) {
        try {
          const value = decodeURIComponent(href.slice(7).split('?')[0]).trim().toLowerCase();
          if (value.length <= 254 && z.string().email().safeParse(value).success)
            emails.push(value);
        } catch {
          /* Invalid escape. */
        }
      } else if (/^tel:/i.test(href)) {
        const value = href.slice(4).trim();
        if (/^[+\d () .-]{5,40}$/.test(value)) phones.push(value);
      }
    }
    const descendants = children(node);
    for (let i = descendants.length - 1; i >= 0; i--)
      stack.push({ node: descendants[i], skip: invisible });
  }
  if (disallowed) throw new Error('meta_noindex');
  const visible = compact(text.join(' '), 20000);
  for (const hit of visible.matchAll(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,63}\b/gi)) {
    const candidate = hit[0].toLowerCase();
    if (candidate.length <= 254 && z.string().email().safeParse(candidate).success)
      emails.push(candidate);
  }
  return {
    source,
    title,
    description,
    emails: [...new Set(emails)].slice(0, 10),
    phones: [...new Set(phones)].slice(0, 5),
    textExcerpt: compact(visible, 800),
  };
}

// Two requests maximum (robots, then homepage), no redirect following, no JS.
// This engine is not yet connected to production; its network security requires review.
export async function researchHomepage(
  input: string,
  get: (url: URL, limit: number) => Promise<SafeResponse> = pinnedGet,
): Promise<WebsiteFindings> {
  const origin = researchOrigin(input);
  const robotsUrl = new URL('/robots.txt', origin);
  const robots = await get(robotsUrl, 65536);
  if (
    robots.status !== 404 &&
    (robots.status !== 200 || !/^text\/plain(?:\s*;|$)/i.test(robots.contentType))
  )
    throw new Error('robots_unavailable');
  if (robots.status === 200) {
    const rules = robotsParser(robotsUrl.href, robots.body);
    if (rules.isAllowed(origin.href, 'KerifemGrowthOS') !== true)
      throw new Error('robots_disallowed');
    // A worker with scheduled per-host pacing is needed to honour crawl-delay.
    if ((rules.getCrawlDelay('KerifemGrowthOS') || 0) > 0) throw new Error('robots_crawl_delay');
  }
  const homepage = await get(origin, 262144);
  if (homepage.status !== 200 || !/^text\/html(?:\s*;|$)/i.test(homepage.contentType))
    throw new Error('homepage_unavailable');
  if (/(?:^|[,\s])(?:noindex|none)(?:$|[,\s])/i.test(homepage.robotsTag))
    throw new Error('header_noindex');
  return extractHomepage(homepage.body, origin.href);
}
