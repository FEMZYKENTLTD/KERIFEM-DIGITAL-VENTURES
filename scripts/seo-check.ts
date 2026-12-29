/**
 * Technical SEO acceptance tests. Run with: npm run test:seo
 *
 * The script is self-contained: it starts a dedicated Next.js production
 * server with NEXT_PUBLIC_SITE_URL pointed at itself (so indexability,
 * canonical URLs and sitemap/robots generation behave exactly as on the
 * deployed origin), runs the suite, then shuts the server down.
 *
 * Covers:
 *  - XML sitemap validity and route exclusions
 *  - Robots.txt validity and exclusions
 *  - Canonical URL consistency
 *  - Unique page titles and descriptions
 *  - Open Graph metadata completeness
 *  - JSON-LD validity (Organization, WebSite, Service, FAQPage, BreadcrumbList)
 *  - Service and portfolio page integrity
 *  - Existing analytics consent surface (pages render, consent wiring intact)
 *  - Existing enquiry endpoint behaviour (regression)
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer as createNetServer } from 'node:net';
import { cases } from '../lib/cases';
import { ALL_LEGAL_DOCS } from '../lib/legal';
import { publicPages } from '../lib/public-pages';
import { services } from '../lib/services';

let SEO_PORT = 3413;
let BASE = `http://127.0.0.1:${SEO_PORT}`;

/** Reserve a free TCP port so tests never collide with a stale server. */
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createNetServer();
    probe.on('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      probe.close(() => resolve(port));
    });
  });
}

// SITE_URL and BRAND are loaded after the port is assigned (see main()),
// so the module reads the correct origin from process.env.SITE_URL.
let SITE_URL = 'http://127.0.0.1:3413';
let BRAND: { name: string };

async function waitForPort(port: number, timeoutMs = 30_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/robots.txt`);
      if (response.ok) return;
    } catch {
      /* not ready yet */
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error(`server on port ${port} did not become ready`);
}

async function getHtml(path: string): Promise<{ status: number; html: string }> {
  const response = await fetch(`${BASE}${path}`);
  const html = await response.text();
  return { status: response.status, html };
}

function extractJsonLd(html: string): any[] {
  const blocks: any[] = [];
  const pattern = /<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(html)) !== null) {
    blocks.push(JSON.parse(match[1].trim()));
  }
  return blocks;
}

function metaContent(html: string, selector: string): string | null {
  const pattern = new RegExp(
    `<meta[^>]*${selector}[^>]*content="([^"]*)"`,
    'i',
  );
  const match = pattern.exec(html);
  return match ? match[1] : null;
}

function linkHref(html: string, rel: string): string | null {
  const pattern = new RegExp(
    `<link[^>]*rel="${rel}"[^>]*href="([^"]*)"`,
    'i',
  );
  const match = pattern.exec(html);
  return match ? match[1] : null;
}

function titleOf(html: string): string | null {
  const match = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  return match ? match[1].trim() : null;
}

/* ------------------------------------------------------------------ */

