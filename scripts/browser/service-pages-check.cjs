/** Local browser acceptance checks for service landing pages and analytics consent. */
const assert = require('node:assert/strict');
const { createLauncher } = require('./launch.cjs');
const modules = process.env.BROWSER_MODULES;
const base = process.env.LOCAL_BASE_URL || 'http://127.0.0.1:3210';
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(base)) throw new Error('local target required');

const services = [
  ['software', 'Software Development'],
  ['web', 'Web Development'],
  ['ai', 'AI Integration'],
  ['automation', 'API Engineering & Automation'],
  ['design', 'Graphics & Digital Design'],
  ['writing', 'Writing & Documentation'],
  ['training', 'Technology Training'],
];
const viewports = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'mobile', width: 390, height: 844 },
];
const expectedHeadlines = {
  software: 'Bring scattered records into a workflow your team can follow.',
  web: 'Help visitors understand your offer and choose a clear next step.',
  ai: 'Test an AI workflow with human review before scaling.',
  automation: 'Connect business tools with visible handoffs and failure paths.',
  design: 'Give campaign assets a consistent visual direction.',
  writing: 'Turn source material into clear writing readers can use.',
  training: 'Build a practical tech skill by completing a real task.',
};
const expectedEvidencePaths = {
  software: ['/projects/klc-5.webp', '/projects/contacts-1.webp'],
  web: ['/projects/fleet-web-dashboard.webp'],
  ai: ['/projects/resumerank.webp'],
  automation: [],
  design: ['/graphics/tech-that-gets-you.png'],
  writing: [],
  training: [],
};
const serviceSpecificFaqs = {
  software: /desktop app or a browser-based system/i,
  web: /platform, hosting and technical SEO/i,
  ai: /which model or provider.*privacy/i,
  automation: /what happens when an API is unavailable or rate-limited/i,
  design: /editable source files and print-ready exports/i,
  writing: /keep technical writing accurate/i,
  training: /setup.*remote technical training/i,
};

async function scrollIntoViewInstant(locator) {
  await locator.evaluate((element) =>
    element.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' }),
  );
}

