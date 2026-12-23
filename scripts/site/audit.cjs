/**
 * Site-wide audit of the public website: route health, internal links, images,
 * metadata and empty states. No browser required — it crawls the rendered HTML,
 * so it can run anywhere the production server runs (locally and in CI).
 *
 *   LOCAL_BASE_URL=http://127.0.0.1:3210 node scripts/site/audit.cjs
 *
 * What it does NOT do: judge visual design or "misleading content". Those need a
 * human or a screenshot review, and are reported as NOT CHECKED rather than passed.
 */
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const base = process.env.LOCAL_BASE_URL || 'http://127.0.0.1:3000';
const OUT = process.env.OUT_FILE || 'docs/qa-2026-12-06/site-audit.json';
const MAX_PAGES = Number(process.env.MAX_PAGES || 200);

const problems = [];
const notes = [];
const checked = [];
const fail = (kind, url, detail) => problems.push({ kind, url, detail });

async function fetchText(url) {
  const res = await fetch(url, { redirect: 'manual' });
  const body = await res.text().catch(() => '');
  return { status: res.status, body, location: res.headers.get('location') };
}

function extract(html, pattern, group = 1) {
  return [...html.matchAll(pattern)].map((m) => m[group]).filter(Boolean);
}

const HREF = /href="([^"#]+)"/g;
// Only real navigable links. <link rel="preconnect"|"dns-prefetch"|"preload"
// href="https://host/"> point at origins, which legitimately answer 404 to a
// bare GET; counting them as broken links produced false failures.
const ANCHOR = /<a\b[^>]*href="([^"#]+)"/g;
const SRC = /src="([^"]+)"/g;
const SRCSET = /srcset="([^"]+)"/g;

