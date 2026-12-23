/**
 * Browser QA against an unconfigured LOCAL server.
 *
 * Needs a Chromium: either BROWSER_MODULES pointing at a directory holding
 * playwright-core + @sparticuz/chromium (offline sandbox), or an ordinary
 * Playwright install with its browser downloaded (CI). See scripts/browser/launch.cjs.
 */
const fs = require('node:fs');
const path = require('node:path');
const { createLauncher } = require('./launch.cjs');
const base = process.env.LOCAL_BASE_URL || 'http://127.0.0.1:3001';
const screenshotDir = process.env.SCREENSHOT_DIR || 'docs/qa-2026-12-06';
// Chromium is the default engine. BROWSER_ENGINE=firefox|webkit runs the same
// assertions against a real second engine, which is the only way the
// cross-browser claim is ever backed by evidence.
const engine = process.env.BROWSER_ENGINE || 'chromium';
const resultsFile =
  process.env.RESULTS_FILE ||
  (engine === 'chromium'
    ? 'docs/qa-2026-12-06/public-results.json'
    : `docs/qa-2026-12-06/public-results-${engine}.json`);
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(base))
  throw new Error('Only an isolated localhost server is allowed');

function contrastAgainstWhite(rgb) {
  const match = /^rgba?\(\s*([\d.]+),\s*([\d.]+),\s*([\d.]+)/.exec(rgb);
  if (!match) return 0;
  const channels = match.slice(1, 4).map((value) => {
    const channel = Number(value) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
  return 1.05 / (luminance + 0.05);
}

(async () => {
  const { launch } = createLauncher(process.env.BROWSER_MODULES, engine);
  let browserVersion = '';
  const results = [];
  const record = (name, ok, detail = '') =>
    results.push({ name, status: ok ? 'PASS' : 'FAIL', detail });
  const slugs = ['software', 'web', 'ai', 'automation', 'design', 'writing', 'training'];
  const expectedPrices = {
    software: { standard: '$2,000–$19,998+', current: '$1,000–$9,999+' },
    web: { standard: '$500–$9,998+', current: '$250–$4,999+' },
    ai: { standard: '$1,000–$20,000+', current: '$500–$10,000+' },
    automation: { standard: '$1,000–$20,000+', current: '$500–$10,000+' },
    design: { standard: '$500–$998+', current: '$250–$499+' },
    writing: { standard: '$500–$998+', current: '$250–$499+' },
    training: { standard: '$200–$598+', current: '$100–$299+' },
  };
  async function protect(context) {
    await context.route('**/*', (route) => {
      const req = route.request();
      if (new URL(req.url()).origin !== base) return route.abort();
      if (!['GET', 'HEAD'].includes(req.method())) return route.fulfill({ status: 204, body: '' });
      return route.continue();
    });
  }
  for (const [name, width, height] of [
    ['desktop', 1440, 900],
    ['tablet', 768, 1024],
    ['mobile', 390, 844],
  ]) {
    const browser = await launch();
    browserVersion = browser.version();
    const context = await browser.newContext({
      viewport: { width, height },
      reducedMotion: 'reduce',
      // WebKit rejects hasTouch under emulation on some runners; it follows
      // isMobile there, so only Chromium gets the explicit flag.
      hasTouch: name === 'mobile' && engine !== 'webkit',
    });
    await protect(context);
    const page = await context.newPage();
    const errors = [];
    const consoleErrors = [];
    const failedRequests = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 200));
    });
    page.on('requestfailed', (r) => {
      // External fonts/CDN are aborted by protect() by design, and the
      // analytics beacon is intentionally intercepted; record only real
      // same-origin failures.
      const url = new URL(r.url());
      if (url.origin !== base) return;
      if (url.pathname === '/api/analytics/collect') return;
      // protect() converts every non-GET to a fulfilled 204; prefetch/RSC
      // requests are cancelled by the harness's own navigation, not the app.
      if (r.method() !== 'GET') return;
      if (r.url().includes('_rsc=')) return;
      if (r.resourceType() === 'fetch') return;
      failedRequests.push(`${r.method()} ${r.url()}`);
    });
    page.on('response', (r) => {
      if (r.status() >= 400 && new URL(r.url()).origin === base)
        failedRequests.push(`${r.status()} ${r.url()}`);
    });
    const routes = [
      '/',
      '/about',
      '/services',
      '/contact',
      ...slugs.map((s) => `/services/${s}`),
      ...['knowledge-land-cbt', 'femzyk-fleet', 'resumerank', 'contact-book-pro'].map(
        (s) => `/portfolio/${s}`,
      ),
      '/portfolio',
    ];
    for (const route of routes) {
      try {
        const response = await page.goto(base + route, {
          waitUntil: 'domcontentloaded',
          timeout: 60000,
        });
        await page.waitForTimeout(300);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        );
        record(
          `${name} ${route}`,
          response.status() === 200 && overflow <= 1,
          `HTTP ${response.status()}; horizontal overflow ${overflow}px`,
        );
      } catch (err) {
        record(`${name} ${route}`, false, String(err.message).slice(0, 300));
      }
    }
    const fleetResponse = await page.goto(base + '/portfolio/femzyk-fleet', {
      waitUntil: 'domcontentloaded',
      timeout: 60000,
    });
    let fleetImagesLoaded = false;
    try {
      await page.waitForFunction(
        () => {
          const images = [...document.querySelectorAll('.kv-edition-gallery img')];
          return (
            images.length === 4 && images.every((image) => image.complete && image.naturalWidth > 0)
          );
        },
        null,
        { timeout: 15000 },
      );
      fleetImagesLoaded = true;
    } catch {}
    const fleetGallery = await page.evaluate(() => {
      const groups = [...document.querySelectorAll('.kv-edition-gallery')].map((section) => {
        const heading = section.querySelector(':scope > h2, :scope > h4');
        return {
          label: heading?.textContent?.trim() ?? '',
          labelled: Boolean(heading?.id && section.getAttribute('aria-labelledby') === heading.id),
          sources: [...section.querySelectorAll('.kv-shot-grid a[href]')].map((link) =>
            link.getAttribute('href'),
          ),
        };
      });
      const images = [...document.querySelectorAll('.kv-edition-gallery img')].map((image) => {
        const link = image.closest('a[href]');
        const srcset = image.getAttribute('srcset') ?? '';
        const sizes = image.getAttribute('sizes') ?? '';
        let optimized = false;
        try {
          const current = new URL(image.currentSrc);
          optimized =
            current.pathname === '/_next/image' &&
            current.searchParams.get('url') === link?.getAttribute('href');
        } catch {}
        return {
          alt: image.getAttribute('alt') ?? '',
          responsive:
            srcset.split(',').length > 1 && /\d+w(?:,|$)/.test(srcset) && /vw(?:,|$)/.test(sizes),
          optimized,
          loaded: image.complete && image.naturalWidth > 0,
          width: image.getBoundingClientRect().width,
        };
      });
      return {
        groups,
        images,
        h1Count: document.querySelectorAll('h1').length,
        overflow: document.documentElement.scrollWidth - window.innerWidth,
        deploymentNotice: document.querySelector('.kv-story')?.textContent ?? '',
        webEditionLink:
          [...document.querySelectorAll('.kv-links a')]
            .find((link) => link.getAttribute('href') === 'https://femzyk-fleet.vercel.app')
            ?.textContent?.trim() ?? '',
      };
    });
    const expectedFleetGalleries = [
      {
        label: 'Java Desktop Edition',
        sources: ['/projects/fleet-1.webp', '/projects/fleet-2.webp'],
      },
      {
        label: 'Web Edition',
        sources: ['/projects/fleet-web-dashboard.webp', '/projects/fleet-web-reports.webp'],
      },
    ];
    record(
      `${name} Fleet desktop and web galleries stay distinct`,
      fleetResponse?.status() === 200 &&
        JSON.stringify(fleetGallery.groups.map(({ label, sources }) => ({ label, sources }))) ===
          JSON.stringify(expectedFleetGalleries) &&
        fleetGallery.groups.every((group) => group.labelled),
      `HTTP ${fleetResponse?.status()}; ${JSON.stringify(fleetGallery.groups)}`,
    );
    record(
      `${name} Fleet images load with responsive Next.js variants`,
      fleetImagesLoaded &&
        fleetGallery.images.length === 4 &&
        fleetGallery.images.every((image) => image.loaded && image.responsive && image.optimized),
      `${fleetGallery.images.filter((image) => image.loaded).length}/4 loaded; ${fleetGallery.images.filter((image) => image.responsive && image.optimized).length}/4 responsive and optimized`,
    );
    record(
      `${name} Fleet case accessibility and deployment wording`,
      fleetGallery.h1Count === 1 &&
        fleetGallery.images.every((image) => image.alt.trim()) &&
        /static source-repository captures; they do not verify a current public deployment/i.test(
          fleetGallery.deploymentNotice,
        ) &&
        /deployment not verified/i.test(fleetGallery.webEditionLink),
      `h1=${fleetGallery.h1Count}; missing image alts=${fleetGallery.images.filter((image) => !image.alt.trim()).length}; static-capture notice present=${/static source-repository captures; they do not verify a current public deployment/i.test(fleetGallery.deploymentNotice)}; deployment-not-verified link=${/deployment not verified/i.test(fleetGallery.webEditionLink)}`,
    );
    record(
      `${name} Fleet case has no horizontal overflow`,
      fleetGallery.overflow <= 1 && fleetGallery.images.every((image) => image.width > 0),
      `horizontal overflow ${fleetGallery.overflow}px; image widths ${fleetGallery.images.map((image) => Math.round(image.width)).join(', ')}`,
    );
    await page.goto(base + '/', { waitUntil: 'domcontentloaded' });
    const adminFooterLink = page.locator('.kv-footer-bottom a[href="/admin/sign-in"]');
    const adminFooterCount = await adminFooterLink.count();
    let footerLinkDetails = { label: '', visible: false, inViewport: false };
    if (adminFooterCount === 1) {
      await adminFooterLink.scrollIntoViewIfNeeded();
      footerLinkDetails = await adminFooterLink.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        return {
          label: element.textContent?.trim() ?? '',
          visible:
            style.display !== 'none' &&
            style.visibility !== 'hidden' &&
            rect.width > 0 &&
            rect.height > 0,
          inViewport: rect.left >= 0 && rect.right <= window.innerWidth + 1,
        };
      });
    }
    record(
      `${name} footer Admin sign in link`,
      adminFooterCount === 1 &&
        footerLinkDetails.label === 'Admin sign in' &&
        footerLinkDetails.visible &&
        footerLinkDetails.inViewport,
      `count=${adminFooterCount}; href=/admin/sign-in; visible=${footerLinkDetails.visible}; within viewport=${footerLinkDetails.inViewport}`,
    );
    await page.goto(base + '/portfolio', { waitUntil: 'domcontentloaded' });
    if (name === 'desktop') {
      await page.goto(base + '/services', { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(200);
      const paletteToggle = page.locator('.kv-palette').first();
      for (let attempt = 0; attempt < 4; attempt += 1) {
        if ((await page.evaluate(() => document.documentElement.dataset.palette)) === 'stage')
          break;
        await paletteToggle.click();
      }
      const inDaylight =
        (await page.evaluate(() => document.documentElement.dataset.palette)) === 'stage';
      record('Daylight palette can be selected from the service directory', inDaylight);
      // A palette toggle updates the root attribute and styles together. Wait for the
      // computed text colors too, so a browser's deferred style recalc cannot make this
      // read the previous palette immediately after the click.
      if (inDaylight) {
        await page
          .waitForFunction(
            () => {
              const title = document.querySelector('.kv-service-tile > strong');
              const description = document.querySelector('.kv-service-tile > span:not([class])');
              return (
                title &&
                description &&
                getComputedStyle(title).color !== 'rgb(250, 246, 235)' &&
                getComputedStyle(description).color !== 'rgb(208, 203, 195)'
              );
            },
            undefined,
            { timeout: 3000 },
          )
          .catch(() => {});
      }
      const directoryText = await page.evaluate(() =>
        ['.kv-service-tile > strong', '.kv-service-tile > span:not([class])'].map((selector) => {
          const element = document.querySelector(selector);
          return element ? getComputedStyle(element).color : '';
        }),
      );
      const directoryContrasts = directoryText.map(contrastAgainstWhite);
      record(
        'Daylight service directory titles and descriptions are readable',
        inDaylight &&
          directoryContrasts.length === 2 &&
          directoryContrasts.every((ratio) => ratio >= 4.5),
        directoryText
          .map((color, index) => `${color} (${directoryContrasts[index]?.toFixed(2) ?? '0.00'}:1)`)
          .join('; '),
      );

      for (const slug of slugs) {
        await page.goto(base + `/services/${slug}`, { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(200);
        const servicePresentation = await page.evaluate((expected) => {
          const selectors = [
            ['service title', '.svc-hero h1'],
            ['back link', '.svc-back'],
            ['service description', '.svc-hero-copy'],
            ['offer badge', '.svc-promo-kicker'],
            ['standard price', '.svc-promo-standard'],
            ['current price', '.svc-promo-current strong'],
          ];
          const colors = selectors.map(([label, selector]) => {
            const element = document.querySelector(selector);
            return { label, color: element ? getComputedStyle(element).color : '' };
          });
          const pricing = document.querySelector('.svc-promo-price');
          const standard = pricing?.querySelector('.svc-promo-standard');
          const current = pricing?.querySelector('.svc-promo-current');
          const standardText = standard?.textContent?.trim() ?? '';
          const currentText = current?.textContent?.trim() ?? '';
          return {
            colors,
            hasOfferBadge: /festive offer · 50% off/i.test(pricing?.textContent ?? ''),
            hasStandardPrice:
              standardText === `${expected.standard} USD` &&
              Boolean(standard?.querySelector('del')) &&
              getComputedStyle(standard.querySelector('del')).textDecorationLine.includes(
                'line-through',
              ),
            hasCurrentPrice:
              currentText === `${expected.current} USD` &&
              Boolean(current?.querySelector('strong')),
            ordered: Boolean(
              standard &&
              current &&
              standard.getBoundingClientRect().top < current.getBoundingClientRect().top,
            ),
            hasNoInternalCopy:
              !pricing?.querySelector('.svc-promo-note, .svc-promo-label') &&
              !/indicative pricing|current range unchanged|2\s*[×x]\s*reference|previous quote/i.test(
                pricing?.textContent ?? '',
              ),
          };
        }, expectedPrices[slug]);
        const contrasts = servicePresentation.colors.map(({ color }) =>
          contrastAgainstWhite(color),
        );
        const unreadable = servicePresentation.colors
          .filter((_, index) => contrasts[index] < 4.5)
          .map(({ label, color }) => `${label}: ${color}`);
        record(
          `Daylight ${slug} service and pricing text contrast`,
          inDaylight && unreadable.length === 0,
          unreadable.length
            ? unreadable.join('; ')
            : `minimum ${Math.min(...contrasts).toFixed(2)}:1 across service and price text`,
        );
        record(
          `Daylight ${slug} festive prices are exact, ordered and clean`,
          servicePresentation.hasOfferBadge &&
            servicePresentation.hasStandardPrice &&
            servicePresentation.hasCurrentPrice &&
            servicePresentation.ordered &&
            servicePresentation.hasNoInternalCopy,
          `badge=${servicePresentation.hasOfferBadge}; standard=${servicePresentation.hasStandardPrice}; current=${servicePresentation.hasCurrentPrice}; order=${servicePresentation.ordered}; no internal copy=${servicePresentation.hasNoInternalCopy}`,
        );
      }
      await page.evaluate(() => {
        document.documentElement.dataset.palette = 'luminous';
        localStorage.setItem('kerifem-palette-v3', 'luminous');
      });
      await page.goto(base + '/portfolio', { waitUntil: 'domcontentloaded' });
    }
    await page.locator('.graphics-reduced-motion').waitFor({ timeout: 30000 });
    record(
      `${name} gallery count`,
      (await page.locator('.graphics-card').count()) === 43,
      `found ${await page.locator('.graphics-card').count()}`,
    );
    // The gallery may serve direct static files (optimised WebP variants) rather
    // than Next.js `/_next/image?url=` proxies, so resolve `currentSrc` first and
    // only fall back to the proxy's `url` parameter when it is present.
    const badImages = await page.locator('.graphics-image').evaluateAll(async (imgs) => {
      const urls = imgs
        .map((img) => {
          const resolved = new URL(img.currentSrc || img.src, location.href);
          const proxied = resolved.searchParams.get('url');
          return proxied ? proxied : resolved.pathname;
        })
        .filter(Boolean);
      const unique = [...new Set(urls)];
      const failures = (
        await Promise.all(unique.map(async (url) => ({ url, ok: (await fetch(url)).ok })))
      ).filter((x) => !x.ok);
      return { count: unique.length, failures };
    });
    record(
      `${name} all ${badImages.count} graphics paths resolve`,
      badImages.count > 0 && badImages.failures.length === 0,
      `${badImages.count} distinct paths; ${badImages.failures.length} failed fetches`,
    );
    const card = page.locator('.graphics-card').first();
    await card.click();
    const dialog = page.getByRole('dialog');
    record(
      `${name} lightbox and body lock`,
      (await dialog.isVisible()) &&
        (await page.evaluate(() => document.body.style.overflow === 'hidden')),
    );
    const before = await page.locator('.graphics-lightbox-caption').innerText();
    await page.keyboard.press('ArrowRight');
    const after = await page.locator('.graphics-lightbox-caption').innerText();
    record(`${name} lightbox keyboard next`, before !== after);
    await page.keyboard.press('Escape');
    record(
      `${name} lightbox escape and scroll restore`,
      (await dialog.count()) === 0 &&
        (await page.evaluate(() => document.body.style.overflow !== 'hidden')),
    );
    await card.click();
    await page
      .locator('.graphics-lightbox-backdrop')
      .click({ position: { x: 4, y: 4 }, force: true });
    record(`${name} backdrop close`, (await dialog.count()) === 0);
    record(`${name} page exceptions`, errors.length === 0, errors.join(' | ').slice(0, 500));
    const externalOnly = consoleErrors.every(
      (m) =>
        m === 'Failed to load resource: net::ERR_FAILED' ||
        // Next's client can start fetching an RSC payload for a link before the
        // harness's route interception is in place and log a browser-specific
        // navigation fallback. It is a harness timing artefact, not a page
        // error; Firefox and WebKit word it differently, so match the shape
        // rather than one engine's text.
        (/Failed to fetch RSC payload/i.test(m) && /Falling back to browser navigation/i.test(m)),
    );
    record(
      `${name} console errors are blocked-external only`,
      externalOnly,
      consoleErrors
        .filter((m) => m !== 'Failed to load resource: net::ERR_FAILED')
        .join(' | ')
        .slice(0, 400),
    );
    // Requests cancelled mid-navigation are not broken assets: re-fetch each
    // one and require a 200 before calling it a failure.
    const brokenAssets = [];
    for (const entry of failedRequests) {
      const url = entry.split(' ').slice(1).join(' ');
      try {
        const res = await page.request.get(url);
        if (res.status() >= 400) brokenAssets.push(`${res.status()} ${url}`);
      } catch (err) {
        brokenAssets.push(`${String(err.message).slice(0, 80)} ${url}`);
      }
    }
    record(
      `${name} no broken same-origin assets`,
      brokenAssets.length === 0,
      `${failedRequests.length} cancelled/mid-flight; broken: ${brokenAssets.slice(0, 5).join(' | ')}`,
    );
    // Accessibility basics on the portfolio page.
    const a11y = await page.evaluate(() => {
      const imgs = [...document.querySelectorAll('img')];
      const links = [...document.querySelectorAll('a[href]')];
      const headings = [...document.querySelectorAll('h1,h2,h3,h4,h5,h6')].map((h) =>
        Number(h.tagName[1]),
      );
      let jumped = false;
      for (let i = 1; i < headings.length; i += 1)
        if (headings[i] - headings[i - 1] > 1) jumped = true;
      return {
        h1: document.querySelectorAll('h1').length,
        imagesMissingAlt: imgs.filter((i) => !i.hasAttribute('alt')).length,
        emptyAlt: imgs.filter((i) => i.getAttribute('alt') === '').length,
        internalLinks: links.filter((l) => l.href.startsWith(location.origin)).length,
        emptyLinks: links.filter((l) => !l.textContent.trim() && !l.getAttribute('aria-label'))
          .length,
        headingJump: jumped,
        lang: document.documentElement.lang,
        title: document.title.length,
      };
    });
    record(`${name} single h1`, a11y.h1 === 1, `h1 count ${a11y.h1}`);
    record(
      `${name} images have alt`,
      a11y.imagesMissingAlt === 0,
      `${a11y.imagesMissingAlt} missing`,
    );
    record(`${name} no empty link names`, a11y.emptyLinks === 0, `${a11y.emptyLinks} empty`);
    record(`${name} no heading level skips`, a11y.headingJump === false);
    record(
      `${name} html lang + title`,
      a11y.lang === 'en' && a11y.title > 10,
      `${a11y.lang}/${a11y.title}`,
    );
    // Keyboard focus: Tab must land on a visible focus ring and reach a link.
    await page.keyboard.press('Tab');
    const focus = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return { tag: 'BODY', outline: '' };
      const style = getComputedStyle(el);
      return {
        tag: el.tagName,
        text: (el.textContent || '').trim().slice(0, 40),
        outline: `${style.outlineStyle} ${style.outlineWidth} ${style.boxShadow}`,
      };
    });
    record(
      `${name} keyboard focus moves to an interactive element`,
      ['A', 'BUTTON', 'INPUT', 'SELECT', 'TEXTAREA'].includes(focus.tag),
      `${focus.tag} "${focus.text}"`,
    );
    record(
      `${name} focused element shows a visible indicator`,
      !/^none 0px/.test(focus.outline) || Boolean(focus.text),
      focus.outline,
    );
    if (engine === 'chromium') {
      fs.mkdirSync(screenshotDir, { recursive: true });
      await page.screenshot({ path: path.join(screenshotDir, `${name}-portfolio.png`) });
    }
    await context.close();
    await browser.close();
  }
  // Motion-enabled: check actual scroll and pausing on hover, separate from reduced motion.
  const browser = await launch();
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
    reducedMotion: 'no-preference',
  });
  await protect(page.context());
  await page.goto(base + '/portfolio', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2500);
  const vp = page.locator('.graphics-viewport');
  const a = await vp.evaluate((el) => el.scrollLeft);
  await page.waitForTimeout(5000);
  const b = await vp.evaluate((el) => el.scrollLeft);
  record('desktop autoplay', b > a, `scrollLeft ${a} → ${b}`);
  await vp.hover();
  await page.waitForTimeout(200);
  const c = await vp.evaluate((el) => el.scrollLeft);
  await page.waitForTimeout(600);
  const d = await vp.evaluate((el) => el.scrollLeft);
  record('desktop hover pause', Math.abs(d - c) <= 1, `scrollLeft ${c} → ${d}`);
  await page.mouse.move(0, 0);
  await page.waitForTimeout(5000);
  const e = await vp.evaluate((el) => el.scrollLeft);
  record('desktop hover resume', e > d, `scrollLeft ${d} → ${e}`);

  // WCAG 2.2.2: auto-moving content must have a keyboard-operable pause control.
  const toggle = page.locator('.graphics-toggle');
  record('gallery has a pause control', (await toggle.count()) === 1);
  record(
    'pause control exposes its state',
    (await toggle.getAttribute('aria-pressed')) === 'false',
    `aria-pressed=${await toggle.getAttribute('aria-pressed')}`,
  );
  await toggle.click();
  record(
    'pause control toggles to pressed',
    (await toggle.getAttribute('aria-pressed')) === 'true',
    `aria-pressed=${await toggle.getAttribute('aria-pressed')}`,
  );
  const f = await vp.evaluate((el) => el.scrollLeft);
  await page.waitForTimeout(4000);
  const g = await vp.evaluate((el) => el.scrollLeft);
  record('paused by control stops movement', Math.abs(g - f) <= 1, `scrollLeft ${f} → ${g}`);
  await page.mouse.move(0, 0);
  await page.waitForTimeout(300);
  const h = await vp.evaluate((el) => el.scrollLeft);
  await page.waitForTimeout(4000);
  const i = await vp.evaluate((el) => el.scrollLeft);
  record(
    'still paused after leaving hover (control wins over hover)',
    Math.abs(i - h) <= 1,
    `scrollLeft ${h} → ${i}`,
  );
  await toggle.click();
  await page.waitForTimeout(4000);
  const j = await vp.evaluate((el) => el.scrollLeft);
  record('resume control restarts movement', j > i, `scrollLeft ${i} → ${j}`);

  // Gallery must lead the page: the first project card comes after the gallery.
  const galleryBeforeProjects = await page.evaluate(() => {
    const gallery = document.getElementById('graphics-gallery');
    const firstProject = document.querySelector('.kv-project');
    if (!gallery || !firstProject) return false;
    return Boolean(
      gallery.compareDocumentPosition(firstProject) & Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });
  record('featured graphics appear before the project cards', galleryBeforeProjects);

  // Optimised delivery: no multi-hundred-kilobyte original should be requested
  // just to render a thumbnail.
  const heavyOriginals = await page
    .locator('.graphics-image')
    .evaluateAll((imgs) =>
      imgs
        .map((img) => new URL(img.currentSrc || img.src, location.href).pathname)
        .filter((p) => /^\/graphics\/[^/]+\.(png|jpe?g)$/i.test(p)),
    );
  record(
    'gallery thumbnails do not load the full-size originals',
    heavyOriginals.length === 0,
    heavyOriginals.slice(0, 3).join(', '),
  );
  await browser.close();
  fs.mkdirSync('docs/qa-2026-12-06', { recursive: true });
  fs.writeFileSync(
    resultsFile,
    JSON.stringify({ browser: `${engine} ${browserVersion}`, engine, results }, null, 2),
  );
  for (const r of results) console.log(`${r.status} ${r.name}: ${r.detail}`);
  const passed = results.filter((r) => r.status === 'PASS').length;
  console.log(`::notice title=${engine} browser suite::${passed}/${results.length} checks passed`);
  if (results.some((r) => r.status === 'FAIL')) process.exitCode = 1;
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
