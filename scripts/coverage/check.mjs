/**
 * Enforce coverage floors so the number cannot silently go down.
 *
 * Measuring coverage once, in a report, is a snapshot: the next refactor can drop it
 * and nothing fails. This gate runs in CI and fails the build when coverage falls below
 * a floor or when any measured file drops under the per-file minimum without a written
 * waiver.
 *
 * The floors are set just under what the suites actually achieve today, so they are
 * enforceable rather than aspirational. Raising a floor is a deliberate act; lowering
 * one requires editing this file, which is the review checkpoint.
 *
 * Run: npm run test:coverage:check   (expects coverage/coverage-summary.json)
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
// Overridable so the gate itself can be tested against forged input. A gate that can
// only be pointed at the real summary cannot be proven to reject anything.
// See scripts/coverage/check.test.mjs.
const summaryPath =
  process.env.COVERAGE_SUMMARY_PATH || path.join(repoRoot, 'coverage', 'coverage-summary.json');

/** Global floors. Measured on 2026-12-06: 89.62 / 83.57 / 79.53 / 89.62. */
const floors = { statements: 89, branches: 83, functions: 79, lines: 89 };

/** No measured file may fall below this without a waiver. */
const perFileFloor = 50;

/**
 * Documented waivers: files that are legitimately below the per-file floor today.
 * Each must say *why*, not just "low". A waiver is a record of a known gap, not an
 * exemption from fixing it -- remove the entry when the gap closes.
 */
const waivers = {
  'lib/brevo.ts':
    'Transactional email transport. Exercising the send path needs a live Brevo account; ' +
    'only the payload-building functions are unit-reachable. The request shape is asserted ' +
    'in scripts/*-check.ts without an outbound call.',
  'lib/growth/research/safe-https.ts':
    'SSRF guard for outbound fetches. The deny path is exercised, but the full scheme/redirect ' +
    'matrix needs real sockets. The allowlist predicate is asserted directly in ' +
    'scripts/website-research-check.ts.',
  'lib/new-year/audio.ts':
    'Procedural Web Audio ambient bed. Constructing an AudioContext and the audio graph requires ' +
    'a browser/Web Audio implementation; the opt-in toggle state and the no-op fallback are ' +
    'exercised by the New Year browser verification. The pure helper surface is asserted in ' +
    'scripts/new-year/progression-check.ts.',
  'lib/new-year/animations.ts':
    'Framer Motion variant builders and the reduced-motion hook for the immersive experience. ' +
    'These only run in the browser; the shared motion-variant constants are imported by the ' +
    'chapter components, whose data and progression logic is covered by ' +
    'scripts/new-year/progression-check.ts.',
};

let summary;
try {
  summary = JSON.parse(readFileSync(summaryPath, 'utf8'));
} catch {
  console.error(
    `No coverage summary at coverage/coverage-summary.json.\n` +
      `Run "npm run test:coverage" first; it writes the summary this gate reads.`,
  );
  process.exit(1);
}

const problems = [];
const total = summary.total;

for (const metric of Object.keys(floors)) {
  const actual = total[metric]?.pct;
  if (typeof actual !== 'number') {
    problems.push(`metric "${metric}" missing from the coverage summary`);
    continue;
  }
  if (actual < floors[metric]) {
    problems.push(
      `global ${metric} ${actual}% is below the floor of ${floors[metric]}% ` +
        `(regression of ${(floors[metric] - actual).toFixed(2)} points)`,
    );
  }
}

const files = Object.entries(summary).filter(([key]) => key !== 'total');

/**
 * A summary can be right about its percentages and wrong about what it measured.
 *
 * Two real failure modes: (1) the summary is stale or forged, carrying a `total` and no
 * per-file entries; (2) a refactor breaks the c8 include glob, so it measures fewer files
 * and the percentage rises because the hard-to-cover code is simply no longer counted.
 * Both produce a passing gate over code that was never measured. An adversarial check on
 * this very gate found case (1) passing, so the file count and a set of modules that must
 * appear are now asserted.
 */
const minimumFiles = 30;

/** Modules whose absence means the include pattern has drifted, not that they were removed. */
const requiredModules = [
  'lib/guide-intent.ts',
  'lib/guide-search.ts',
  'lib/admin-permissions.ts',
  'lib/growth/qualify.ts',
  'lib/growth/dedupe.ts',
  'lib/supabase-auth-config.ts',
];

if (files.length < minimumFiles) {
  problems.push(
    `only ${files.length} files were measured, expected at least ${minimumFiles} -- ` +
      `the coverage include pattern has probably drifted, which inflates the percentage ` +
      `by leaving code unmeasured`,
  );
}
const measuredPaths = new Set(
  files.map(([filePath]) =>
    path.relative(repoRoot, filePath).split(path.sep).join('/'),
  ),
);
for (const required of requiredModules) {
  if (!measuredPaths.has(required)) {
    problems.push(
      `expected module ${required} was not measured -- the include pattern no longer ` +
        `reaches it, so its coverage is unknown rather than good`,
    );
  }
}
for (const [filePath, data] of files) {
  const rel = path
    .relative(repoRoot, filePath)
    .split(path.sep)
    .join('/');
  const pct = data.statements?.pct;
  if (typeof pct !== 'number') continue;
  if (pct >= perFileFloor) continue;
  if (waivers[rel]) continue;
  problems.push(
    `${rel} statements ${pct}% is below the per-file floor of ${perFileFloor}% and has no waiver`,
  );
}

const report = {
  ok: problems.length === 0,
  floors,
  perFileFloor,
  actual: {
    statements: total.statements?.pct,
    branches: total.branches?.pct,
    functions: total.functions?.pct,
    lines: total.lines?.pct,
  },
  filesMeasured: files.length,
  waivers: Object.keys(waivers),
  problems,
};
console.log(JSON.stringify(report, null, 2));
process.exit(problems.length === 0 ? 0 : 1);
