/**
 * Ask the application which public routes exist, instead of hard-coding a list.
 *
 * Hard-coded route lists drift: perf-check spent several runs measuring
 * /services/creative-canvas, which is not a service slug and answers 404, so its
 * "results" described an empty error page. lib/public-pages.ts is the single
 * source the sitemap already uses, so the harnesses read it too.
 *
 * Falls back to a minimal static list, with a warning, if tsx is unavailable.
 */
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const FALLBACK = ['/', '/about', '/services', '/portfolio', '/contact'];

function publicPages() {
  const tsx = path.join(process.cwd(), 'node_modules', '.bin', 'tsx');
  try {
    const out = execFileSync(
      tsx,
      [
        '-e',
        "import('./lib/public-pages.ts').then((m) => process.stdout.write(JSON.stringify(m.publicPages)))",
      ],
      { encoding: 'utf8', timeout: 120000, stdio: ['ignore', 'pipe', 'pipe'] },
    );
    const pages = JSON.parse(out);
    if (Array.isArray(pages) && pages.length > 0 && pages.every((p) => typeof p === 'string'))
      return pages;
    throw new Error('publicPages did not return a list of paths');
  } catch (error) {
    console.warn(
      `::warning title=Route list fallback::Could not read lib/public-pages.ts (${
        String(error.message).split('\n')[0]
      }); using a fixed subset of routes.`,
    );
    return FALLBACK;
  }
}

module.exports = { publicPages, FALLBACK };