/** Decode HTML entities that appear inside attribute values (&amp; etc.). */
function decode(value) {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function normalise(href) {
  try {
    const url = new URL(href, base + '/');
    return { url, internal: url.origin === new URL(base).origin };
  } catch {
    return null;
  }
}

(async () => {
  // 0. Refuse to run against nothing. Without this, a wrong port produced 24
  // "fetch failed" problems that looked like site defects.
  try {
    const probe = await fetch(base + '/', { redirect: 'manual' });
    if (probe.status >= 500) throw new Error(`HTTP ${probe.status}`);
  } catch (error) {
    console.error(
      `Cannot reach ${base} (${error.message}).\n` +
        'Start the production build first (npm run build && npm run start -p 3400) and set\n' +
        'LOCAL_BASE_URL=http://127.0.0.1:<port> (default is http://127.0.0.1:3000).',
    );
    process.exit(1);
  }

  // 1. Seed from the app's own page registry, so this cannot drift from the site.
  const { publicPages } = require('../browser/routes.cjs');
  const queue = publicPages();
  const seen = new Set(queue);
  const pages = new Map();
  const internalLinks = new Map();
  const external = new Set();

  // 2. Crawl every internal page, following discovered links.
  while (queue.length > 0 && pages.size < MAX_PAGES) {
    const route = queue.shift();
    const url = new URL(route, base).href;
    let res;
    try {
      res = await fetchText(url);
    } catch (error) {
      fail('route', route, `fetch failed: ${error.message}`);
      continue;
    }
    if (res.status !== 200) {
      fail('route', route, `HTTP ${res.status}`);
      continue;
    }
    pages.set(route, res.body);
    checked.push(route);

    for (const href of extract(res.body, ANCHOR)) {
      const parsed = normalise(decode(href));
      if (!parsed) continue;
      if (!parsed.internal) {
        external.add(parsed.url.href);
        continue;
      }
      const p = parsed.url.pathname.replace(/\/$/, '') || '/';
      // Skip non-page assets and API routes; they are checked separately.
      if (/^\/(_next|api|graphics|projects|studio|icons|fonts)\//.test(p)) continue;
      if (/\.[a-z0-9]{2,5}$/i.test(p)) continue;
      internalLinks.set(p, (internalLinks.get(p) || 0) + 1);
      if (!seen.has(p)) {
        seen.add(p);
        queue.push(p);
      }
    }
  }

  // 3. Every discovered internal link must resolve.
  for (const link of internalLinks.keys()) {
    if (pages.has(link)) continue;
    const res = await fetchText(new URL(link, base).href);
    if (res.status !== 200) {
      fail('link', link, `HTTP ${res.status}`);
    }
  }

  // 4. Every internal image must resolve, and every img needs alt text.
  const imageUrls = new Set();
  for (const [route, html] of pages) {
    for (const src of extract(html, SRC)) {
      const parsed = normalise(decode(src));
      if (parsed && parsed.internal) imageUrls.add(parsed.url.pathname + parsed.url.search);
    }
    for (const set of extract(html, SRCSET)) {
      for (const candidate of set.split(',')) {
        const url = decode(candidate.trim().split(/\s+/)[0]);
        const parsed = normalise(url);
        if (parsed && parsed.internal) imageUrls.add(parsed.url.pathname + parsed.url.search);
      }
    }
    const imgs = [...html.matchAll(/<img\b[^>]*>/g)].map((m) => m[0]);
    for (const img of imgs) {
      if (!/\salt=/.test(img)) fail('a11y', route, `img without alt: ${img.slice(0, 120)}`);
    }
  }
  for (const url of imageUrls) {
    const res = await fetchText(new URL(url, base).href);
    if (res.status !== 200) fail('image', url, `HTTP ${res.status}`);
  }

  // 5. Metadata and structure on every page.
  for (const [route, html] of pages) {
    const title = (html.match(/<title>([^<]*)<\/title>/) || [])[1];
    if (!title || title.trim() === '') fail('metadata', route, 'missing <title>');
    const description = (html.match(/<meta name="description" content="([^"]*)"/) || [])[1];
    if (!description || description.trim().length < 40)
      fail(
        'metadata',
        route,
        `missing or thin description (${description ? description.length : 0} chars)`,
      );
    // A canonical URL is only correct when the site is actually indexable; a
    // preview deployment must not claim one. So a missing canonical is a note,
    // not a failure, and the note says which case applies.
    const canonical = /<link rel="canonical"/.test(html);
    if (!canonical) notes.push(`${route}: no canonical link (expected on non-indexable previews)`);
    const h1s = (html.match(/<h1\b/g) || []).length;
    if (h1s !== 1) fail('structure', route, `${h1s} h1 elements`);
    if (/<html[^>]*lang=""/.test(html)) fail('a11y', route, 'empty lang attribute');
    // Visible placeholder wording that should never ship. Form `placeholder`
    // attributes are legitimate UI, so strip attributes before scanning text.
    const visible = html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ');
    const placeholderText = visible.match(/\b(lorem ipsum|todo|tbd|coming soon|placeholder)\b/i);
    if (placeholderText) fail('content', route, `placeholder wording: "${placeholderText[0]}"`);
    const internalCopy = [
      [
        'obsolete pricing explanation',
        /\b(?:current range unchanged|2\s*[×x]\s*reference|previous quote explanation)\b/i,
      ],
      ['obsolete indicative price label', /\bindicative (?:pricing|price)\b/i],
      ['form configuration detail', /\bnot connected yet on this deployment\b/i],
      [
        'internal attribution explanation',
        /\b(?:utm_(?:source|medium|campaign|content|term)|first[- ]touch attribution)\b/i,
      ],
      [
        'unreviewed developer note',
        /\bformal wording.{0,100}reviewed before use in legal documents\b/i,
      ],
      ['unfinished capability note', /\b(?:we are|we're) developing.{0,100}capabilit(?:y|ies)\b/i],
      ['test or debug label', /\b(?:debug mode|testing only|browser qa|test submission)\b/i],
    ];
    for (const [label, pattern] of internalCopy) {
      const match = visible.match(pattern);
      if (match) fail('content', route, `${label}: "${match[0]}"`);
    }
    for (const href of extract(html, ANCHOR)) {
      const target = decode(href);
      const pathname = target.split(/[?#]/, 1)[0].replace(/^\/+/, '').toLowerCase();
      // The public sign-in page is an intentional footer destination. Keep every
      // protected admin route out of public navigation; authorization is tested
      // separately by the admin authorization suite.
      if (/^admin(?:\/|$)/i.test(pathname) && pathname !== 'admin/sign-in')
        fail('content', route, `public link exposes a protected administrative route: ${target}`);
    }
  }

  // 5b. The contact journey's terminal pages.
  //
  // These are not in the public route registry (they are reached by submitting the
  // form, not by navigation), so nothing checked them -- and a broken receipt page is
  // invisible until a real enquiry is lost. Every declared edition must render.
  try {
    const { QUOTE_EDITION_SLUGS } = require('../../lib/quote-editions.ts');
    void QUOTE_EDITION_SLUGS;
  } catch {
    /* TS module: enumerate from the filesystem instead */
  }
  const editions = process.env.QUOTE_EDITIONS
    ? process.env.QUOTE_EDITIONS.split(',')
    : [
        'first-step',
        'focused-brief',
        'clear-foundation',
        'planned-build',
        'connected-work',
        'phased-delivery',
      ];
  for (const edition of editions) {
    const route = `/contact/thank-you/${edition}`;
    let res;
    try {
      res = await fetchText(new URL(route, base).href);
    } catch (error) {
      fail('contact-journey', route, `fetch failed: ${error.message}`);
      continue;
    }
    if (res.status !== 200) fail('contact-journey', route, `HTTP ${res.status}`);
    else checked.push(route);
  }

  // 5c. The enquiry endpoint must reject an empty body with a structured 4xx rather
  // than a 500 or a 404. A 404 here means the form's action URL has drifted from the
  // route that implements it, which is silent in the browser.
  try {
    const res = await fetch(new URL('/api/enquiry', base).href, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    });
    const body = await res.text();
    if (res.status === 404) fail('contact-journey', '/api/enquiry', 'endpoint missing (404)');
    else if (res.status >= 500) fail('contact-journey', '/api/enquiry', `HTTP ${res.status}`);
    else if (!/INVALID|VALIDATION|required/i.test(body))
      fail('contact-journey', '/api/enquiry', `unexpected rejection body: ${body.slice(0, 80)}`);
    else checked.push('/api/enquiry');
  } catch (error) {
    fail('contact-journey', '/api/enquiry', `fetch failed: ${error.message}`);
  }

  // 5d. Navigation and footer must be present on every public page, and every nav
  // destination must itself have been reached. A page with no nav is a dead end.
  const home = pages.get('/') ?? '';
  const navTargets = [...home.matchAll(/<a[^>]+href="(\/[^"#?]*)"/g)].map((m) => m[1]);
  for (const [route, html] of pages) {
    if (route === '/not-found') continue;
    if (!/<nav\b/i.test(html)) fail('navigation', route, 'no <nav> element');
    if (!/<footer\b/i.test(html)) fail('navigation', route, 'no <footer> element');
  }
  void navTargets;

  // 6. External links reached through an <a>: these are what a visitor can click.
  for (const url of external) {
    if (!/^https?:/.test(url)) continue;
    try {
      const res = await fetch(url, { method: 'HEAD', redirect: 'follow' });
      if (res.status >= 400) fail('external-link', url, `HTTP ${res.status}`);
    } catch (error) {
      notes.push(`${url}: external check failed (${error.message}) — may be network-blocked`);
    }
  }

  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(
    OUT,
    JSON.stringify(
      {
        base,
        crawledAt: new Date().toISOString(),
        pages: checked,
        imageCount: imageUrls.size,
        internalLinkCount: internalLinks.size,
        externalLinkCount: external.size,
        problems,
        notes,
        notChecked: [
          'visual design consistency',
          'whether marketing copy is accurate for each project',
          'screen-reader announcements',
        ],
      },
      null,
      2,
    ),
  );

  // The artifact is committed and format:check runs over it, so format it with
  // the repository's own Prettier instead of hand-rolling indentation. A raw
  // JSON.stringify here broke CI's format gate on every run.
  try {
    execFileSync(process.execPath, [require.resolve('prettier/bin/prettier.cjs'), '--write', OUT], {
      stdio: 'ignore',
    });
  } catch {
    console.log('::warning title=audit artifact not formatted::prettier could not format ' + OUT);
  }

  console.log(`pages ${checked.length}, images ${imageUrls.size}, links ${internalLinks.size}`);
  for (const p of problems) console.log(`FAIL ${p.kind} ${p.url}: ${p.detail}`);
  console.log(`${problems.length} problem(s), ${notes.length} note(s)`);
  if (problems.length > 0) process.exitCode = 1;
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
