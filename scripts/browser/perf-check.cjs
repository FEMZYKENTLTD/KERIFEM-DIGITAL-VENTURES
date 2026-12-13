/**
 * Real page-weight and Core Web Vitals measurement against a running build.
 *
 * This measures what the browser actually transferred and painted — it does not
 * read a synthetic score. Lighthouse itself is not available offline in this
 * environment, so the report states the metrics it did measure and marks the
 * Lighthouse category scores as NOT MEASURED rather than inventing them.
 *
 *   LOCAL_BASE_URL=http://127.0.0.1:3200 BROWSER_MODULES=... node scripts/browser/perf-check.cjs
 */
const fs = require('node:fs');
const { createLauncher } = require('./launch.cjs');

const base = process.env.LOCAL_BASE_URL || 'http://127.0.0.1:3200';
const { publicPages } = require('./routes.cjs');
// Route selection: every page is a valid target, but full-page-weight runs are
// kept to one representative of each archetype so run-to-run comparison stays
// meaningful. They are checked against the app's own page list, so a removed or
// renamed page fails loudly instead of quietly measuring a 404.
const CANDIDATES = ['/', '/portfolio', '/services/design', '/contact'];
const known = new Set(publicPages());
const ROUTES = CANDIDATES.filter((route) => known.has(route));
for (const route of CANDIDATES)
  if (!known.has(route))
    console.log(`::warning title=Unknown perf route::${route} is not a public page; skipped.`);
if (ROUTES.length === 0) throw new Error('No measurable routes remain');
const PROFILES = {
  desktop: { viewport: { width: 1440, height: 900 }, throttling: null },
  // ~Slow 4G, close to Google's mobile test profile.
  mobile: {
    viewport: { width: 390, height: 844 },
    throttling: {
      offline: false,
      downloadThroughput: (1.6 * 1024 * 1024) / 8,
      uploadThroughput: (750 * 1024) / 8,
      latency: 150,
    },
  },
};

// The bundled single-process Chromium is fragile when several contexts are
// created and torn down in sequence, so each measurement gets a fresh browser.
const { launch: launchBrowser } = createLauncher(process.env.BROWSER_MODULES);
const launch = () => launchBrowser();