async function testSitemap() {
  const { status, html } = await getHtml('/sitemap.xml');
  assert.equal(status, 200, 'sitemap.xml is served');
  assert.match(html, /<\?xml/, 'sitemap is XML');
  assert.match(html, /<urlset/, 'sitemap has a urlset');

  const urls = [...html.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.equal(urls.length, publicPages.length, 'sitemap covers every public page');
  for (const url of urls) {
    assert.ok(url.startsWith(`${SITE_URL}/`), `sitemap URL is absolute: ${url}`);
  }
  // Exclusions: private, admin, API, MCP and quote-receipt routes stay out.
  for (const excluded of ['/admin', '/api/', '/mcp', '/contact/thank-you']) {
    assert.equal(
      urls.some((url) => url.includes(excluded)),
      false,
      `sitemap excludes ${excluded}`,
    );
  }
  // Every expected public page is present.
  for (const path of publicPages) {
    assert.ok(
      urls.includes(`${SITE_URL}${path}`),
      `sitemap includes ${path}`,
    );
  }
}

async function testRobots() {
  const { status, html } = await getHtml('/robots.txt');
  assert.equal(status, 200, 'robots.txt is served');
  assert.match(html, /User-agent:\s*\*/i, 'robots targets all agents');
  assert.match(html, /Allow:\s*\//i, 'robots allows the site root');
  for (const disallowed of ['/admin/', '/api/', '/mcp', '/contact/thank-you/']) {
    assert.match(
      html,
      new RegExp(`Disallow:\\s*${disallowed.replace(/[/.]/g, '\\$&')}`, 'i'),
      `robots disallows ${disallowed}`,
    );
  }
  assert.match(html, /Sitemap:\s*\S+sitemap\.xml/i, 'robots references the sitemap');
}

async function testCanonicalsAndMetadata() {
  const pages = publicPages;
  const titles = new Map<string, string>();
  const descriptions = new Map<string, string>();

  for (const path of pages) {
    const { status, html } = await getHtml(path);
    assert.equal(status, 200, `${path} returns 200`);

    // Canonical URL consistency.
    const canonical = linkHref(html, 'canonical');
    assert.ok(canonical, `${path} has a canonical link`);
    // Next.js normalizes the homepage canonical (no trailing slash); compare
    // with trailing slashes stripped on both sides.
    assert.equal(
      canonical!.replace(/\/$/, ''),
      `${SITE_URL}${path}`.replace(/\/$/, ''),
      `${path} canonical matches its own URL`,
    );

    // Unique title and description.
    const title = titleOf(html);
    assert.ok(title && title.length > 0, `${path} has a title`);
    const description = metaContent(html, 'name="description"');
    assert.ok(description && description.length > 0, `${path} has a description`);

    assert.equal(
      titles.has(title!),
      false,
      `title is unique: "${title}" (${path})`,
    );
    titles.set(title!, path);
    assert.equal(
      descriptions.has(description!),
      false,
      `description is unique: "${description}" (${path})`,
    );
    descriptions.set(description!, path);

    // Open Graph metadata.
    assert.ok(metaContent(html, 'property="og:title"'), `${path} has og:title`);
    assert.ok(metaContent(html, 'property="og:description"'), `${path} has og:description`);
    assert.ok(metaContent(html, 'property="og:image"'), `${path} has og:image`);
    assert.ok(metaContent(html, 'property="og:type"'), `${path} has og:type`);
    assert.ok(metaContent(html, 'name="twitter:card"'), `${path} has twitter card`);
  }
}

async function testJsonLd() {
  // Home page: Organization + WebSite.
  const home = await getHtml('/');
  const homeBlocks = extractJsonLd(home.html);
  const homeTypes = homeBlocks.map((block) => block['@type']);
  assert.ok(homeTypes.includes('Organization'), 'home has Organization JSON-LD');
  assert.ok(homeTypes.includes('WebSite'), 'home has WebSite JSON-LD');
  const organization = homeBlocks.find((block) => block['@type'] === 'Organization');
  assert.equal(organization.name, BRAND.name);

  // Service pages: Service + FAQPage + BreadcrumbList, no duplicates.
  for (const [slug] of services) {
    const { html } = await getHtml(`/services/${slug}`);
    const blocks = extractJsonLd(html);
    const types = blocks.map((block) => block['@type']);
    assert.ok(types.includes('Service'), `${slug} has Service JSON-LD`);
    assert.ok(types.includes('FAQPage'), `${slug} has FAQPage JSON-LD`);
    assert.ok(types.includes('BreadcrumbList'), `${slug} has BreadcrumbList JSON-LD`);
    assert.equal(
      new Set(types).size,
      types.length,
      `${slug} has no duplicate JSON-LD blocks`,
    );
    const service = blocks.find((block) => block['@type'] === 'Service');
    assert.ok(service.provider?.name, `${slug} Service JSON-LD has a provider`);
  }

  // Portfolio pages: BreadcrumbList.
  for (const caseEntry of cases) {
    const { status, html } = await getHtml(`/portfolio/${caseEntry.id}`);
    assert.equal(status, 200, `portfolio ${caseEntry.id} returns 200`);
    const types = extractJsonLd(html).map((block) => block['@type']);
    assert.ok(types.includes('BreadcrumbList'), `${caseEntry.id} has BreadcrumbList JSON-LD`);
  }

  // Legal pages: BreadcrumbList.
  for (const doc of ALL_LEGAL_DOCS) {
    const { html } = await getHtml(doc.path);
    const types = extractJsonLd(html).map((block) => block['@type']);
    assert.ok(types.includes('BreadcrumbList'), `${doc.path} has BreadcrumbList JSON-LD`);
  }
}

async function testServiceAndPortfolioIntegrity() {
  for (const [slug, label] of services) {
    const { status, html } = await getHtml(`/services/${slug}`);
    assert.equal(status, 200, `service ${slug} is crawlable`);
    assert.ok(html.includes(label), `service ${slug} renders its name`);
  }
  const portfolioIndex = await getHtml('/portfolio');
  assert.equal(portfolioIndex.status, 200, 'portfolio index is crawlable');
  for (const caseEntry of cases) {
    const { status } = await getHtml(`/portfolio/${caseEntry.id}`);
    assert.equal(status, 200, `portfolio ${caseEntry.id} is crawlable`);
  }
}

async function testAnalyticsConsentSurface() {
  // The analytics consent wiring is a client component; verify the pages that
  // host it still render and reference the consent provider, without altering
  // the existing consent behaviour (covered by test:analytics).
  const home = await getHtml('/');
  assert.equal(home.status, 200);
  assert.match(
    home.html,
    /AnalyticsConsentProvider|analytics-consent|kerifem-analytics|privacy-settings-button/i,
    'home page keeps the analytics consent surface',
  );
}

async function testEnquiryRegression() {
  // Existing enquiry endpoint must keep its validation behaviour.
  const crossSite = await fetch(`${BASE}/api/enquiry`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'sec-fetch-site': 'cross-site' },
    body: JSON.stringify({}),
  });
  assert.equal(crossSite.status, 403, 'enquiry rejects cross-site requests');

  const badType = await fetch(`${BASE}/api/enquiry`, {
    method: 'POST',
    headers: { 'content-type': 'text/plain' },
    body: 'x',
  });
  assert.equal(badType.status, 415, 'enquiry rejects non-JSON content types');

  const badJson = await fetch(`${BASE}/api/enquiry`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{not json',
  });
  assert.equal(badJson.status, 400, 'enquiry rejects malformed JSON');
}

