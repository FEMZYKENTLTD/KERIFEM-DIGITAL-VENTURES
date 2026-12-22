/**
 * Theme, first-paint, hero-visibility and preference-persistence checks.
 *
 *   LOCAL_BASE_URL=http://127.0.0.1:3210 node scripts/browser/theme-check.cjs
 */
const assert = require('node:assert/strict');
const { createLauncher } = require('./launch.cjs');

const base = process.env.LOCAL_BASE_URL || 'http://127.0.0.1:3210';
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(base))
  throw new Error('Only an isolated localhost server is allowed');

const palettes = [
  { id: 'luminous', label: 'Luminous', background: '#05081a' },
  { id: 'obsidian', label: 'Obsidian', background: '#0b1321' },
  { id: 'champagne', label: 'Champagne', background: '#191207' },
  { id: 'stage', label: 'Daylight', background: '#ffffff' },
];
const viewports = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'mobile', width: 390, height: 844 },
];
const results = [];
const record = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
};

async function protect(context) {
  await context.route('**/*', (route) => {
    const request = route.request();
    if (new URL(request.url()).origin !== base) return route.abort();
    if (!['GET', 'HEAD'].includes(request.method()))
      return route.fulfill({ status: 204, body: '' });
    return route.continue();
  });
}

async function waitForPalette(page, palette) {
  await page.waitForFunction(
    ({ id, label }) =>
      document.documentElement.dataset.palette === id &&
      [...document.querySelectorAll('.kv-palette')].length === 2 &&
      [...document.querySelectorAll('.kv-palette')].every(
        (button) => button.textContent.trim() === label,
      ),
    palette,
    { timeout: 20000 },
  );
}

