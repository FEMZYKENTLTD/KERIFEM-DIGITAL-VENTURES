#!/usr/bin/env node
/**
 * Fast guard: no portfolio project may advertise a source link that cannot resolve.
 *
 * The site audit already catches dead external links, but only by crawling a running
 * production build over the network, which is why two private-repository links
 * shipped unnoticed: both returned 404, the browser suites treat that as a valid
 * HTTP response, and the failure surfaced only in the site-audit sub-step whose exit
 * code the workflow gate reports rather than the step itself.
 *
 * This asserts the invariant at the data layer instead: a project either has no
 * `repo` (private source, correctly omitted) or a URL. It cannot verify the URL
 * resolves -- that needs the network and belongs to the crawl -- so it is a
 * necessary, not sufficient, check, and the two are deliberately kept.
 *
 * Run: npm run test:portfolio-links
 */
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../../lib/corporate.ts', import.meta.url), 'utf8');

const problems = [];

// Every `repo:` value must be a well-formed absolute URL.
for (const m of src.matchAll(/repo:\s*`([^`]+)`/g)) {
  const value = m[1].replace(/\$\{github\}/, 'https://github.com/FEMZYKENTLTD/');
  if (!/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(value)) {
    problems.push(`malformed repo URL: ${value}`);
  }
}

// Projects declared without a repo must be explicitly marked private, so that a
// forgotten link is distinguishable from a deliberate omission.
const blocks = src.split(/\n  \{\n/).slice(1);
let withoutRepo = 0;
for (const block of blocks) {
  const title = block.match(/title:\s*'([^']+)'/)?.[1] ?? '(untitled)';
  if (/repo:\s*`/.test(block)) continue;
  withoutRepo += 1;
  if (!/Private repository/.test(block)) {
    problems.push(`${title} has no repo and no "Private repository" marker`);
  }
}

// The renderer must tolerate an absent repo, or the omission throws at build time.
const component = readFileSync(new URL('../../components/Corporate.tsx', import.meta.url), 'utf8');
if (!/project\.repo\s*\?/.test(component)) {
  problems.push(
    'Corporate.tsx does not guard the repo link; an omitted repo will render a dead anchor',
  );
}

console.log(
  JSON.stringify(
    {
      ok: problems.length === 0,
      projectsWithoutPublicRepo: withoutRepo,
      checked: 'lib/corporate.ts + components/Corporate.tsx',
      problems,
      note: 'Resolution of each URL is verified by the network crawl in test:site.',
    },
    null,
    2,
  ),
);
process.exit(problems.length === 0 ? 0 : 1);
