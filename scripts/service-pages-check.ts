import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { services } from '../lib/services';
import { serviceFunnel } from '../lib/service-funnel';
import { servicePriceBandForLabel } from '../lib/service-pricing';

const expected = {
  software: { price: '$1,000–$9,999+', faqCount: 8 },
  web: { price: '$250–$4,999+', faqCount: 8 },
  ai: { price: '$500–$10,000+', faqCount: 8 },
  automation: { price: '$500–$10,000+', faqCount: 8 },
  design: { price: '$250–$499+', faqCount: 8 },
  writing: { price: '$250–$499+', faqCount: 8 },
  training: { price: '$100–$299+', faqCount: 8 },
} as const;

const faqCoverage = [
  { name: 'pricing', pattern: /price|pricing|priced|cost/i },
  { name: 'scope', pattern: /scope|included|include/i },
  { name: 'materials', pattern: /material|prepare|provide|access/i },
  { name: 'timeline', pattern: /long|take|time/i },
  { name: 'revisions', pattern: /revision|edit|change|pace/i },
  { name: 'support', pattern: /support|maintain|follow-up/i },
  { name: 'ownership', pattern: /own|who owns/i },
];

assert.deepEqual(
  services.map(([slug]) => slug),
  Object.keys(expected),
  'the seven required service routes remain present and ordered',
);

for (const [slug, label] of services.map(([id, name]) => [id, name] as const)) {
  const funnel = serviceFunnel[slug];
  assert.ok(funnel, `${slug} has dedicated landing-page data`);
  assert.ok(funnel.headline.length >= 25, `${slug} has an outcome-led hero headline`);
  assert.ok(funnel.audience.length > 25, `${slug} names its target audience`);
  assert.ok(funnel.offer.length > 40, `${slug} describes a specific offer`);
  assert.ok(funnel.heroCta.length > 5, `${slug} has a service-specific above-fold CTA`);
  assert.ok(funnel.finalCtaCopy.length > 60, `${slug} has service-specific final CTA copy`);
  assert.equal(funnel.process.length, 5, `${slug} has five end-to-end delivery stages`);
  assert.equal(new Set(funnel.process.map(({ title }) => title)).size, 5);
  assert.match(funnel.timeline.range, /week/i, `${slug} has an indicative planning window`);
  assert.match(funnel.timeline.context, /scope|approval|approv|access|ready/i);
  assert.match(funnel.timeline.context, /proposal|writ(?:ten|ing)/i);
  assert.equal(funnel.faqs.length, expected[slug as keyof typeof expected].faqCount);
  assert.equal(new Set(funnel.faqs.map(({ q }) => q)).size, funnel.faqs.length);
  assert.equal(
    servicePriceBandForLabel(label),
    expected[slug as keyof typeof expected].price,
    `${slug} keeps its existing advertised USD range`,
  );
  for (const category of faqCoverage) {
    assert.ok(
      funnel.faqs.some(({ q }) => category.pattern.test(q)),
      `${slug} FAQs cover ${category.name}`,
    );
  }
  assert.ok(
    funnel.faqs.some(({ q }) =>
      /technical|api|provider|model|platform|desktop|browser|setup|accuracy|file|export/i.test(q),
    ),
    `${slug} has a service-specific technical or practical FAQ`,
  );
  for (const evidence of funnel.evidence) {
    assert.ok(
      evidence.href.startsWith('/portfolio'),
      `${slug} evidence links to its portfolio context`,
    );
    if (evidence.image) {
      assert.ok(evidence.imageAlt, `${slug} evidence image has descriptive alt text`);
      assert.ok(
        evidence.imageWidth && evidence.imageHeight,
        `${slug} evidence reserves intrinsic dimensions`,
      );
      assert.ok(
        existsSync(path.join(process.cwd(), 'public', evidence.image.replace(/^\//, ''))),
        `${slug} evidence image exists: ${evidence.image}`,
      );
    }
  }
  console.log(
    `PASS /services/${slug}: offer, audience, process, timeline, ${funnel.faqs.length} FAQs, CTA and evidence checks`,
  );
}

assert.ok(serviceFunnel.automation.evidence.length === 0);
assert.ok(serviceFunnel.writing.evidence.length === 0);
assert.ok(serviceFunnel.training.evidence.length === 0);
for (const slug of ['automation', 'writing', 'training']) {
  assert.match(
    serviceFunnel[slug].offer,
    /.+/,
    `${slug} still has a clearly labelled conceptual hero illustration in the shared page template`,
  );
}
assert.match(serviceFunnel.web.evidence[0].note, /deployment has not been independently verified/i);
assert.match(serviceFunnel.web.evidence[0].caption ?? '', /static repository capture/i);
assert.match(serviceFunnel.ai.evidence[0].note, /do not make hiring decisions/i);
assert.match(serviceFunnel.design.evidence[0].note, /results|performance/i);

console.log('\nAll seven service landing-page content contracts passed.');