async function checkHero(page, viewportName, palette) {
  const output = await page.evaluate(() => {
    const expected = [
      ['pause control', '.immersive-motion-control', 'Pause motion'],
      ['eyebrow', '.studio-hero-label', 'TECHNOLOGY & DIGITAL SOLUTIONS'],
      ['headline', '#hero-title', 'Digital solutions. Intelligent systems. Real-world impact.'],
      ['introduction', '.studio-hero-copy', 'KERIFEM DIGITAL VENTURES'],
      ['quote action', '.studio-hero-actions a[href="/contact"]', 'Request a Quote'],
      ['portfolio action', '.studio-hero-actions a[href="/portfolio"]', 'Explore Our Work'],
      ['Software link', '.studio-hero-points a[href="/services/software"]', 'Software'],
      ['Web link', '.studio-hero-points a[href="/services/web"]', 'Web'],
      ['AI & Automation link', '.studio-hero-points a[href="/services/ai"]', 'AI & Automation'],
      ['Design link', '.studio-hero-points a[href="/services/design"]', 'Design'],
      ['Writing link', '.studio-hero-points a[href="/services/writing"]', 'Writing'],
      ['Training link', '.studio-hero-points a[href="/services/training"]', 'Training'],
      [
        'brand meta',
        '.studio-hero-meta',
        'FEMZYK since 2023 · KERIFEM DIGITAL VENTURES today · Replies within 24 hours',
      ],
    ];
    const checks = expected.map(([name, selector, text]) => {
      const element = document.querySelector(selector);
      if (!element) return { name, ok: false, detail: 'element not found' };
      const style = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      const actual = (element.innerText || element.textContent || '')
        .replace(/\s+/g, ' ')
        .trim()
        .toLocaleLowerCase();
      const ok =
        actual.includes(text.toLocaleLowerCase()) &&
        rect.width > 0 &&
        rect.height > 0 &&
        style.visibility !== 'hidden' &&
        Number(style.opacity) > 0.95;
      return {
        name,
        ok,
        detail: ok
          ? ''
          : `text="${actual.slice(0, 100)}" size=${rect.width.toFixed(0)}x${rect.height.toFixed(0)} visibility=${style.visibility} opacity=${style.opacity}`,
      };
    });
    const control = document.querySelector('.immersive-motion-control')?.getBoundingClientRect();
    const meta = document.querySelector('.studio-hero-meta')?.getBoundingClientRect();
    if (control && meta) {
      const overlap =
        control.left < meta.right &&
        control.right > meta.left &&
        control.top < meta.bottom &&
        control.bottom > meta.top;
      checks.push({
        name: 'pause control does not cover the introduction meta',
        ok: !overlap,
        detail: overlap ? 'overlaps hero meta' : '',
      });
    }
    const title = document.querySelector('#hero-title');
    const gradient = document.querySelector('.studio-gradient-text');
    const amber = document.querySelector('.studio-amber-text');
    checks.push({
      name: 'headline accent text has a rendered gradient',
      ok: Boolean(
        gradient &&
        getComputedStyle(gradient).backgroundImage !== 'none' &&
        Number(getComputedStyle(gradient).opacity) > 0.95,
      ),
      detail: gradient ? getComputedStyle(gradient).backgroundImage : 'gradient span missing',
    });
    checks.push({
      name: 'headline fits its box without clipping',
      ok: Boolean(title && title.scrollWidth <= title.clientWidth + 1),
      detail: title
        ? `${title.scrollWidth}px content / ${title.clientWidth}px box`
        : 'headline missing',
    });
    return {
      palette: document.documentElement.dataset.palette,
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      checks,
      nav: {
        desktopLinks: [...document.querySelectorAll('.kv-desktop-nav a')].map((link) =>
          link.textContent.trim(),
        ),
        themeButtons: [...document.querySelectorAll('.kv-palette')].map((button) => ({
          label: button.textContent.trim(),
          aria: button.getAttribute('aria-label'),
        })),
      },
      textColors: [
        '.studio-hero-label',
        '.studio-hero-title .studio-hero-line:first-child',
        '.studio-hero-copy',
        '.studio-hero-points a',
        '.studio-hero-meta',
        '.immersive-motion-control',
      ].map((selector) => {
        const element = document.querySelector(selector);
        return { selector, color: element ? getComputedStyle(element).color : '' };
      }),
      accentBackgrounds: [gradient, amber].map((element) =>
        element ? getComputedStyle(element).backgroundImage : '',
      ),
    };
  });

  record(
    `${viewportName} ${palette.label} root palette`,
    output.palette === palette.id,
    `data-palette=${output.palette}`,
  );
  record(
    `${viewportName} ${palette.label} homepage has no horizontal overflow`,
    output.overflow <= 1,
    `${output.overflow}px`,
  );
  for (const check of output.checks) {
    record(`${viewportName} ${palette.label} ${check.name}`, check.ok, check.detail);
  }
  if (viewportName !== 'mobile') {
    const links = output.nav.desktopLinks;
    record(
      `${viewportName} ${palette.label} primary navigation is present`,
      ['Home', 'About', 'Services', 'Portfolio', 'Contact'].every((label) => links.includes(label)),
      links.join(', '),
    );
  }
  record(
    `${viewportName} ${palette.label} theme controls reflect the selected palette`,
    output.nav.themeButtons.length === 2 &&
      output.nav.themeButtons.every(
        (button) => button.label === palette.label && button.aria?.includes(palette.label),
      ),
    output.nav.themeButtons.map((button) => `${button.label} (${button.aria})`).join('; '),
  );
  if (['luminous', 'stage'].includes(palette.id)) {
    record(
      `${viewportName} ${palette.label} key homepage text uses opaque colours`,
      output.textColors.every(
        ({ color }) => color && color !== 'rgba(0, 0, 0, 0)' && color !== 'transparent',
      ),
      output.textColors.map(({ selector, color }) => `${selector}: ${color}`).join('; '),
    );
    record(
      `${viewportName} ${palette.label} both headline accent gradients are present`,
      output.accentBackgrounds.length === 2 &&
        output.accentBackgrounds.every((value) => value && value !== 'none'),
      output.accentBackgrounds.join(' | '),
    );
  }
}

