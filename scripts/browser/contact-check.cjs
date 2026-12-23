/** Local Chromium contact checks. All outgoing non-GET requests are intercepted. */
const assert = require('node:assert/strict');
const { createLauncher } = require('./launch.cjs');
const modules = process.env.BROWSER_MODULES;
const base = process.env.LOCAL_BASE_URL || 'http://127.0.0.1:3210';
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(base)) throw new Error('local target required');
const expectedBudgetBands = [
  {
    value: '$100–$249',
    level: 'Entry-Level',
    description: 'Focused tasks, small improvements and clearly bounded deliverables.',
  },
  {
    value: '$250–$499',
    level: 'Growth',
    description: 'Small projects and meaningful feature development.',
  },
  {
    value: '$500–$999',
    level: 'Professional',
    description: 'More complete deliverables and multi-stage work.',
  },
  {
    value: '$1,000–$2,499',
    level: 'Advanced',
    description: 'Larger builds, integrations and more involved requirements.',
  },
  {
    value: '$2,500–$9,999',
    level: 'Enterprise',
    description: 'Complex systems, multiple workstreams and structured delivery.',
  },
  {
    value: '$10,000+',
    level: 'Full Commitment',
    description: 'Extensive engagements, strategic builds and longer-term delivery.',
  },
  {
    value: 'Undecided',
    level: 'Help Me Scope It',
    description:
      "You have a goal but aren't sure of the figure — that's fine, share it and we'll scope it together.",
  },
];
(async () => {
  const { launch } = createLauncher(modules);
  const browser = await launch();
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  const submissionPayloads = [];
  let submissions = 0,
    mode = 'success';
  await context.route('**/*', async (route) => {
    const request = route.request(),
      url = new URL(request.url());
    if (url.origin !== base) return route.abort();
    if (request.method() !== 'GET' && request.method() !== 'HEAD') {
      if (url.pathname === '/api/enquiry') {
        submissions++;
        submissionPayloads.push(request.postDataJSON());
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
    await page.waitForFunction(() =>
      document.querySelector('.svc-promo-current')?.textContent?.includes('$250–$4,999+ USD'),
    );
    assert.match(
      await page.locator('.svc-promo-current').innerText(),
      /\$250–\$4,999\+ USD/,
      'service selection updates the displayed selling range',
    );
    assert.match(
      await page.locator('.svc-promo-standard').innerText(),
      /\$500–\$9,998\+ USD/,
      'service selection updates the doubled standard range',
    );
    await page
      .locator('[name=message]')
      .fill('This synthetic project enquiry is for local browser testing only.');
    await page.locator('[name=contactMethod][value=Email]').check({ force: true });
  }
  try {
    await page.goto(
      base +
        '/contact?utm_source=browser_qa&utm_medium=local_test&utm_campaign=pricing_cleanup&utm_content=service_bands&utm_term=indicative_usd',
      { waitUntil: 'networkidle' },
    );
    await page.waitForFunction(() => window.sessionStorage.getItem('kerifem-attribution-v1'));
    const budgetCopy = await page.locator('[aria-label="Budget range"]').evaluate((group) => {
      const fieldset = group.closest('fieldset');
      return {
        heading: fieldset.querySelector('legend')?.textContent.replace(/\s+/g, ' ').trim(),
        help: fieldset.querySelector('legend + p')?.textContent.trim(),
        bands: [...group.querySelectorAll('label')].map((label) => {
          const [row, description] = [...label.querySelectorAll(':scope > span')];
          const [value, level] = [...(row?.children ?? [])];
          return {
            value: label.querySelector('input')?.value,
            level: level?.textContent.trim(),
            description: description?.textContent.trim(),
          };
        }),
      };
    });
    assert.equal(
      budgetCopy.heading,
      'Project Budget (USD) - Festive Offer (optional)',
      'budget heading uses the exact festive-offer wording',
    );
    assert.equal(
      budgetCopy.help,
      'Choose the project budget range that fits best, or select Undecided for help with scoping.',
      'the explanatory sentence remains unchanged',
    );
    assert.deepEqual(
      budgetCopy.bands,
      expectedBudgetBands,
      'budget options and descriptions remain unchanged',
    );
    assert.match(
      await page.locator('.svc-promo-current').innerText(),
      /\$100–\$10,000\+ USD/,
      'the unselected form shows the existing overall selling range',
    );
    assert.match(
      await page.locator('.svc-promo-standard').innerText(),
      /\$200–\$20,000\+ USD/,
      'the unselected form shows the doubled overall standard range',
    );
    assert.equal(await page.locator('.svc-promo-price del').count(), 1);
    assert.equal(await page.locator('.svc-promo-current strong').count(), 1);
    await page.locator('form').getByRole('link', { name: 'Privacy Policy' }).waitFor();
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
    await page.locator('[name=budget][value="$500–$999"]').check({ force: true });
    assert.equal(
      await page.locator('[name=budget][value="$500–$999"]').isChecked(),
      true,
      'the customer can choose a project budget',
    );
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
    await page.getByText('We could not send your enquiry just now.').waitFor();
    assert.equal(submissions, 1);
    assert.equal(await page.locator('[name=name]').inputValue(), 'Synthetic Tester');
    mode = 'success';
    await page.getByRole('button', { name: 'Request a Quote' }).click();
    await page.waitForURL('**/contact/thank-you/**', { timeout: 30000 });
    assert.equal(submissions, 2);
    assert.equal(submissionPayloads[1]?.service, 'Web Development');
    assert.equal(submissionPayloads[1]?.budget, '$500–$999');
    const submittedAttribution = submissionPayloads[1]?.attribution;
    assert.equal(submittedAttribution?.source, 'browser_qa');
    assert.equal(submittedAttribution?.medium, 'local_test');
    assert.equal(submittedAttribution?.campaign, 'pricing_cleanup');
    assert.equal(submittedAttribution?.content, 'service_bands');
    assert.equal(submittedAttribution?.term, 'indicative_usd');
    assert.match(submittedAttribution?.landing ?? '', /^\/contact/);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(base + '/contact?service=ai', { waitUntil: 'domcontentloaded' });
    const mobile = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      submitVisible: Boolean(
        document.querySelector('form button[type="submit"]')?.getBoundingClientRect().width,
      ),
      privacyVisible: Boolean(
        document.querySelector('form a[href="/privacy-policy"]')?.getBoundingClientRect().width,
      ),
      currentPrice: document.querySelector('.svc-promo-current')?.textContent?.trim(),
      standardPrice: document.querySelector('.svc-promo-standard')?.textContent?.trim(),
    }));
    assert.ok(mobile.overflow <= 1, `mobile contact page overflow: ${mobile.overflow}px`);
    assert.equal(mobile.submitVisible, true, 'mobile quote submit button is visible');
    assert.equal(mobile.privacyVisible, true, 'mobile privacy notice is visible');
    assert.match(mobile.currentPrice, /\$500–\$10,000\+ USD/);
    assert.match(mobile.standardPrice, /\$1,000–\$20,000\+ USD/);
    console.log(
      `PASS Chromium ${browser.version()}: price updates, budget choice, UTM attribution, validation, honeypot, mocked submission outcomes, privacy notice and 390px mobile layout`,
    );
  } finally {
    await browser.close();
  }
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
