/**
 * Resolve a Chromium launcher from whatever is actually installed.
 *
 * Two layouts exist in this project and both must work:
 *
 *  1. `BROWSER_MODULES=<dir>` — a directory holding `playwright-core` plus a
 *     bundled `@sparticuz/chromium` binary. This is how the checks ran in the
 *     offline sandbox, where no system browser and no downloadable one existed.
 *  2. A normal `playwright` (or `playwright-core`) install, as used in CI, where
 *     `npx playwright install chromium` has already put a browser on disk.
 *
 * `@sparticuz/chromium` is ESM-only, so it can only be reached with import();
 * that is resolved lazily on first launch. Anything missing fails loudly with
 * the reason, never with a bare MODULE_NOT_FOUND.
 */
const path = require('node:path');

function loadPlaywright(modulesRoot) {
  if (modulesRoot) {
    for (const name of ['playwright-core', 'playwright']) {
      try {
        return require(path.resolve(modulesRoot, name));
      } catch (error) {
        if (error.code !== 'MODULE_NOT_FOUND') throw error;
      }
    }
    throw new Error(
      `BROWSER_MODULES=${modulesRoot} does not contain playwright-core or playwright`,
    );
  }
  for (const name of ['playwright', 'playwright-core']) {
    try {
      return require(name);
    } catch (error) {
      if (error.code !== 'MODULE_NOT_FOUND') throw error;
    }
  }
  throw new Error(
    'No Playwright found. Either set BROWSER_MODULES to a directory containing ' +
      'playwright-core, or run `npm i --no-save playwright && npx playwright install chromium`.',
  );
}

/** True when `modulesRoot` names a directory that really contains Playwright. */
function hasExternalModules(modulesRoot) {
  if (!modulesRoot) return false;
  try {
    require.resolve(path.resolve(modulesRoot, 'playwright-core'));
    return true;
  } catch {
    try {
      require.resolve(path.resolve(modulesRoot, 'playwright'));
      return true;
    } catch {
      return false;
    }
  }
}

async function resolveBundledBinary(modulesRoot) {
  if (!modulesRoot) return null;
  const entry = path.resolve(modulesRoot, '@sparticuz/chromium');
  const entryFile = path.join(entry, 'build', 'index.js');
  // The package declares ESM exports that require.resolve cannot follow from a
  // CommonJS caller, so probe the built file directly.
  if (!require('node:fs').existsSync(entryFile)) return null;
  // ESM-only package: require() throws ERR_REQUIRE_ESM, so import() it instead.
  const mod = await import(require('node:url').pathToFileURL(entryFile));
  const chromiumBinary = mod.default ?? mod;
  return {
    executablePath: await chromiumBinary.executablePath(),
    args: chromiumBinary.args,
  };
}

/**
 * Returns `{ launch, type }`. Call `launch(overrides)` and await it; the
 * bundled-binary lookup happens once, on the first call.
 *
 * `engine` selects chromium (default), firefox or webkit. Only Chromium has a
 * bundled binary; the other engines need a real Playwright browser install.
 */
function createLauncher(modulesRoot, engine = 'chromium') {
  const playwright = loadPlaywright(modulesRoot);
  const type = playwright[engine];
  if (!type) {
    throw new Error(`Playwright ${engine} is not available in this installation`);
  }
  let binaryPromise = null;

  const binary = () => {
    if (engine !== 'chromium') return Promise.resolve(null);
    binaryPromise ??= resolveBundledBinary(modulesRoot);
    return binaryPromise;
  };

  const launch = async (overrides = {}) => {
    const bundled = await binary();
    const options = { ...overrides };
    if (bundled) {
      options.executablePath = bundled.executablePath;
      options.args = overrides.args ?? bundled.args;
    }
    return type.launch(options);
  };

  return { type, launch };
}

module.exports = { createLauncher, hasExternalModules, loadPlaywright };