(async () => {
  const { launch } = createLauncher(modules);
  const browser = await launch();
  const context = await browser.newContext({
    viewport: viewports[0],
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  const analyticsEvents = [];
  await context.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== base) return route.abort();
    if (request.method() !== 'GET' && request.method() !== 'HEAD') {
      if (url.pathname === '/api/analytics/collect') {
        try {
          analyticsEvents.push(JSON.parse(request.postData() || '{}'));
        } catch {
          analyticsEvents.push({ parseError: true });
        }
      }
      return route.fulfill({ status: 204, body: '' });
    }
    return route.continue();
  });

  try {
    await page.goto(
      `${base}/services/software?utm_source=service_qa&utm_medium=local&utm_campaign=consent_check`,
      { waitUntil: 'domcontentloaded' },
    );
    await page.getByRole('heading', { name: 'Optional analytics' }).waitFor();
    await page.waitForTimeout(500);
    const beforeChoice = await page.evaluate(() => ({
      consent: localStorage.getItem('kerifem-analytics-consent-v1'),
      session: sessionStorage.getItem('kerifem-analytics-session-v1'),
      visitor: localStorage.getItem('kerifem-analytics-visitor-v1'),
      attribution: sessionStorage.getItem('kerifem-attribution-v1'),
    }));
    assert.equal(
      analyticsEvents.length,
      0,
      'no analytics request is sent before an explicit choice',
    );
    assert.deepEqual(beforeChoice, {
      consent: null,
      session: null,
      visitor: null,
      attribution: null,
    });

    await page.getByRole('button', { name: 'Decline optional analytics' }).click();
    assert.equal(
      await page.evaluate(() => localStorage.getItem('kerifem-analytics-consent-v1')),
      'declined',
      'decline choice is retained',
    );
    await page.waitForTimeout(350);
    assert.equal(analyticsEvents.length, 0, 'declining keeps analytics disabled');

    await page.getByRole('button', { name: 'Privacy settings' }).click();
    await page.getByRole('button', { name: 'Allow optional analytics' }).click();
    await page.waitForFunction(() => window.sessionStorage.getItem('kerifem-attribution-v1'));
    await page.waitForTimeout(400);
    assert.equal(
      await page.evaluate(() => localStorage.getItem('kerifem-analytics-consent-v1')),
      'accepted',
      'allow choice is retained',
    );
    assert.ok(
      analyticsEvents.some(
        (event) =>
          event.event === 'pageview' &&
          event.path === '/services/software' &&
          event.service === 'software',
      ),
      'first-party pageview is sent after opt-in and carries the service slug',
    );
    const acceptedAttribution = await page.evaluate(() =>
      JSON.parse(sessionStorage.getItem('kerifem-attribution-v1') || '{}'),
    );
    assert.equal(acceptedAttribution.source, 'service_qa');

    await page.getByRole('button', { name: 'Privacy settings' }).click();
    await page.getByRole('button', { name: 'Decline optional analytics' }).click();
    const afterWithdrawal = await page.evaluate(() => ({
      consent: localStorage.getItem('kerifem-analytics-consent-v1'),
      session: sessionStorage.getItem('kerifem-analytics-session-v1'),
      visitor: localStorage.getItem('kerifem-analytics-visitor-v1'),
      scroll: sessionStorage.getItem('kerifem-analytics-scroll-v1'),
      attribution: sessionStorage.getItem('kerifem-attribution-v1'),
    }));
    assert.deepEqual(afterWithdrawal, {
      consent: 'declined',
      session: null,
      visitor: null,
      scroll: null,
      attribution: null,
    });
    const eventCountAfterWithdrawal = analyticsEvents.length;
    await page.waitForTimeout(1100);
    assert.equal(
      analyticsEvents.length,
      eventCountAfterWithdrawal,
      'withdrawal stops further events',
    );

    await page.goto(`${base}/contact?service=ai`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(
      () => document.querySelector('[name=service]')?.value === 'AI Integration',
      null,
      { timeout: 10000 },
    );
    assert.equal(
      await page.locator('[name=service]').inputValue(),
      'AI Integration',
      'declining analytics does not block the enquiry form or service preselection',
    );
    assert.equal(analyticsEvents.length, eventCountAfterWithdrawal);

    await page.getByRole('button', { name: 'Privacy settings' }).click();
    await page.getByRole('button', { name: 'Allow optional analytics' }).click();
    await page.waitForTimeout(250);

    for (const [slug, label] of services) {
      const route = `/services/${slug}`;
      let acceptanceFacts;
      for (const viewport of viewports) {
        await page.setViewportSize({ width: viewport.width, height: viewport.height });
        await page.goto(base + route, { waitUntil: 'domcontentloaded' });
        await page.locator('h1').waitFor();
        const evidenceImages = page.locator('.svc-evidence-image img');
        for (let imageIndex = 0; imageIndex < (await evidenceImages.count()); imageIndex++) {
          await scrollIntoViewInstant(evidenceImages.nth(imageIndex));
          await page.waitForFunction(
            (index) => {
              const image = document.querySelectorAll('.svc-evidence-image img')[index];
              return Boolean(image?.complete && image.naturalWidth > 0);
            },
            imageIndex,
            { timeout: 30000 },
          );
        }
        await page.evaluate(() => window.scrollTo(0, 0));

        const pageFacts = await page.evaluate(() => {
          const heading = document.querySelector('h1');
          const heroCta = document.querySelector('.svc-hero-actions a.kv-button');
          const secondaryCta = document.querySelector('.svc-secondary-cta');
          const deliverablesSection = document.querySelector('#deliverables')?.closest('section');
          const processSection = document.querySelector('#service-process')?.closest('section');
          const timelineSection = document.querySelector('#service-timeline')?.closest('section');
          const evidenceCards = [...document.querySelectorAll('.svc-evidence-card')].map((card) => {
            const image = card.querySelector('.svc-evidence-image img');
            let imagePath = '';
            if (image) {
              try {
                const resolved = new URL(image.currentSrc || image.src, location.href);
                imagePath = resolved.searchParams.get('url') || resolved.pathname;
              } catch {}
            }
            return {
              title: card.querySelector('.svc-evidence-content h3')?.textContent?.trim() ?? '',
              note:
                card.querySelector('.svc-evidence-content > p:last-of-type')?.textContent?.trim() ??
                '',
              caption: card.querySelector('.svc-evidence-caption')?.textContent?.trim() ?? '',
              href: card.querySelector('.svc-evidence-content h3 a')?.getAttribute('href') ?? '',
              imagePath,
              alt: image?.alt ?? '',
              loaded: Boolean(image?.complete && image.naturalWidth > 0),
              width: image?.naturalWidth ?? 0,
            };
          });
          const canonical = document.querySelector('link[rel="canonical"]')?.href ?? null;
          const description = document.querySelector('meta[name="description"]')?.content ?? '';
          const metaTitle = document.title;
          const serviceData = [...document.querySelectorAll('script[type="application/ld+json"]')]
            .map((script) => {
              try {
                return JSON.parse(script.textContent || 'null');
              } catch {
                return null;
              }
            })
            .find((data) => data?.['@type'] === 'Service');
          const faqData = [...document.querySelectorAll('script[type="application/ld+json"]')]
            .map((script) => {
              try {
                return JSON.parse(script.textContent || 'null');
              } catch {
                return null;
              }
            })
            .find((data) => data?.['@type'] === 'FAQPage');
          const ctaRect = heroCta?.getBoundingClientRect();
          return {
            heading: heading?.textContent?.trim() ?? '',
            primaryCtaText: heroCta?.textContent?.trim() ?? '',
            ctaHref: heroCta?.getAttribute('href') ?? '',
            ctaBottom: ctaRect?.bottom ?? Number.POSITIVE_INFINITY,
            viewportHeight: window.innerHeight,
            overflow: document.documentElement.scrollWidth - window.innerWidth,
            audience: document.querySelector('.svc-hero-audience')?.textContent?.trim() ?? '',
            offer: document.querySelector('.svc-hero-copy')?.textContent?.trim() ?? '',
            secondaryCtaText: secondaryCta?.textContent?.trim() ?? '',
            secondaryCtaHref: secondaryCta?.getAttribute('href') ?? '',
            deliverables: [
              ...(deliverablesSection?.querySelector('article ul')?.querySelectorAll('li') ?? []),
            ].map((item) => item.textContent?.trim() ?? ''),
            processStages: [...(processSection?.querySelectorAll('ol > li') ?? [])].map((item) => ({
              title: item.querySelector('h3')?.textContent?.trim() ?? '',
              description: item.querySelector('p:last-of-type')?.textContent?.trim() ?? '',
            })),
            timelineRange:
              timelineSection?.querySelector('.svc-timeline-range')?.textContent?.trim() ?? '',
            timelineContext:
              timelineSection
                ?.querySelector('.svc-timeline-card > p:last-child')
                ?.textContent?.trim() ?? '',
            faqHeadings: [...document.querySelectorAll('.svc-faq summary')].map((item) =>
              item.textContent.trim(),
            ),
            faqAnswers: [...document.querySelectorAll('.svc-faq > p')].map((item) =>
              item.textContent.trim(),
            ),
            finalCtaHref:
              document.querySelector('.kv-split a.kv-button')?.getAttribute('href') ?? '',
            conceptCaption:
              document.querySelector('.svc-hero-visual figcaption')?.textContent?.trim() ?? '',
            hasConceptualSvg: Boolean(
              document.querySelector('.svc-hero-visual .svc-motif-panel svg'),
            ),
            evidenceCards,
            canonical,
            description,
            metaTitle,
            serviceData,
            faqData,
          };
        });
        acceptanceFacts = pageFacts;

        assert.equal(
          pageFacts.heading,
          expectedHeadlines[slug],
          `${route} renders its specific problem-focused H1`,
        );
        assert.ok(pageFacts.audience.length > 30, `${route} renders its target audience`);
        assert.ok(pageFacts.offer.length > 40, `${route} renders a clear service offer`);
        assert.equal(
          pageFacts.ctaHref,
          `/contact?service=${slug}`,
          `${route} primary CTA points to a service-prefilled contact form`,
        );
        assert.ok(pageFacts.primaryCtaText.length > 8, `${route} primary CTA has a clear label`);
        assert.equal(
          pageFacts.secondaryCtaHref,
          '#service-process',
          `${route} secondary CTA targets the actual process section`,
        );
        assert.match(pageFacts.secondaryCtaText, /See how we work/i);
        assert.equal(
          pageFacts.finalCtaHref,
          `/contact?service=${slug}`,
          `${route} final quote CTA keeps its service context`,
        );
        assert.ok(
          pageFacts.ctaBottom <= pageFacts.viewportHeight,
          `${route} primary CTA fits above the ${viewport.name} fold`,
        );
        assert.ok(
          pageFacts.overflow <= 1,
          `${route} has no horizontal overflow at ${viewport.width}px`,
        );
        assert.equal(
          pageFacts.deliverables.length,
          5,
          `${route} renders five specific scoped deliverables`,
        );
        assert.ok(pageFacts.deliverables.every((item) => item.length > 20));
        assert.equal(pageFacts.processStages.length, 5, `${route} renders five engagement stages`);
        assert.equal(
          new Set(pageFacts.processStages.map(({ title }) => title)).size,
          5,
          `${route} engagement stages have distinct titles`,
        );
        assert.ok(
          pageFacts.processStages.every(
            ({ title, description }) => title && description.length > 35,
          ),
        );
        assert.match(pageFacts.timelineRange, /^Planning guide:/);
        assert.ok(pageFacts.timelineContext.length > 70);
        assert.equal(pageFacts.faqHeadings.length, 8, `${route} renders eight FAQ questions`);
        assert.equal(pageFacts.faqAnswers.length, 8, `${route} renders eight FAQ answers`);
        assert.ok(pageFacts.faqHeadings.every((question) => question.length > 18));
        assert.ok(pageFacts.faqAnswers.every((answer) => answer.length > 70));
        const specificFaqIndex = pageFacts.faqHeadings.findIndex((question) =>
          serviceSpecificFaqs[slug].test(question),
        );
        assert.notEqual(
          specificFaqIndex,
          -1,
          `${route} renders a question specific to its service`,
        );
        assert.match(
          pageFacts.conceptCaption,
          /Conceptual service illustration.*not a client screenshot, delivered result or performance claim/i,
        );
        assert.equal(pageFacts.hasConceptualSvg, true, `${route} renders its service motif SVG`);
        assert.deepEqual(
          pageFacts.evidenceCards.map(({ imagePath }) => imagePath),
          expectedEvidencePaths[slug],
          `${route} renders only its registered, relevant evidence assets`,
        );
        assert.ok(
          pageFacts.evidenceCards.every(
            (item) =>
              item.title &&
              item.note.length > 40 &&
              item.caption &&
              item.href.startsWith('/portfolio') &&
              item.alt &&
              item.loaded &&
              item.width > 0,
          ),
          `${route} visible evidence is labelled, linked, descriptive and loaded`,
        );
        if (slug === 'web') {
          assert.match(pageFacts.evidenceCards[0].caption, /static repository capture/i);
          assert.match(pageFacts.evidenceCards[0].caption, /deployment not verified/i);
          assert.match(
            pageFacts.evidenceCards[0].note,
            /Java Desktop Edition captures are separate/i,
          );
        }
        if (slug === 'ai')
          assert.match(pageFacts.evidenceCards[0].caption, /human review required/i);
        if (['automation', 'writing', 'training'].includes(slug)) {
          assert.equal(pageFacts.evidenceCards.length, 0);
          assert.match(pageFacts.conceptCaption, /not a client screenshot/i);
        }
        assert.ok(pageFacts.canonical, `${route} has a canonical URL`);
        assert.equal(new URL(pageFacts.canonical).pathname, route);
        assert.ok(pageFacts.description.length > 40, `${route} has a meta description`);
        const titleKeywords = {
          software: 'software',
          web: 'web',
          ai: 'artificial intelligence',
          automation: 'api',
          design: 'graphics',
          writing: 'writing',
          training: 'technology',
        };
        assert.ok(
          pageFacts.metaTitle.toLowerCase().includes(titleKeywords[slug]),
          `${route} title metadata includes the service topic`,
        );
        assert.equal(
          pageFacts.serviceData?.serviceType,
          label,
          `${route} Service structured data matches the service`,
        );
        assert.equal(
          pageFacts.faqData?.mainEntity?.length,
          8,
          `${route} FAQ structured data matches visible FAQs`,
        );

        assert.equal(await page.locator('h1').isVisible(), true, `${route} H1 is visible`);
        assert.equal(
          await page.locator('.svc-hero-copy').isVisible(),
          true,
          `${route} hero offer is visible`,
        );
        assert.equal(
          await page.locator('.svc-hero-actions .kv-button').isVisible(),
          true,
          `${route} primary hero CTA is visible`,
        );
        assert.equal(
          await page.locator('.svc-secondary-cta').isVisible(),
          true,
          `${route} secondary hero CTA is visible`,
        );
        const visibleSections = [
          ['deliverables', 'section[aria-labelledby="deliverables"]'],
          ['engagement stages', 'section[aria-labelledby="service-process"]'],
          ['indicative timeline', 'section[aria-labelledby="service-timeline"]'],
          ['service FAQs', 'section[aria-labelledby="service-faq"]'],
        ];
        if (pageFacts.evidenceCards.length) {
          visibleSections.push(['portfolio evidence', 'section[aria-labelledby="evidence"]']);
        }
        for (const [labelText, selector] of visibleSections) {
          const section = page.locator(selector);
          await scrollIntoViewInstant(section);
          assert.equal(await section.isVisible(), true, `${route} ${labelText} section is visible`);
        }
        for (
          let evidenceIndex = 0;
          evidenceIndex < pageFacts.evidenceCards.length;
          evidenceIndex++
        ) {
          const evidenceCard = page.locator('.svc-evidence-card').nth(evidenceIndex);
          await scrollIntoViewInstant(evidenceCard);
          const evidenceVisible = await evidenceCard.evaluate((card) => {
            const image = card.querySelector('img');
            const caption = card.querySelector('.svc-evidence-caption');
            const hasBox = (element) => {
              const rect = element?.getBoundingClientRect();
              return Boolean(rect && rect.width > 0 && rect.height > 0);
            };
            return {
              imageVisible: Boolean(
                image &&
                image.complete &&
                image.naturalWidth > 0 &&
                getComputedStyle(image).visibility !== 'hidden' &&
                hasBox(image),
              ),
              captionVisible: Boolean(
                caption && getComputedStyle(caption).visibility !== 'hidden' && hasBox(caption),
              ),
            };
          });
          assert.equal(
            evidenceVisible.imageVisible,
            true,
            `${route} displayed portfolio image is visible`,
          );
          assert.equal(
            evidenceVisible.captionVisible,
            true,
            `${route} portfolio attribution caption is visible`,
          );
        }
        await scrollIntoViewInstant(page.locator('.svc-hero-visual'));
        assert.equal(
          await page.locator('.svc-hero-visual figcaption').isVisible(),
          true,
          `${route} labelled conceptual illustration is visible`,
        );
        const specificFaqItem = page.locator('.svc-faq').nth(specificFaqIndex);
        await scrollIntoViewInstant(specificFaqItem);
        await specificFaqItem.locator('summary').click();
        const specificFaqState = await specificFaqItem.evaluate((details) => {
          const answer = details.querySelector('p');
          const style = answer ? getComputedStyle(answer) : null;
          const rect = answer?.getBoundingClientRect();
          return {
            open: details.open,
            answerVisible: Boolean(
              answer &&
              style &&
              style.display !== 'none' &&
              style.visibility !== 'hidden' &&
              rect &&
              rect.width > 0 &&
              rect.height > 0,
            ),
            answer: answer?.textContent?.trim() ?? '',
          };
        });
        assert.equal(specificFaqState.open, true, `${route} service-specific FAQ opens`);
        assert.equal(specificFaqState.answerVisible, true, `${route} FAQ answer is visible`);
        assert.ok(specificFaqState.answer.length > 70);
        await page.evaluate(() => window.scrollTo(0, 0));

        if (viewport.name === 'desktop') {
          await page.locator('.svc-secondary-cta').click();
          await page.waitForFunction(() => window.location.hash === '#service-process');
          const processTargetVisible = await page
            .locator('#service-process')
            .evaluate((element) => {
              const rect = element.getBoundingClientRect();
              return rect.top >= 0 && rect.top < window.innerHeight && rect.bottom > 0;
            });
          assert.equal(processTargetVisible, true, `${route} secondary CTA scrolls to its process`);
          await page.evaluate(() => window.scrollTo(0, 0));
        }

        if (viewport.name === 'mobile') {
          await page.locator('.svc-hero-actions a.kv-button').click();
          await page.waitForURL(`**/contact?service=${slug}`);
          await page.waitForFunction(
            (expected) => document.querySelector('[name=service]')?.value === expected,
            label,
            { timeout: 10000 },
          );
          assert.equal(
            await page.locator('[name=service]').inputValue(),
            label,
            `${route} CTA opens a real contact form preselected for ${label}`,
          );
          await page.locator('[name=name]').focus();
          await page.waitForTimeout(180);
          assert.ok(
            analyticsEvents.some(
              (event) =>
                event.event === 'form_start' && event.service === slug && event.path === '/contact',
            ),
            `${route} contact form start is attributed to ${slug} after opt-in`,
          );
        }
      }
      const visualSummary = acceptanceFacts.evidenceCards.length
        ? acceptanceFacts.evidenceCards
            .map(({ title, imagePath, caption }) => `${title} (${imagePath}; ${caption})`)
            .join(' | ')
        : 'labelled conceptual SVG; no verified public sample';
      const specificFaq = acceptanceFacts.faqHeadings.find((question) =>
        serviceSpecificFaqs[slug].test(question),
      );
      console.log(
        `MATRIX ${route} | H1: ${acceptanceFacts.heading} | offer: ${acceptanceFacts.offer} | visual: ${visualSummary} | deliverables (${acceptanceFacts.deliverables.length}): ${acceptanceFacts.deliverables.join('; ')} | stages: ${acceptanceFacts.processStages.map(({ title }) => title).join(' → ')} | ${acceptanceFacts.timelineRange} | FAQs: ${acceptanceFacts.faqHeadings.length}, service-specific: ${specificFaq} (answer opened and visible) | primary: ${acceptanceFacts.primaryCtaText} → ${acceptanceFacts.ctaHref} | secondary: ${acceptanceFacts.secondaryCtaText} → ${acceptanceFacts.secondaryCtaHref}`,
      );
      console.log(`PASS ${route}: rendered desktop/tablet/mobile content and interactions`);
    }

    console.log(
      `PASS Chromium ${browser.version()}: consent opt-in/decline/withdrawal, analytics gating, UTM storage, and seven service-page journeys`,
    );
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
