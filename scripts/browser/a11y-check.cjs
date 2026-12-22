/**
 * axe-core accessibility scan across the public routes.
 *
 * The hand-rolled checks in public-check.cjs assert things like "alt is present";
 * this runs the real rule engine (WCAG 2.0/2.1/2.2 A+AA, best practice) so
 * contrast, role validity, landmark structure and label associations are judged
 * by something other than our own assumptions.
 *
 *   LOCAL_BASE_URL=http://127.0.0.1:3210 node scripts/browser/a11y-check.cjs
 *
 * Results are written to docs/qa-2026-12-06/a11y-results.json and any violation
 * with impact serious or critical fails the run. Minor/moderate violations are
 * reported but do not fail, so the gate is actionable rather than aspirational.
 */
const fs = require('node:fs');
const path = require('node:path');
const { createLauncher } = require('./launch.cjs');
const { publicPages } = require('./routes.cjs');

const base = process.env.LOCAL_BASE_URL || 'http://127.0.0.1:3000';
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(base))
  throw new Error('Only an isolated localhost server is allowed');
const engine = process.env.BROWSER_ENGINE || 'chromium';
const PALETTES = ['luminous', 'obsidian', 'champagne', 'stage'];
const palette = process.env.THEME_PALETTE || 'luminous';
if (!PALETTES.includes(palette)) throw new Error(`Unsupported theme palette: ${palette}`);
const defaultResultsFile =
  palette === 'luminous'
    ? `docs/qa-2026-12-06/a11y-results-${engine}.json`
    : `docs/qa-2026-12-06/a11y-results-${palette}-${engine}.json`;
const resultsFile = process.env.RESULTS_FILE || defaultResultsFile;
const axeSource = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');

// Every public page the app itself declares, so a new page is scanned without
// anyone remembering to add it here. The format is an inline summary per route.
const ROUTES = publicPages();
const BLOCKING = new Set(['serious', 'critical']);

(async () => {
  const { launch } = createLauncher(process.env.BROWSER_MODULES, engine);
  const browser = await launch();
  const version = browser.version();
  const results = [];

  for (const route of ROUTES) {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      reducedMotion: 'reduce',
    });
    await context.addInitScript((selectedPalette) => {
      window.localStorage.setItem('kerifem-palette-v3', selectedPalette);
    }, palette);
    const page = await context.newPage();
    // External hosts are blocked exactly as in the other suites: nothing in this
    // repository should need to reach the network to render.
    await context.route('**/*', (r) => {
      const req = r.request();
      if (new URL(req.url()).origin !== base) return r.abort();
      if (!['GET', 'HEAD'].includes(req.method())) return r.fulfill({ status: 204, body: '' });
      return r.continue();
    });
    await page.goto(base + route, { waitUntil: 'load', timeout: 120000 });
    await page.waitForFunction(
      (selectedPalette) => document.documentElement.dataset.palette === selectedPalette,
      palette,
    );
    await page.waitForTimeout(1200);
    await page.evaluate(axeSource);
    const run = await page.evaluate(async () => {
      const out = await window.axe.run(document, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
        resultTypes: ['violations'],
      });
      return out.violations.map((v) => ({
        id: v.id,
        impact: v.impact,
        help: v.help,
        nodes: v.nodes.slice(0, 5).map((n) => ({
          target: n.target.join(' '),
          summary: (n.failureSummary || '').split('\n').slice(0, 2).join(' ').slice(0, 200),
        })),
        count: v.nodes.length,
      }));
    });
    for (const violation of run) {
      results.push({ route, engine, ...violation });
    }
    await context.close();
  }

  await browser.close();
  fs.mkdirSync(path.dirname(resultsFile), { recursive: true });
  fs.writeFileSync(
    resultsFile,
    JSON.stringify(
      {
        browser: `${engine} ${version}`,
        palette,
        standard: 'WCAG 2.0/2.1 A+AA, WCAG 2.2 AA',
        routes: ROUTES,
        blockingImpacts: [...BLOCKING],
        results,
      },
      null,
      2,
    ),
  );

  const blocking = results.filter((v) => BLOCKING.has(v.impact));
  for (const v of results) {
    const line = `${v.route} ${v.impact} ${v.id} (${v.count}) — ${v.help}`;
    console.log(`${BLOCKING.has(v.impact) ? 'FAIL' : 'note'} ${line}`);
    if (BLOCKING.has(v.impact))
      console.log(
        `::error title=${engine} a11y ${v.id} on ${v.route}::${v.help} :: ${v.nodes[0]?.target || ''} ${v.nodes[0]?.summary || ''}`,
      );
  }
  console.log(
    `${engine} ${version} / ${palette}: ${ROUTES.length} routes, ${results.length} rule violation(s), ${blocking.length} blocking (serious/critical)`,
  );
  if (blocking.length > 0) process.exitCode = 1;
})().catch((error) => {
  console.error(error);
  // CI logs are not always retrievable; put the reason where the checks page
  // shows it, with the message on one line and no characters that break the
  // workflow-command syntax.
  const reason = String(error && error.message ? error.message : error)
    .replace(/[\r\n]+/g, ' ')
    .replace(/%/g, '%25')
    .slice(0, 400);
  console.log(`::error title=${engine} accessibility scan crashed::${reason}`);
  process.exit(1);
});
