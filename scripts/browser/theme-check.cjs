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
      ['brand meta', '.studio-hero-meta', 'FEMZYK since 2023 · KERIFEM DIGITAL VENTURES today'],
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
    const homepageText = (document.body.innerText || '').replace(/\s+/g, ' ');
    const replyDeadline =
      /\b(?:repl(?:y|ies)|respond(?:s|ing)?|response)\b[\s\S]{0,80}\b(?:within|in|under)\s+(?:24\s*(?:hours?|hrs?|h)|one\s+day|a\s+business\s+day)\b/i;
    checks.push({
      name: 'homepage does not promise an unverified reply deadline',
      ok: !replyDeadline.test(homepageText),
      detail: replyDeadline.test(homepageText) ? 'response-time commitment is present' : '',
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

async function checkBottomStrip(page, viewportName, palette) {
  const output = await page.evaluate(() => {
    const strip = document.querySelector('.kv-strip');
    const wrap = strip?.querySelector('.kv-wrap');
    if (!strip || !wrap) return { found: false, items: [] };

    const spans = [...wrap.children].filter((element) => element.tagName === 'SPAN');
    const normalize = (value) => value.replace(/\s+/g, ' ').trim();
    const requested = [
      {
        label: 'availability statement',
        text: 'Available to US, European and international clients',
      },
      { label: 'Software', text: 'Software' },
      { label: 'Web', text: 'Web' },
      { label: 'AI & Automation', text: 'AI & Automation' },
    ];
    const parseColor = (value) => {
      const parts = value.match(/[\d.]+/g)?.map(Number);
      if (!parts || parts.length < 3) return null;
      const alpha = parts[3] === undefined ? 1 : parts[3] > 1 ? parts[3] / 100 : parts[3];
      return { rgb: parts.slice(0, 3), alpha };
    };
    const luminance = (rgb) =>
      rgb
        .map((channel) => {
          const value = channel / 255;
          return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
        })
        .reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
    const background = parseColor(getComputedStyle(strip).backgroundColor);
    const backgroundOverBlack = background?.rgb.map((channel) => channel * background.alpha);
    const wrapRect = wrap.getBoundingClientRect();

    const items = requested.map(({ label, text }) => {
      const walker = document.createTreeWalker(wrap, NodeFilter.SHOW_TEXT);
      let node;
      let match = null;
      while ((node = walker.nextNode())) {
        const index = node.nodeValue.indexOf(text);
        if (index === -1) continue;
        const range = document.createRange();
        range.setStart(node, index);
        range.setEnd(node, index + text.length);
        const color = getComputedStyle(node.parentElement).color;
        const foreground = parseColor(color);
        const foregroundLuminance = foreground ? luminance(foreground.rgb) : NaN;
        const backgroundLuminance = backgroundOverBlack ? luminance(backgroundOverBlack) : NaN;
        const contrast =
          Number.isFinite(foregroundLuminance) && Number.isFinite(backgroundLuminance)
            ? (Math.max(foregroundLuminance, backgroundLuminance) + 0.05) /
              (Math.min(foregroundLuminance, backgroundLuminance) + 0.05)
            : 0;
        let ancestor = node.parentElement;
        let visible = true;
        while (ancestor) {
          const style = getComputedStyle(ancestor);
          visible &&=
            style.display !== 'none' &&
            style.visibility === 'visible' &&
            Number(style.opacity) > 0.95;
          if (ancestor === strip) break;
          ancestor = ancestor.parentElement;
        }
        const rects = [...range.getClientRects()].map((rect) => ({
          left: rect.left,
          right: rect.right,
          top: rect.top,
          bottom: rect.bottom,
          width: rect.width,
          height: rect.height,
        }));
        match = {
          label,
          present: true,
          visible,
          color,
          contrast,
          rendered: rects.length > 0 && rects.every((rect) => rect.width > 0 && rect.height > 0),
          insideWrapper: rects.every(
            (rect) =>
              rect.left >= wrapRect.left - 1 &&
              rect.right <= wrapRect.right + 1 &&
              rect.top >= wrapRect.top - 1 &&
              rect.bottom <= wrapRect.bottom + 1,
          ),
        };
        break;
      }
      return match ?? { label, present: false, visible: false, rendered: false, contrast: 0 };
    });

    return {
      found: true,
      palette: document.documentElement.dataset.palette,
      wrapperColor: getComputedStyle(wrap).color,
      backgroundColor: getComputedStyle(strip).backgroundColor,
      copyMatches:
        normalize(spans[0]?.textContent ?? '') ===
          'Available to US, European and international clients' &&
        normalize(spans[1]?.textContent ?? '') === 'Software Web AI & Automation',
      items,
      noHorizontalOverflow:
        document.documentElement.scrollWidth <= window.innerWidth + 1 &&
        strip.scrollWidth <= strip.clientWidth + 1 &&
        wrap.scrollWidth <= wrap.clientWidth + 1,
    };
  });

  if (palette.id === 'stage') {
    record(
      `${viewportName} Daylight strip preserves the exact availability and service copy`,
      output.found && output.copyMatches,
      output.found
        ? `foreground=${output.wrapperColor}; background=${output.backgroundColor}`
        : 'strip missing',
    );
    for (const item of output.items) {
      record(
        `${viewportName} Daylight ${item.label} is visible at WCAG AA contrast`,
        item.present && item.visible && item.rendered && item.insideWrapper && item.contrast >= 4.5,
        item.present
          ? `color=${item.color}; contrast=${item.contrast.toFixed(2)}:1; visible=${item.visible}; inside=${item.insideWrapper}`
          : 'requested text not found',
      );
    }
    record(
      `${viewportName} Daylight strip has no clipping or horizontal overflow`,
      output.found &&
        output.noHorizontalOverflow &&
        output.items.every((item) => item.insideWrapper),
    );
  } else {
    record(
      `${viewportName} ${palette.label} strip foreground remains unchanged`,
      output.found && output.wrapperColor === 'rgb(193, 187, 176)',
      `foreground=${output.wrapperColor}; background=${output.backgroundColor}`,
    );
  }
}

async function checkServicePricing(page, viewport, palette) {
  const response = await page.goto(base + '/services/software', { waitUntil: 'domcontentloaded' });
  await waitForPalette(page, palette);
  const price = await page.evaluate(() => {
    const group = document.querySelector('.svc-price-band');
    const label = group?.querySelector('.svc-price-band-label');
    const amount = group?.querySelector('.svc-price-band-amount');
    return {
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      label: label?.textContent?.trim(),
      amount: amount?.textContent?.trim(),
      visible: Boolean(amount?.getBoundingClientRect().width),
      hasNoComparison: !group?.querySelector('del, s'),
      hasNoDiscountClaim: !/festive|50\s*%\s*off/i.test(group?.textContent ?? ''),
    };
  });
  record(
    `${viewport.name} ${palette.label} indicative pricing is visible and unclipped`,
    response?.status() === 200 &&
      price.overflow <= 1 &&
      price.label === 'Indicative USD planning band' &&
      price.amount === '$1,000–$9,999+ USD' &&
      price.visible &&
      price.hasNoComparison &&
      price.hasNoDiscountClaim,
    `HTTP ${response?.status()}; label=${price.label}; band=${price.amount}; overflow=${price.overflow}px`,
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
    await checkBottomStrip(page, viewport.name, palettes[0]);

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
      await toggle.click({ noWaitAfter: true });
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
          // Six public nav entries: Home, About, Services, Portfolio, Contact
          // and the New Year 2027 experience.
          menuLinks.length === 6 && menuLinks.every((link) => link.visible),
          menuLinks.map((link) => link.text).join(', '),
        );
        await page.locator('.kv-mobile-menu-close').click();
      }
      await page.goto(base + '/', { waitUntil: 'domcontentloaded' });
      await waitForPalette(page, selected);
      await checkHero(page, viewport.name, selected);
      await checkBottomStrip(page, viewport.name, selected);
      await checkServicePricing(page, viewport, selected);
      currentPalette = selected.id;
    }

    if (viewport.name === 'desktop') {
      const desktopToggle = page.locator('.kv-nav-actions .kv-palette');
      for (let attempt = 0; attempt < 3; attempt += 1)
        await desktopToggle.click({ noWaitAfter: true });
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