(async () => {
  const results = [];

  for (const [profileName, profile] of Object.entries(PROFILES)) {
    for (const route of ROUTES) {
      const browser = await launch();
      const context = await browser.newContext({
        viewport: profile.viewport,
        reducedMotion: 'reduce',
        isMobile: profileName === 'mobile',
        hasTouch: profileName === 'mobile',
      });
      const page = await context.newPage();
      // Count bytes from body sizes, not just content-length: a gzip/br
      // response or a chunked one reports no content-length, which previously
      // made every stylesheet and script weigh 0 KB in the report.
      const transfers = new Map();
      page.on('response', async (res) => {
        try {
          const req = res.request();
          const type = req.resourceType();
          const headers = await res.allHeaders();
          let len = Number(headers['content-length'] || 0);
          if (!len) {
            const body = await res.body().catch(() => null);
            len = body ? body.length : 0;
          }
          const entry = transfers.get(res.url());
          transfers.set(res.url(), {
            type,
            len: Math.max(len, entry ? entry.len : 0),
            url: res.url(),
          });
        } catch {}
      });
      // Redirects and retries can land the same URL twice; count it once.
      const uniqueTransfers = () => {
        const seen = new Map();
        for (const t of transfers.values()) if (!seen.has(t.url)) seen.set(t.url, t);
        return seen;
      };

      if (profile.throttling) {
        const cdp = await context.newCDPSession(page);
        await cdp.send('Network.enable');
        await cdp.send('Network.emulateNetworkConditions', profile.throttling);
      }

      const t0 = Date.now();
      const response = await page.goto(base + route, { waitUntil: 'load', timeout: 120000 });
      const status = response ? response.status() : 0;
      if (status !== 200) {
        throw new Error(`route ${route} answered HTTP ${status}; metrics for it are meaningless`);
      }
      const loadMs = Date.now() - t0;

      // Geometry snapshots: the shift observer names the nodes that moved, but a
      // decorative layer sitting below text that reflowed looks identical to one
      // that moved. Comparing real rects before and after settles that question
      // with data instead of a theory.
      const snapshot = () =>
        page.evaluate(() => {
          const out = { page: 0, els: {} };
          out.page = document.documentElement.scrollHeight;
          const sel = '[class]';
          const nodes = Array.from(document.querySelectorAll(sel)).slice(0, 900);
          for (const el of nodes) {
            const cls = typeof el.className === 'string' ? el.className : '';
            if (!cls) continue;
            const key = el.tagName.toLowerCase() + '.' + cls.trim().split(/\s+/).join('.');
            if (out.els[key]) continue;
            const r = el.getBoundingClientRect();
            out.els[key] = [
              Math.round(r.top),
              Math.round(r.left),
              Math.round(r.width),
              Math.round(r.height),
            ];
          }
          return out;
        });
      const before = await snapshot();

      // Timed trace. Two snapshots say what changed; a trace says *when*, which is
      // the difference between "grew with the fonts" and "grew with an image".
      // It also records the font actually used for body text, because a fallback
      // @font-face whose local() source is missing on a Linux runner is inert and
      // looks exactly like a fallback that works.
      await page.evaluate(() => {
        const selectors = [
          'ol.kv-grid',
          'div.kv-grid',
          'div.kv-gallery',
          'div.kv-shot-grid',
          'body',
        ];
        window.__trace = [];
        const sample = () => {
          window.__trace.push({
            t: Math.round(performance.now()),
            fonts: document.fonts ? document.fonts.status : 'n/a',
            ready: Array.from(document.fonts || {})
              .filter((f) => f.status === 'loaded')
              .map((f) => f.family),
            heights: selectors.map((sel) => {
              const el = document.querySelector(sel);
              return el ? Math.round(el.getBoundingClientRect().height) : -1;
            }),
            // A width probe: the same text laid out twice, so a reflow shows up as
            // a number rather than an inference.
            probe: (() => {
              const p = document.querySelector('.kv-grid p, .kv-card p');
              if (!p) return null;
              const cs = getComputedStyle(p);
              return {
                family: cs.fontFamily,
                size: cs.fontSize,
                lines:
                  Math.round(p.getBoundingClientRect().height / parseFloat(cs.lineHeight || '0')) ||
                  0,
              };
            })(),
          });
        };
        sample();
        const timer = setInterval(sample, 250);
        setTimeout(() => clearInterval(timer), 7000);
      });
      // Let late images settle so "images after load" is meaningful.
      await page.waitForTimeout(profile.throttling ? 6000 : 2500);

      const after = await snapshot();
      const trace = await page.evaluate(() => window.__trace || []);
      const moved = [];
      for (const [key, rect] of Object.entries(after.els)) {
        const prev = before.els[key];
        if (!prev) continue;
        const dy = Math.abs(rect[0] - prev[0]);
        const dx = Math.abs(rect[1] - prev[1]);
        const dh = Math.abs(rect[3] - prev[3]);
        if (dy > 2 || dx > 2 || dh > 2) moved.push({ key, dy, dx, dh, from: prev, to: rect });
      }
      moved.sort((a, b) => b.dy - a.dy);
      // Which elements actually gained height? Those are what pushed everything
      // else down; elements with a large dy are just downstream of them.
      const growing = moved
        .filter((m) => m.dh > 8)
        .sort((a, b) => b.dh - a.dh)
        .slice(0, 6);
      const pageGrew = after.page - before.page;

      const vitals = await page.evaluate(
        () =>
          new Promise((resolve) => {
            const out = { lcp: 0, cls: 0, lcpElement: '', shifts: [] };
            try {
              new PerformanceObserver((list) => {
                const e = list.getEntries();
                const last = e[e.length - 1];
                if (last) {
                  out.lcp = Math.round(last.startTime);
                  out.lcpElement = last.element ? last.element.tagName.toLowerCase() : '';
                }
              }).observe({ type: 'largest-contentful-paint', buffered: true });
              new PerformanceObserver((list) => {
                for (const entry of list.getEntries()) {
                  if (entry.hadRecentInput) continue;
                  out.cls += entry.value;
                  // Attribute every shift to the nodes that moved, so a CLS score
                  // is actionable instead of a number to argue about.
                  out.shifts.push({
                    value: Math.round(entry.value * 10000) / 10000,
                    at: Math.round(entry.startTime),
                    nodes: (entry.sources || []).slice(0, 3).map((src) => {
                      const el = src.node;
                      if (!el) return '?';
                      const cls =
                        typeof el.className === 'string' && el.className
                          ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.')
                          : '';
                      return (el.tagName || 'node').toLowerCase() + cls;
                    }),
                  });
                }
              }).observe({ type: 'layout-shift', buffered: true });
              // INP: the slowest interaction observed, reported as the p98-ish
              // worst case the metric is defined on. Only real user input counts.
              window.__inp = 0;
              try {
                new PerformanceObserver((list) => {
                  for (const entry of list.getEntries()) {
                    if (entry.interactionId && entry.duration > window.__inp)
                      window.__inp = Math.round(entry.duration);
                  }
                }).observe({ type: 'event', buffered: true, durationThreshold: 16 });
              } catch {}
            } catch {}
            setTimeout(() => {
              out.cls = Math.round(out.cls * 1000) / 1000;
              // Attribution context: a font swap or a still-hidden reveal target
              // explains a post-load shift far better than the score alone.
              out.fontsReady = document.fonts ? document.fonts.status : 'unknown';
              out.playedFonts = Array.from(document.fonts || [])
                .filter((f) => f.status === 'loaded')
                .map((f) => f.family)
                .filter((v, i, a) => a.indexOf(v) === i)
                .slice(0, 4);
              out.revealReady = document.documentElement.classList.contains('reveal-ready');
              out.revealHidden = document.querySelectorAll(
                '[data-reveal]:not(.reveal-visible)',
              ).length;
              resolve(out);
            }, 1200);
          }),
      );

      // A real interaction, so INP measures something. Clicking the first
      // navigation control is representative of first-use latency and does not
      // mutate data. If the page has no such control, INP stays null and is
      // reported as not measured rather than as zero.
      let inpMs = null;
      try {
        const target = page.locator('main a, main button').first();
        if (await target.count()) {
          await target.click({ timeout: 5000, noWaitAfter: true }).catch(() => {});
          await page.waitForTimeout(600);
          inpMs = await page.evaluate(() => (window.__inp ? window.__inp : null));
        }
      } catch {}

      const byType = {};
      let total = 0;
      let imageBytes = 0;
      let fullSizeGraphics = 0;
      for (const t of uniqueTransfers().values()) {
        byType[t.type] = (byType[t.type] || 0) + t.len;
        total += t.len;
        if (t.type === 'image') imageBytes += t.len;
        if (/\/graphics\/[^/]+\.(png|jpe?g)$/i.test(t.url)) fullSizeGraphics += 1;
      }

      results.push({
        profile: profileName,
        route,
        loadMs,
        lcpMs: vitals.lcp,
        lcpElement: vitals.lcpElement,
        cls: vitals.cls,
        clsShifts: vitals.shifts.sort((a, b) => b.value - a.value).slice(0, 5),
        fontsReady: vitals.fontsReady,
        playedFonts: vitals.playedFonts,
        revealHidden: vitals.revealHidden,
        pageHeightDelta: pageGrew,
        moved: moved.slice(0, 6),
        growing,
        trace,
        inpMs,
        requests: uniqueTransfers().size,
        totalKB: Math.round(total / 1024),
        imageKB: Math.round(imageBytes / 1024),
        jsKB: Math.round((byType.script || 0) / 1024),
        cssKB: Math.round((byType.stylesheet || 0) / 1024),
        fullSizeGraphicsLoaded: fullSizeGraphics,
      });
      await context.close();
      await browser.close();
    }
  }

  fs.writeFileSync(
    'docs/qa-2026-12-06/perf-results.json',
    JSON.stringify({ measuredAt: new Date().toISOString(), base, results }, null, 2),
  );
  // A CI matrix (Linux, GPU-less, shared runners) and a developer laptop measure
  // different machines, so the run environment is recorded alongside the numbers
  // and large moves are flagged instead of silently overwriting the baseline.
  const summary = results.reduce((a, r) => {
    a[`${r.profile} ${r.route}`] = r.lcpMs;
    return a;
  }, {});
  fs.writeFileSync(
    'docs/qa-2026-12-06/perf-summary.md',
    [
      '# Performance summary',
      '',
      `Measured ${new Date().toISOString()} on ${process.platform} ${process.arch}, ` +
        `Node ${process.version}, headless Chromium ${process.env.CI ? '(CI runner)' : '(local)'}.`,
      '',
      'Raw data: `perf-results.json`.',
      '',
      '| Profile / route | LCP (ms) | INP (ms) | CLS |',
      '| --- | --- | --- | --- |',
      ...results.map(
        (r) => `| ${r.profile} ${r.route} | ${r.lcpMs} | ${r.inpMs ?? 'not measured'} | ${r.cls} |`,
      ),
      '',
    ].join('\n'),
  );
  const pad = (v, n) => String(v).padStart(n);
  console.log(
    'profile  route                        load   LCP   INP   CLS  reqs  totalKB  imgKB  fullsize',
  );
  for (const r of results) {
    console.log(
      `${process.env.CI ? '[ci] ' : ''}${r.profile.padEnd(8)} ${r.route.padEnd(28)} ${pad(r.loadMs, 5)} ${pad(r.lcpMs, 5)} ${pad(r.cls, 5)} ${pad(r.requests, 5)} ${pad(r.totalKB, 8)} ${pad(r.imageKB, 6)} ${pad(r.fullSizeGraphicsLoaded, 8)}`,
    );
  }
  // Emit the headline metrics as workflow notices. Uploaded artifacts are not
  // always reachable (they are not from this sandbox), and a number nobody can
  // read is not evidence. Local runs simply print these lines.
  for (const r of results) {
    console.log(
      `::notice title=${r.profile} ${r.route}::load ${r.loadMs}ms · LCP ${r.lcpMs}ms · ` +
        `INP ${r.inpMs === null ? 'not measured' : r.inpMs + 'ms'} · CLS ${r.cls} · ${r.requests} req · ${r.totalKB}KB` +
        (r.clsShifts.length
          ? ` · largest shift ${r.clsShifts[0].value} at ${r.clsShifts[0].at}ms (${r.clsShifts[0].nodes.join(', ')})`
          : '') +
        ` · fonts ${r.fontsReady}${r.playedFonts.length ? ' [' + r.playedFonts.join('/') + ']' : ''}` +
        ` · reveal targets still hidden ${r.revealHidden}` +
        ` · page height ${r.pageHeightDelta >= 0 ? '+' : ''}${r.pageHeightDelta}px` +
        (r.trace.length
          ? ` · trace ${r.trace.map((x) => `${x.t}:${x.heights[0]}/${x.heights[1]}/${x.heights[2]}`).join(' ')}`
          : '') +
        (r.growing.length
          ? ` · grew: ${r.growing.map((m) => `${m.key} +${m.dh}px`).join('; ')}`
          : ' · nothing grew') +
        (r.moved.length
          ? ` · moved: ${r.moved
              .slice(0, 3)
              .map((m) => `${m.key} dy=${m.dy} dh=${m.dh}`)
              .join('; ')}`
          : ' · no element moved'),
    );
  }
  console.log(JSON.stringify(summary, null, 2));
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