async function checkServicePricing(page, viewport, palette) {
  const response = await page.goto(base + '/services/software', { waitUntil: 'domcontentloaded' });
  await waitForPalette(page, palette);
  const price = await page.evaluate(() => {
    const group = document.querySelector('.svc-promo-price');
    const standard = group?.querySelector('.svc-promo-standard');
    const current = group?.querySelector('.svc-promo-current');
    return {
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      badge: group?.querySelector('.svc-promo-kicker')?.textContent?.trim(),
      standard: standard?.textContent?.trim(),
      current: current?.textContent?.trim(),
      struck:
        Boolean(standard?.querySelector('del')) &&
        getComputedStyle(standard.querySelector('del')).textDecorationLine.includes('line-through'),
      order: Boolean(
        standard &&
        current &&
        standard.getBoundingClientRect().top < current.getBoundingClientRect().top,
      ),
      visible: Boolean(
        standard?.getBoundingClientRect().width && current?.getBoundingClientRect().width,
      ),
    };
  });
  record(
    `${viewport.name} ${palette.label} service pricing is visible, ordered and unclipped`,
    response?.status() === 200 &&
      price.overflow <= 1 &&
      price.badge?.toLowerCase() === 'festive offer · 50% off' &&
      price.standard === '$2,000–$19,998+ USD' &&
      price.current === '$1,000–$9,999+ USD' &&
      price.struck &&
      price.order &&
      price.visible,
    `HTTP ${response?.status()}; standard=${price.standard}; current=${price.current}; overflow=${price.overflow}px`,
  );
}

