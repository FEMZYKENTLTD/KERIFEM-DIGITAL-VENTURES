/** Browser QA against an unconfigured LOCAL server. Requires external Playwright + Chromium. */
const fs = require('node:fs');
const path = require('node:path');
const root = process.env.BROWSER_MODULES;
if (!root)
  throw new Error(
    'Set BROWSER_MODULES to a directory containing playwright-core and @sparticuz/chromium',
  );
const { chromium } = require(path.resolve(root, 'playwright-core'));
const executable = require(path.resolve(root, '@sparticuz/chromium'));
const base = process.env.LOCAL_BASE_URL || 'http://127.0.0.1:3001';
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(base))
  throw new Error('Only an isolated localhost server is allowed');
(async () => {
  const launch = async () =>
    chromium.launch({ executablePath: await executable.executablePath(), args: executable.args });
  let browserVersion = '';
  const results = [];
  const record = (name, ok, detail = '') =>
    results.push({ name, status: ok ? 'PASS' : 'FAIL', detail });
  const slugs = ['software', 'web', 'ai', 'automation', 'design', 'writing', 'training'];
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
      hasTouch: name === 'mobile',
    });
    await protect(context);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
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
    await page.locator('.graphics-reduced-motion').waitFor({ timeout: 30000 });
    record(
      `${name} gallery count`,
      (await page.locator('.graphics-card').count()) === 43,
      `found ${await page.locator('.graphics-card').count()}`,
    );
    const badImages = await page.locator('.graphics-image').evaluateAll(async (imgs) => {
      const urls = imgs
        .map((img) => new URL(img.currentSrc || img.src, location.href).searchParams.get('url'))
        .filter(Boolean);
      const unique = [...new Set(urls)];
      const failures = (
        await Promise.all(unique.map(async (url) => ({ url, ok: (await fetch(url)).ok })))
      ).filter((x) => !x.ok);
      return { count: unique.length, failures };
    });
    record(
      `${name} 43 graphics paths`,
      badImages.count === 43 && badImages.failures.length === 0,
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
    await page.screenshot({ path: `docs/qa-2026-12-06/${name}-portfolio.png` });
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
  await browser.close();
  fs.writeFileSync(
    'docs/qa-2026-12-06/public-results.json',
    JSON.stringify({ browser: 'Chromium ' + browserVersion, results }, null, 2),
  );
  for (const r of results) console.log(`${r.status} ${r.name}: ${r.detail}`);
  if (results.some((r) => r.status === 'FAIL')) process.exitCode = 1;
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
