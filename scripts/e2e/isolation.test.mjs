/**
 * Regression tests for the E2E harness's isolation guarantees.
 *
 * The end-to-end suite used fixed ports (4181/4191). On a shared CI runner that is not
 * isolation, it is a scheduled collision: two jobs both want 4181, one loses, `next start`
 * exits immediately, and the suite reported "app did not start" -- indistinguishable from a
 * real failure. It fired for real on 2026-12-06 against a docs-only commit.
 *
 * These tests do not re-run the whole 145-check suite (that is `npm run test:e2e`, which
 * needs a production build). They test the *isolation mechanism*, which is the part that
 * was broken, so a future refactor that reintroduces a fixed port or removes the request
 * timeout fails here in seconds rather than as an intermittent CI failure months later.
 *
 * Run: npm run test:e2e-isolation
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import path from 'node:path';

const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const suitePath = path.join(repoRoot, 'scripts/e2e/full-workflow-check.mjs');
const source = readFileSync(suitePath, 'utf8');

const results = [];
const test = (name, fn) => {
  try {
    fn();
    results.push({ name, ok: true });
  } catch (err) {
    results.push({ name, ok: false, detail: err.message });
  }
};
const testAsync = async (name, fn) => {
  try {
    await fn();
    results.push({ name, ok: true });
  } catch (err) {
    results.push({ name, ok: false, detail: err.message });
  }
};

/** Ask the OS for a free port, the same primitive the suite uses. */
const reservePort = () =>
  new Promise((resolve, reject) => {
    const probe = createServer();
    probe.unref();
    probe.on('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });

// --- static guarantees -----------------------------------------------------

test('no fixed application or mock port remains in the suite', () => {
  // The exact regression: a literal port number passed to `next start`.
  assert.doesNotMatch(
    source,
    /'next',\s*'start',\s*'-p',\s*String\(\s*\d{2,5}\s*\)/,
    'the app port must be dynamically allocated, not a literal',
  );
  assert.doesNotMatch(source, /const MOCK_PORT\s*=\s*\d+/, 'the mock port must not be a literal');
  assert.doesNotMatch(source, /const APP_PORT\s*=\s*\d+/, 'the app port must not be a literal');
});

test('the suite requests kernel-assigned ports', () => {
  assert.match(
    source,
    /probe\.listen\(0, '127\.0\.0\.1'/,
    'must bind port 0 to get an ephemeral port',
  );
  assert.match(source, /async function reservePort\(\)/, 'reservePort helper must exist');
});

test('the mock server reports the port it actually bound', () => {
  const mock = readFileSync(path.join(repoRoot, 'scripts/e2e/mock-supabase.mjs'), 'utf8');
  assert.match(mock, /listen\(port = 0\)/, 'mock must default to an ephemeral port');
  assert.match(mock, /server\.address\(\)/, 'mock must read back the assigned port');
});

test('every outbound request is bounded by a timeout', () => {
  // A bare fetch has no timeout. If something listens but never answers, the suite hangs
  // forever instead of failing -- which is precisely why the retry path could not fire.
  // Any call to fetch that is not through the wrapper is a hang risk, whether or not the
  // call site happens to await it. Counting `await fetch(` alone missed a non-awaited
  // arrow (`const get = () => fetch(...)`), which a mutation test caught.
  // Exclude the wrapper's own definition: `timedFetch` is allowed to call fetch, because
  // that call is the one that carries the signal.
  const wrapperStart = source.indexOf('const timedFetch =');
  const wrapperEnd = source.indexOf('const get =');
  const bare = [...source.matchAll(/(?<![\w.])fetch\(/g)].filter((m) => {
    return !(m.index >= wrapperStart && m.index < wrapperEnd);
  });
  assert.equal(bare.length, 0, `found ${bare.length} unbounded fetch call(s)`);
  assert.match(source, /AbortSignal\.timeout\(/, 'requests must use an abort signal');

  // The presence of an abort signal is not enough. A mutation that swaps
  // REQUEST_TIMEOUT_MS for 999999999 keeps the pattern and defeats the point -- the suite
  // would still hang for 31 years, which tests exactly like forever. So the argument must
  // be the named constant, and the constant must be a sane, finite number.
  const signalArgs = [...source.matchAll(/AbortSignal\.timeout\(([^)]*)\)/g)].map((m) =>
    m[1].trim(),
  );
  assert.ok(signalArgs.length > 0, 'no AbortSignal.timeout call found');
  for (const arg of signalArgs) {
    assert.equal(
      arg,
      'REQUEST_TIMEOUT_MS',
      `abort signal uses "${arg}" instead of the named constant -- a literal can be ` +
        `changed to a value that never fires without any test noticing`,
    );
  }
  const declared = source.match(/const REQUEST_TIMEOUT_MS\s*=\s*([0-9_]+)/);
  assert.ok(declared, 'REQUEST_TIMEOUT_MS must be a numeric literal so it can be bounded here');
  const ms = Number(declared[1].replace(/_/g, ''));
  assert.ok(
    Number.isFinite(ms) && ms > 0 && ms <= 60_000,
    `REQUEST_TIMEOUT_MS is ${ms}ms; a request timeout above 60s is indistinguishable ` +
      `from no timeout for the purpose of catching a silent socket`,
  );
});

test('a port collision is retried, not merely reported', () => {
  assert.match(source, /EADDRINUSE/, 'collision must be detected');
  assert.match(source, /retrying on a new port/, 'collision must trigger a retry');
  // and the retry must actually start the app again
  assert.match(source, /app = await startApp\(\)/, 'retry must re-invoke startApp');
});

test('the app process group is terminated in a finally block', () => {
  assert.match(source, /process\.kill\(-app\.child\.pid/, 'must kill the process group');
  assert.match(source, /finally \{/, 'cleanup must run on both paths');
});

test('a missing build fails fast with an actionable message', () => {
  assert.match(source, /No production build found/, 'must name the missing prerequisite');
  assert.match(source, /npm run build && npm run test:e2e/, 'must print the command to run');
});

// --- runtime guarantees ----------------------------------------------------

await testAsync('reservePort returns a usable, currently-free port', async () => {
  const port = await reservePort();
  assert.ok(Number.isInteger(port) && port > 0 && port < 65536, `bad port ${port}`);
  // It must be bindable right now.
  await new Promise((resolve, reject) => {
    const s = createServer();
    s.on('error', reject);
    s.listen(port, '127.0.0.1', () => s.close(resolve));
  });
});

await testAsync('two reservations made together yield different ports', async () => {
  const [a, b] = await Promise.all([reservePort(), reservePort()]);
  assert.notEqual(a, b, 'concurrent reservations must not return the same port');
});

await testAsync('eight concurrent reservations are all distinct', async () => {
  const ports = await Promise.all(Array.from({ length: 8 }, reservePort));
  assert.equal(new Set(ports).size, 8, `expected 8 distinct ports, got ${new Set(ports).size}`);
});

await testAsync('a port already bound cannot be bound again', async () => {
  // The property the old fixed-port scheme violated. Proving it here documents why the
  // change was necessary rather than merely desirable.
  const held = createServer();
  await new Promise((r) => held.listen(0, '127.0.0.1', r));
  const { port } = held.address();
  await assert.rejects(
    () =>
      new Promise((resolve, reject) => {
        const second = createServer();
        second.once('error', reject);
        second.listen(port, '127.0.0.1', () => {
          second.close();
          resolve();
        });
      }),
    (err) => err.code === 'EADDRINUSE',
    'binding an occupied port must fail with EADDRINUSE',
  );
  await new Promise((r) => held.close(r));
});

const failed = results.filter((r) => !r.ok);
console.log(
  JSON.stringify(
    {
      ok: failed.length === 0,
      passed: results.length - failed.length,
      total: results.length,
      results,
    },
    null,
    2,
  ),
);
process.exit(failed.length === 0 ? 0 : 1);
