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
  const analyticsEvents = [];
  const googleTagRequests = [];
  let submissions = 0,
    mode = 'success';
  await context.route('**/*', async (route) => {
    const request = route.request(),
      url = new URL(request.url());
    if (
      url.hostname === 'www.googletagmanager.com' &&
      (url.pathname === '/gtm.js' || url.pathname === '/gtag/js')
    ) {
      googleTagRequests.push(url.href);
    }
    if (url.origin !== base) return route.abort();
    if (request.method() !== 'GET' && request.method() !== 'HEAD') {
      if (url.pathname === '/api/analytics/collect') {
        try {
          analyticsEvents.push(JSON.parse(request.postData() || '{}'));
        } catch {
          analyticsEvents.push({ parseError: true });
        }
        return route.fulfill({ status: 204, body: '' });
      }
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
  // Wait until a *new* pageview has been recorded by the intercepting route handler.
  // The beacon request is dispatched asynchronously (sendBeacon), and the route
  // handler records it on interception — waiting on the request alone races with
  // that recording under slower SPA navigations (e.g. force-dynamic routes).
  // `since` snapshots the events already seen so each wait resolves on a fresh event.
  const waitForPageview = (path, since = 0) =>
    new Promise((resolve, reject) => {
      const start = Date.now();
      const tick = () => {
        if (
          analyticsEvents
            .slice(since)
            .some((event) => event.event === 'pageview' && event.path === path)
        ) {
          resolve();
          return;
        }
        if (Date.now() - start > 10000) {
          reject(new Error(`Timed out waiting for a pageview event for ${path}`));
          return;
        }
        setTimeout(tick, 25);
      };
      tick();
    });
  async function fill(serviceLabel = 'Web Development', expectedRange = '$250–$4,999+') {
    await page.locator('[name=country]').fill('Testland');
    await page.locator('[name=timeline]').selectOption({ label: 'Flexible' });
    await page.locator('[name=name]').fill('Synthetic Tester');
    await page.locator('[name=email]').fill('test@example.invalid');
    await page.locator('[name=phone]').fill('+2348000000000');
    await page.locator('[name=service]').selectOption({ label: serviceLabel });
    await page.waitForFunction(
      (range) => document.querySelector('.svc-price-band-amount')?.textContent?.includes(range),
      expectedRange,
    );
    assert.match(
      await page.locator('.svc-price-band-label').innerText(),
      /Indicative USD planning band/i,
      'selected service price is labelled as an indicative planning band',
    );
    assert.ok(
      (await page.locator('.svc-price-band-amount').innerText()).includes(`${expectedRange} USD`),
      'service selection updates the displayed planning band',
    );
    assert.equal(await page.locator('.svc-price-band del, .svc-price-band s').count(), 0);
    assert.doesNotMatch(await page.locator('.svc-price-band').innerText(), /festive|50\s*%\s*off/i);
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
    const preConsent = await page.evaluate(() => ({
      session: sessionStorage.getItem('kerifem-analytics-session-v1'),
      visitor: localStorage.getItem('kerifem-analytics-visitor-v1'),
      attribution: sessionStorage.getItem('kerifem-attribution-v1'),
      gtmScriptCount: document.querySelectorAll('script[src*="googletagmanager.com/gtm.js"]')
        .length,
      hasDataLayer: Array.isArray(window.dataLayer),
    }));
    assert.deepEqual(
      preConsent,
      { session: null, visitor: null, attribution: null, gtmScriptCount: 0, hasDataLayer: false },
      'no analytics identifiers, attribution, or Google tag manager state is created before opt-in',
    );
    assert.equal(analyticsEvents.length, 0, 'no analytics request is sent before opt-in');
    assert.equal(googleTagRequests.length, 0, 'no Google tag script request is sent before opt-in');
    const initialContactPageview = waitForPageview('/contact');
    await page.getByRole('button', { name: 'Allow optional analytics' }).click();
    await initialContactPageview;
    assert.equal(
      analyticsEvents.filter((event) => event.event === 'pageview' && event.path === '/contact')
        .length,
      1,
      'acceptance sends exactly one first-party pageview for the current route',
    );
    await page.waitForFunction(() => window.sessionStorage.getItem('kerifem-attribution-v1'));
    const firstTouch = await page.evaluate(() =>
      JSON.parse(sessionStorage.getItem('kerifem-attribution-v1')),
    );
    assert.equal(firstTouch.landing, '/contact', 'first-touch landing stores only the pathname');
    assert.equal(firstTouch.source, 'browser_qa');
    assert.equal(firstTouch.campaign, 'pricing_cleanup');
    const firstPageview = analyticsEvents.find(
      (event) => event.event === 'pageview' && event.path === '/contact',
    );
    assert.equal(firstPageview?.utmSource, 'browser_qa');
    assert.equal(firstPageview?.utmCampaign, 'pricing_cleanup');
    assert.equal(firstPageview?.utmContent, 'service_bands');
    const previewTagState = await page.evaluate(() => ({
      gtmScriptCount: document.querySelectorAll('script[src*="googletagmanager.com/gtm.js"]')
        .length,
      hasDataLayer: Array.isArray(window.dataLayer),
    }));
    assert.deepEqual(
      previewTagState,
      { gtmScriptCount: 0, hasDataLayer: false },
      'preview/local consent does not load or initialize the production GTM container',
    );
    assert.equal(googleTagRequests.length, 0, 'no GTM or direct gtag.js request leaves preview');
    const servicesPageview = waitForPageview('/services', analyticsEvents.length);
    await page.locator('header .kv-desktop-nav a[href="/services"]').click();
    await servicesPageview;
    assert.equal(new URL(page.url()).pathname, '/services');
    assert.equal(
      analyticsEvents.filter((event) => event.event === 'pageview' && event.path === '/services')
        .length,
      1,
      'SPA navigation emits exactly one first-party pageview for the new allowlisted path',
    );
    const returnContactPageview = waitForPageview('/contact', analyticsEvents.length);
    await page.locator('header .kv-desktop-nav a[href="/contact"]').click();
    await returnContactPageview;
    assert.equal(new URL(page.url()).pathname, '/contact');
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
      'Project Budget (USD) (optional)',
      'budget heading uses neutral project-budget wording',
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
      await page.locator('.svc-price-band-label').innerText(),
      /Indicative USD planning band/i,
      'the unselected form labels its overall price as an indicative band',
    );
    assert.match(
      await page.locator('.svc-price-band-amount').innerText(),
      /\$100–\$10,000\+ USD/,
      'the unselected form shows the existing overall planning band',
    );
    assert.equal(await page.locator('.svc-price-band del, .svc-price-band s').count(), 0);
    assert.doesNotMatch(await page.locator('.svc-price-band').innerText(), /festive|50\s*%\s*off/i);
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
    await page.waitForTimeout(100);
    assert.equal(submissions, 2);
    assert.equal(
      analyticsEvents.some((event) => event.path?.startsWith('/contact/thank-you')),
      false,
      'budget-coded quote receipt paths never emit first-party analytics events',
    );
    assert.equal(submissionPayloads[1]?.service, 'Web Development');
    assert.equal(submissionPayloads[1]?.budget, '$500–$999');
    const submittedAttribution = submissionPayloads[1]?.attribution;
    assert.equal(submittedAttribution?.source, 'browser_qa');
    assert.equal(submittedAttribution?.medium, 'local_test');
    assert.equal(submittedAttribution?.campaign, 'pricing_cleanup');
    assert.equal(submittedAttribution?.content, 'service_bands');
    assert.equal(submittedAttribution?.term, 'indicative_usd');
    assert.match(submittedAttribution?.landing ?? '', /^\/contact/);
    assert.ok(
      analyticsEvents.some(
        (event) => event.event === 'form_start' && event.path === '/contact' && !event.service,
      ),
      'form_start records no service when the visitor begins before choosing one',
    );
    assert.ok(
      analyticsEvents.some(
        (event) =>
          event.event === 'form_submit' && event.path === '/contact' && event.service === 'web',
      ),
      'successful form_submit records the service selected in the submitted values',
    );
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(
      base +
        '/contact?service=ai&utm_source=declined_qa&utm_medium=local_test&utm_campaign=no_optional_tracking',
      { waitUntil: 'domcontentloaded' },
    );
    const mobile = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      submitVisible: Boolean(
        document.querySelector('form button[type="submit"]')?.getBoundingClientRect().width,
      ),
      privacyVisible: Boolean(
        document.querySelector('form a[href="/privacy-policy"]')?.getBoundingClientRect().width,
      ),
      priceLabel: document.querySelector('.svc-price-band-label')?.textContent?.trim(),
      priceBand: document.querySelector('.svc-price-band-amount')?.textContent?.trim(),
      hasComparison: Boolean(document.querySelector('.svc-price-band del, .svc-price-band s')),
      hasDiscountClaim: /festive|50\s*%\s*off/i.test(
        document.querySelector('.svc-price-band')?.textContent ?? '',
      ),
    }));
    assert.ok(mobile.overflow <= 1, `mobile contact page overflow: ${mobile.overflow}px`);
    assert.equal(mobile.submitVisible, true, 'mobile quote submit button is visible');
    assert.equal(mobile.privacyVisible, true, 'mobile privacy notice is visible');
    assert.equal(mobile.priceLabel, 'Indicative USD planning band');
    assert.match(mobile.priceBand, /\$500–\$10,000\+ USD/);
    assert.equal(mobile.hasComparison, false);
    assert.equal(mobile.hasDiscountClaim, false);
    await page.evaluate(() => {
      localStorage.setItem('kerifem-analytics-scroll-v1', 'synthetic-local');
      sessionStorage.setItem('kerifem-analytics-scroll-v1', 'synthetic-session');
    });
    await page.getByRole('button', { name: 'Privacy settings' }).click();
    await page.getByRole('button', { name: 'Decline optional analytics' }).click();
    const declinedState = await page.evaluate(() => ({
      consent: localStorage.getItem('kerifem-analytics-consent-v1'),
      attribution: sessionStorage.getItem('kerifem-attribution-v1'),
      session: sessionStorage.getItem('kerifem-analytics-session-v1'),
      visitor: localStorage.getItem('kerifem-analytics-visitor-v1'),
      scrollSession: sessionStorage.getItem('kerifem-analytics-scroll-v1'),
      scrollLocal: localStorage.getItem('kerifem-analytics-scroll-v1'),
    }));
    assert.deepEqual(declinedState, {
      consent: 'declined',
      attribution: null,
      session: null,
      visitor: null,
      scrollSession: null,
      scrollLocal: null,
    });
    const eventsAfterDecline = analyticsEvents.length;
    await fill('AI Integration', '$500–$10,000+');
    await page.getByRole('button', { name: 'Request a Quote' }).click();
    await page.waitForURL('**/contact/thank-you/**', { timeout: 30000 });
    assert.equal(
      submissions,
      3,
      'the essential enquiry form still submits after analytics is declined',
    );
    assert.equal(submissionPayloads[2]?.service, 'AI Integration');
    assert.equal(submissionPayloads[2]?.attribution, undefined);
    assert.equal(
      analyticsEvents.length,
      eventsAfterDecline,
      'declined submission emits no analytics',
    );
    assert.equal(
      googleTagRequests.length,
      0,
      'declined consent never loads or contacts Google tags',
    );
    console.log(
      `PASS Chromium ${browser.version()}: selected-service form_start/form_submit attribution, UTM submission, decline cleanup, analytics gating, essential form success without tracking, validation, honeypot, mocked failure, and 390px mobile layout`,
    );
  } finally {
    await browser.close();
  }
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