/* ------------------------------------------------------------------ */

async function main() {
  console.log('— SEO checks —');
  // Assign a free port so a stale server can never serve a stale build.
  SEO_PORT = await freePort();
  BASE = `http://127.0.0.1:${SEO_PORT}`;
  process.env.SITE_URL = BASE;
  // Load lib/site now so it reads the assigned origin.
  const modPath = require.resolve('../lib/site');
  delete require.cache[modPath];
  const site = require('../lib/site');
  SITE_URL = site.SITE_URL;
  BRAND = site.BRAND;

  const server = spawn(
    'npx',
    ['next', 'start', '-p', String(SEO_PORT)],
    {
      cwd: process.cwd(),
      env: { ...process.env, SITE_URL: BASE },
      stdio: 'ignore',
    },
  );
  try {
    await waitForPort(SEO_PORT);
    await testSitemap();
    console.log('sitemap: ok');
    await testRobots();
    console.log('robots: ok');
    await testCanonicalsAndMetadata();
    console.log('canonicals and metadata: ok');
    await testJsonLd();
    console.log('JSON-LD: ok');
    await testServiceAndPortfolioIntegrity();
    console.log('service and portfolio integrity: ok');
    await testAnalyticsConsentSurface();
    console.log('analytics consent surface: ok');
    await testEnquiryRegression();
    console.log('enquiry regression: ok');
  } finally {
    server.kill('SIGTERM');
  }
  console.log('\nAll SEO checks passed');
}

main().catch((error) => {
  console.error('SEO checks failed:', error);
  process.exit(1);
});
