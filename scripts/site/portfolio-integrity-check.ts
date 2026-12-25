import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { cases } from '../../lib/cases';
import { GRAPHICS_GALLERY_ITEMS, optimizedSrc, variantWidths } from '../../lib/graphics-gallery';
import { work } from '../../lib/corporate';

const expected = [
  ['knowledge-land-cbt', 'Knowledge Land CBT Suite'],
  ['femzyk-fleet', 'FEMZYK Fleet & Transport Management'],
  ['resumerank', 'ResumeRank'],
  ['contact-book-pro', 'Contact Book Pro'],
  ['stock-analysis', 'Stock Analysis JavaFX App'],
  ['femzyk-ecommerce', 'FEMZYK E-Commerce System'],
  ['airline-whatsapp-ai-bot', 'Airline & WhatsApp AI Bot'],
  ['femzyk-chat', 'FEMZYK Chat Application'],
  ['femzyk-market', 'FEMZYK MARKET'],
  ['civic-relay', 'Civic Relay'],
  ['northline-contact-kit', 'Northline Contact Kit'],
  ['reflow-lab', 'Reflow Lab'],
  ['femzyk-weather', 'FEMZYK Weather'],
] as const;

assert.equal(work.length, expected.length, 'portfolio project count changed');
assert.equal(cases.length, expected.length, 'case-study count changed');
assert.deepEqual(
  cases.map(({ id }, index) => [id, work[index]?.title]),
  expected,
  'project cards, case studies, and static route IDs must stay aligned',
);

const screenshots = work.flatMap(({ title, shots }) => {
  for (const [src, alt] of shots) {
    assert.match(
      src,
      /^\/projects\/[\w.-]+\.(?:png|jpe?g|webp)$/i,
      `${title}: screenshot must be a local project asset`,
    );
    assert.ok(alt.trim(), `${title}: screenshot alt text must not be empty`);
    assert.ok(
      existsSync(join(process.cwd(), 'public', src)),
      `${title}: missing screenshot ${src}`,
    );
    assert.ok(
      !/placeholder/i.test(src),
      `${title}: placeholder artwork is not a project screenshot`,
    );
  }
  return shots.map(([src]) => src);
});
assert.equal(
  screenshots.length,
  32,
  'update the screenshot manifest when the project image count changes',
);
assert.equal(
  new Set(screenshots).size,
  screenshots.length,
  'a screenshot should not be registered more than once',
);

const graphicsOriginals = GRAPHICS_GALLERY_ITEMS.map(({ image }) => image);
assert.equal(
  graphicsOriginals.length,
  43,
  'update ASSET-MANIFEST.md when the gallery inventory changes',
);
assert.equal(
  new Set(graphicsOriginals).size,
  graphicsOriginals.length,
  'gallery originals must be unique',
);
for (const image of graphicsOriginals) {
  assert.ok(existsSync(join(process.cwd(), 'public', image)), `missing gallery original ${image}`);
}
const expectedVariants = GRAPHICS_GALLERY_ITEMS.flatMap((item) =>
  variantWidths(item).map((width) => basename(optimizedSrc(item.image, width))),
).sort();
const actualVariants = readdirSync(join(process.cwd(), 'public/graphics/opt'))
  .filter((filename) => filename.endsWith('.webp'))
  .sort();
assert.equal(
  expectedVariants.length,
  161,
  'update ASSET-MANIFEST.md when responsive variants change',
);
assert.deepEqual(
  actualVariants,
  expectedVariants,
  'responsive gallery variants must have no missing or orphan files',
);

const publicRepos = work.filter(({ repo }) => repo);
assert.equal(
  publicRepos.length,
  11,
  'private projects should not receive dead public-source links',
);
assert.ok(
  publicRepos.every(({ repo }) => repo?.startsWith('https://github.com/FEMZYKENTLTD/')),
  'public repository links must stay within the verified FEMZYK GitHub organization',
);

const registered = work
  .map(({ title, repo = '' }) => `${title} ${repo}`)
  .join(' ')
  .toLowerCase();
for (const restricted of ['school-portal', 'taskline', 'degree-desk', 'rio-hotel-casino']) {
  assert.ok(
    !registered.includes(restricted),
    `restricted project must not be listed: ${restricted}`,
  );
}

const project = (title: string) => {
  const found = work.find((item) => item.title === title);
  assert.ok(found, `missing project card: ${title}`);
  return found;
};
const study = (id: string) => {
  const found = cases.find((item) => item.id === id);
  assert.ok(found, `missing case study: ${id}`);
  return found;
};

assert.equal(
  project('Airline & WhatsApp AI Bot').shots.length,
  0,
  'do not fabricate an Airline Bot screenshot',
);
assert.match(
  project('Airline & WhatsApp AI Bot').copy,
  /No public deployment is linked or verified/i,
);
assert.match(
  study('airline-whatsapp-ai-bot').solution,
  /No public deployment or live provider integration has been verified/i,
);
assert.match(project('FEMZYK MARKET').copy, /local sample-data run.*not verified/i);
assert.match(study('femzyk-market').solution, /local run with sample catalog data.*not verified/i);
assert.match(
  project('Civic Relay').copy,
  /synthetic.*fictional city.*does not ingest live traffic/i,
);
assert.match(
  project('Northline Contact Kit').copy,
  /fictional.*sends no email and stores no submissions/i,
);
assert.match(project('Reflow Lab').copy, /prototype/i);
assert.match(project('FEMZYK Weather').copy, /Educational project/i);
const fleetProject = project('FEMZYK Fleet & Transport Management');
const fleetStudy = study('femzyk-fleet');
assert.match(
  fleetProject.stack,
  /Java Desktop: Java 17.*Web: Next\.js 16.*PostgreSQL \(Supabase\)/,
);
assert.deepEqual(
  fleetProject.shotGroups?.map(({ label }) => label),
  ['Java Desktop Edition', 'Web Edition'],
  'Fleet galleries must keep desktop and browser-edition captures distinct',
);
assert.deepEqual(
  fleetProject.shotGroups?.map(({ shots }) => shots.map(([src]) => src)),
  [['/projects/fleet-1.webp', '/projects/fleet-2.webp'], ['/projects/fleet-web-dashboard.webp']],
  'each Fleet edition must use only its own screenshot assets',
);
assert.deepEqual(
  fleetProject.shotGroups?.flatMap(({ shots }) => shots),
  fleetProject.shots,
  'the card image list and the edition gallery groups must stay aligned',
);
assert.match(fleetStudy.solution, /Java Desktop Edition/);
assert.match(fleetStudy.solution, /separate browser-based Web Edition/);
assert.match(
  fleetStudy.solution,
  /static source-repository capture.*do not verify a current public deployment/i,
);
assert.ok(
  'unverifiedDeploymentUrl' in fleetStudy,
  'the Fleet Web Edition reference must remain explicitly unverified',
);
assert.doesNotMatch(
  fleetProject.shots.map(([src]) => src).join(' '),
  /fleet-web-reports\.webp/i,
  'the public Fleet gallery must not expose the driver/licence report screenshot',
);

console.log(
  `Portfolio integrity: ${work.length} projects, ${cases.length} case studies, ${screenshots.length} unique project screenshots, ${graphicsOriginals.length} gallery originals, ${expectedVariants.length} responsive variants, ${publicRepos.length} public-source links, no restricted projects.`,
);
