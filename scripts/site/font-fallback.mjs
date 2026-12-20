/**
 * Generates metric-matched fallback @font-face blocks for the two webfonts the
 * site defers (see components/DeferredFonts.tsx).
 *
 * Why this exists: the fonts are injected after hydration so they never block
 * first paint, but that guarantees they arrive *late* — CI measured the swap at
 * ~2.2 s, and Playfair Display / Poppins are not the same width or line height as
 * Georgia / Arial, so every line of text reflowed at once. That is where the
 * mobile CLS of 0.17 (homepage) and 0.148 (contact) came from: the `studio-aurora`
 * and `kv-contact` nodes were reported as the shifting sources only because they
 * sit below the text that grew.
 *
 * A fallback face that has been rescaled to the webfont's own metrics swaps in
 * without moving anything. The numbers are not invented: they are computed from
 * @capsizecss/metrics, which ships real ascent/descent/line-gap/x-width data
 * extracted from the actual font files.
 *
 * Run `npm run fonts:fallback` to print the numbers; the CSS below is the output,
 * checked in so the site does not depend on a build-time step.
 */
import * as collectionModule from '@capsizecss/metrics/entireMetricsCollection';

const collection =
  collectionModule.entireMetricsCollection ?? collectionModule.default ?? collectionModule;

const metric = (name) => {
  const entry = collection[name];
  if (!entry)
    throw new Error(`No metrics for "${name}" — check the key name in @capsizecss/metrics`);
  return entry;
};

/** Average character width as a fraction of the em, for the latin subset. */
const avgWidth = (entry) => {
  const value = entry.subsets?.latin?.xWidthAvg ?? entry.xWidthAvg;
  return value / entry.unitsPerEm;
};

/**
 * A fallback that renders at the same average width and the same ascent/descent
 * proportions as the webfont, so swapping in the real font moves nothing.
 */
const fallback = (webFontName, localNames) => {
  const web = metric(webFontName);
  const base = metric(localNames[0]);
  const sizeAdjust = avgWidth(web) / avgWidth(base);
  const ratio = (value) => (value / web.unitsPerEm / sizeAdjust) * 100;
  return {
    sizeAdjust: sizeAdjust * 100,
    ascent: ratio(web.ascent),
    descent: ratio(Math.abs(web.descent)),
    lineGap: ratio(web.lineGap),
  };
};

const fmt = (n) => `${Math.round(n * 100) / 100}%`;

const STACKS = [
  {
    web: 'Playfair Display',
    family: 'Playfair Display Fallback',
    // Ordered by preference, but all metric-compatible with each other (Georgia
    // is not, so it is excluded from the match and kept only as the CSS stack's
    // own last resort). Times New Roman and its free clones share advance widths.
    locals: ['Times New Roman', 'Liberation Serif', 'Tinos'],
    generic: 'serif',
    computed: fallback('playfairDisplay', ['tinos']),
  },
  {
    web: 'Poppins',
    family: 'Poppins Fallback',
    // Arial, Helvetica and Liberation Sans are metrically compatible, so one
    // size-adjust corrects all three. Liberation Sans is the name Linux runners
    // actually have (Playwright installs fonts-liberation); without it the
    // @font-face has no usable source and is silently skipped, which is why the
    // first attempt at this changed nothing in CI.
    locals: ['Arial', 'Helvetica', 'Liberation Sans', 'Arimo'],
    generic: 'sans-serif',
    computed: fallback('poppins', ['arial']),
  },
];

const css = () =>
  STACKS.map(
    (s) => `@font-face {
  font-family: '${s.family}';
  src: ${s.locals.map((l) => `local('${l}')`).join(', ')};
  size-adjust: ${fmt(s.computed.sizeAdjust)};
  ascent-override: ${fmt(s.computed.ascent)};
  descent-override: ${fmt(s.computed.descent)};
  line-gap-override: ${fmt(s.computed.lineGap)};
  font-display: swap;
}`,
  ).join('\n');

if (process.argv.includes('--json')) {
  console.log(
    JSON.stringify(
      STACKS.map(({ computed, ...rest }) => ({ ...rest, ...computed })),
      null,
      2,
    ),
  );
} else {
  console.log(css());
}