(async () => {
  const { launch } = createLauncher(process.env.BROWSER_MODULES);
  const browser = await launch();

  for (const viewport of viewports) {
    const context = await browser.newContext({
      viewport: { width: viewport.width, height: viewport.height },
      reducedMotion: 'reduce',
      hasTouch: viewport.name === 'mobile',
    });
    await protect(context);
    const page = await context.newPage();
    const response = await page.goto(base + '/', {
      waitUntil: 'domcontentloaded',
      timeout: 120000,
    });
    const firstVisit = await page.evaluate(() => ({
      palette: document.documentElement.dataset.palette,
      preference: localStorage.getItem('kerifem-palette-v3'),
      labels: [...document.querySelectorAll('.kv-palette')].map((button) =>
        button.textContent.trim(),
      ),
    }));
    const firstVisitHtml = await response.text();
    record(
      `${viewport.name} first visit renders Luminous before hydration`,
      firstVisit.palette === 'luminous' &&
        firstVisit.preference === null &&
        /<html[^>]*data-palette="luminous"/.test(firstVisitHtml),
      `root=${firstVisit.palette}; stored=${firstVisit.preference ?? 'none'}; SSR default=${/<html[^>]*data-palette="luminous"/.test(firstVisitHtml)}`,
    );
    record(
      `${viewport.name} first visit theme toggle says Luminous`,
      firstVisit.labels.length === 2 && firstVisit.labels.every((label) => label === 'Luminous'),
      firstVisit.labels.join(', '),
    );
    await checkHero(page, viewport.name, palettes[0]);

    let currentPalette = 'luminous';
    for (const nextPalette of palettes.slice(1).concat(palettes[0])) {
      if (viewport.name === 'mobile') {
        const menu = page.locator('#kv-mobile-navigation');
        if (!(await menu.evaluate((element) => element.open))) {
          await page.getByRole('button', { name: 'Open navigation menu' }).click();
          await menu.waitFor({ state: 'visible' });
        }
      }
      const toggle =
        viewport.name === 'mobile'
          ? page.locator('.kv-mobile-menu-actions .kv-palette')
          : page.locator('.kv-nav-actions .kv-palette');
      await toggle.click();
      const selected = palettes.find((item) => item.id === nextPalette.id);
      const state = await page.evaluate(() => ({
        palette: document.documentElement.dataset.palette,
        stored: localStorage.getItem('kerifem-palette-v3'),
        labels: [...document.querySelectorAll('.kv-palette')].map((button) =>
          button.textContent.trim(),
        ),
        aria: [...document.querySelectorAll('.kv-palette')].map((button) =>
          button.getAttribute('aria-label'),
        ),
      }));
      record(
        `${viewport.name} toggle switches ${currentPalette} to ${selected.label}`,
        state.palette === selected.id &&
          state.stored === selected.id &&
          state.labels.length === 2 &&
          state.labels.every((label) => label === selected.label) &&
          state.aria.every((label) => label?.includes(selected.label)),
        `root=${state.palette}; stored=${state.stored}; labels=${state.labels.join(', ')}`,
      );
      if (viewport.name === 'mobile') {
        const menuLinks = await page.locator('.kv-mobile-menu-links a').evaluateAll((links) =>
          links.map((link) => ({
            text: link.textContent.trim(),
            visible: link.getBoundingClientRect().width > 0,
          })),
        );
        record(
          `mobile ${selected.label} navigation menu remains usable`,
          menuLinks.length === 5 && menuLinks.every((link) => link.visible),
          menuLinks.map((link) => link.text).join(', '),
        );
        await page.locator('.kv-mobile-menu-close').click();
      }
      await page.goto(base + '/', { waitUntil: 'domcontentloaded' });
      await waitForPalette(page, selected);
      await checkHero(page, viewport.name, selected);
      await checkServicePricing(page, viewport, selected);
      currentPalette = selected.id;
      await page.goto(base + '/', { waitUntil: 'domcontentloaded' });
      await waitForPalette(page, selected);
    }

    if (viewport.name === 'desktop') {
      const desktopToggle = page.locator('.kv-nav-actions .kv-palette');
      for (let attempt = 0; attempt < 3; attempt += 1) await desktopToggle.click();
      const state = await context.storageState();
      const returningContext = await browser.newContext({
        storageState: state,
        viewport: { width: viewport.width, height: viewport.height },
        reducedMotion: 'reduce',
      });
      await protect(returningContext);
      const returningPage = await returningContext.newPage();
      await returningPage.goto(base + '/services', { waitUntil: 'domcontentloaded' });
      await waitForPalette(returningPage, palettes[3]);
      const returning = await returningPage.evaluate(() => ({
        palette: document.documentElement.dataset.palette,
        stored: localStorage.getItem('kerifem-palette-v3'),
        labels: [...document.querySelectorAll('.kv-palette')].map((button) =>
          button.textContent.trim(),
        ),
      }));
      record(
        'returning visitor theme persists in a fresh browser context',
        returning.palette === 'stage' &&
          returning.stored === 'stage' &&
          returning.labels.length === 2 &&
          returning.labels.every((label) => label === 'Daylight'),
        `root=${returning.palette}; stored=${returning.stored}; labels=${returning.labels.join(', ')}`,
      );
      await returningPage.goto(base + '/contact', { waitUntil: 'domcontentloaded' });
      await waitForPalette(returningPage, palettes[3]);
      record(
        'returning visitor theme persists across navigation',
        (await returningPage.evaluate(() => document.documentElement.dataset.palette)) === 'stage',
        'contact route retains the explicitly selected Daylight palette',
      );
      await returningPage.reload({ waitUntil: 'domcontentloaded' });
      await waitForPalette(returningPage, palettes[3]);
      record(
        'returning visitor theme survives refresh',
        (await returningPage.evaluate(() => document.documentElement.dataset.palette)) === 'stage',
      );
      await returningContext.close();
    }
    await context.close();
  }

  await browser.close();
  const failed = results.filter((result) => !result.ok);
  console.log(`Theme QA: ${results.length - failed.length}/${results.length} checks passed.`);
  if (failed.length) process.exitCode = 1;
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
