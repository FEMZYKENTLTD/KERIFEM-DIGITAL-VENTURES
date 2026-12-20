/** Local Chromium contact checks. All outgoing non-GET requests are intercepted. */
const assert = require('node:assert/strict');
const path = require('node:path');
const modules = process.env.BROWSER_MODULES;
if (!modules) throw new Error('BROWSER_MODULES required');
const { chromium } = require(path.resolve(modules, 'playwright-core'));
const executable = require(path.resolve(modules, '@sparticuz/chromium'));
const base = process.env.LOCAL_BASE_URL || 'http://127.0.0.1:3004';
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(base)) throw new Error('local target required');
(async () => {
  const browser = await chromium.launch({
    executablePath: await executable.executablePath(),
    args: executable.args,
  });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  let submissions = 0,
    mode = 'success';
  await context.route('**/*', async (route) => {
    const request = route.request(),
      url = new URL(request.url());
    if (url.origin !== base) return route.abort();
    if (request.method() !== 'GET' && request.method() !== 'HEAD') {
      if (url.pathname === '/api/enquiry') {
        submissions++;
        return route.fulfill({
          status: mode === 'success' ? 200 : 503,
          contentType: 'application/json',
          body: JSON.stringify(
            mode === 'success'
              ? { success: true, reference: 'SYNTHETIC' }
              : { success: false, code: 'FORM_NOT_CONFIGURED' },
          ),
        });
      }
      return route.fulfill({ status: 204, body: '' });
    }
    return route.continue();
  });
  async function fill() {
    await page.locator('[name=country]').fill('Testland');
    await page.locator('[name=timeline]').selectOption({ label: 'Flexible' });
    await page.locator('[name=name]').fill('Synthetic Tester');
    await page.locator('[name=email]').fill('test@example.invalid');
    await page.locator('[name=phone]').fill('+2348000000000');
    await page.locator('[name=service]').selectOption({ label: 'Web Development' });
    await page
      .locator('[name=message]')
      .fill('This synthetic project enquiry is for local browser testing only.');
    await page.locator('[name=contactMethod][value=Email]').check({ force: true });
  }
  try {
    await page.goto(base + '/contact', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Request a Quote' }).click();
    await page.getByText('Please complete the highlighted fields before sending.').waitFor();
    assert.equal(submissions, 0, 'invalid form must not submit');
    assert.equal(
      await page
        .locator('[aria-invalid=true]')
        .first()
        .evaluate((el) => el === document.activeElement),
      true,
      'first invalid field gets focus',
    );
    await fill();
    // Set the hidden honeypot in the same way a bot could; React input events are required.
    await page.locator('[name=botcheck]').evaluate((el) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(el, 'spam');
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await page.getByRole('button', { name: 'Request a Quote' }).click();
    await page.waitForTimeout(500);
    assert.equal(submissions, 0, 'honeypot must prevent submission');
    await page.locator('[name=botcheck]').evaluate((el) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(el, '');
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    });
    mode = 'error';
    await page.getByRole('button', { name: 'Request a Quote' }).click();
    await page.getByText('The enquiry form is not connected yet on this deployment.').waitFor();
    assert.equal(submissions, 1);
    assert.equal(await page.locator('[name=name]').inputValue(), 'Synthetic Tester');
    mode = 'success';
    await page.getByRole('button', { name: 'Request a Quote' }).click();
    await page.waitForURL('**/contact/thank-you/**', { timeout: 30000 });
    assert.equal(submissions, 2);
    console.log(
      `PASS Chromium ${browser.version()}: invalid + focus, honeypot, mocked 503 preservation, mocked success receipt navigation; 1280x900`,
    );
  } finally {
    await browser.close();
  }
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
