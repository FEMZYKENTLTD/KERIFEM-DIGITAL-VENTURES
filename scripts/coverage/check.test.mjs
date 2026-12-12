/**
 * Adversarial tests for the coverage gate.
 *
 * The gate exists to stop the coverage number from dropping silently. That only holds if
 * the gate cannot be satisfied by a summary that is wrong about what it measured. Each
 * case below is a way a real project has passed a coverage gate while measuring less than
 * it claimed; every one must be rejected.
 *
 * A passing gate on a forged summary is worse than no gate, because it is a green tick
 * that a reviewer will trust.
 *
 * Run: npm run test:coverage-gate
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const GATE = path.join(repoRoot, 'scripts/coverage/check.mjs');

const results = [];
const test = async (name, fn) => {
  try {
    await fn();
    results.push({ name, ok: true });
  } catch (err) {
    results.push({ name, ok: false, detail: err.message.split('\n')[0] });
  }
};

/** The modules the gate requires to be present, so a normal case is not trivially invalid. */
const REQUIRED = [
  'lib/guide-intent.ts',
  'lib/guide-search.ts',
  'lib/admin-permissions.ts',
  'lib/growth/qualify.ts',
  'lib/growth/dedupe.ts',
  'lib/supabase-auth-config.ts',
];

/** Build a summary that passes: enough files, required modules present, all high. */
function healthySummary() {
  const summary = {
    total: {
      statements: { pct: 95 },
      branches: { pct: 90 },
      functions: { pct: 85 },
      lines: { pct: 95 },
    },
  };
  const files = [...REQUIRED];
  // Pad to well past the 30-file minimum with plausible modules.
  for (let i = files.length; i < 40; i += 1) files.push(`lib/module-${i}.ts`);
  for (const file of files) {
    summary[path.join(repoRoot, file)] = {
      statements: { pct: 90 },
      branches: { pct: 85 },
      functions: { pct: 80 },
      lines: { pct: 90 },
    };
  }
  return summary;
}

/** Run the gate against a summary object. Returns { code, report }. */
function runGate(summary) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'cov-gate-'));
  try {
    const file = path.join(dir, 'coverage-summary.json');
    writeFileSync(file, JSON.stringify(summary, null, 2));
    let code = 0;
    let stdout = '';
    try {
      stdout = execFileSync(process.execPath, [GATE], {
        env: { ...process.env, COVERAGE_SUMMARY_PATH: file },
        encoding: 'utf8',
        stdio: 'pipe',
      });
    } catch (err) {
      code = err.status ?? 1;
      stdout = err.stdout ?? '';
    }
    let report = null;
    try {
      report = JSON.parse(stdout);
    } catch {
      /* report stays null; the caller asserts on code */
    }
    return { code, report };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------------------------
// Control: the gate must accept a healthy summary, or every rejection below proves
// nothing (a gate that rejects everything also "catches" every mutant).
// ---------------------------------------------------------------------------------
await test('accepts a healthy summary', () => {
  const { code, report } = runGate(healthySummary());
  assert.equal(code, 0, `expected pass, got ${code}: ${JSON.stringify(report?.problems)}`);
  assert.equal(report.ok, true);
});

// ---------------------------------------------------------------------------------
// Failure mode 1: a stale or forged summary carrying only a total.
// This is the case the gate's own comment says was found passing before.
// ---------------------------------------------------------------------------------
await test('rejects a summary with a total but no per-file entries', () => {
  const forged = {
    total: {
      statements: { pct: 99 },
      branches: { pct: 99 },
      functions: { pct: 99 },
      lines: { pct: 99 },
    },
  };
  const { code, report } = runGate(forged);
  assert.equal(code, 1, 'a total-only summary must not pass');
  assert.equal(report.ok, false);
  assert.ok(
    report.problems.some((p) => p.includes('only 0 files were measured')),
    `expected a file-count problem, got: ${JSON.stringify(report.problems)}`,
  );
});

// ---------------------------------------------------------------------------------
// Failure mode 2: the include glob drifted, so fewer files are measured and the
// percentage rises because the hard-to-cover code is simply not counted.
// ---------------------------------------------------------------------------------
await test('rejects a summary that measures too few files', () => {
  const summary = healthySummary();
  const keep = new Set(REQUIRED.map((f) => path.join(repoRoot, f)));
  // Keep `total` (the gate reads it for the global number) and the required modules;
  // drop everything else so fewer than the 30-file minimum remain.
  for (const key of Object.keys(summary)) {
    if (key !== 'total' && !keep.has(key)) delete summary[key];
  }
  assert.equal(Object.keys(summary).length - 1, REQUIRED.length, 'trim setup is wrong');
  const { code, report } = runGate(summary);
  assert.equal(code, 1, 'measuring 6 files must not pass');
  assert.ok(
    report.problems.some((p) => p.includes('expected at least 30')),
    `expected a minimum-files problem, got: ${JSON.stringify(report.problems)}`,
  );
});

// ---------------------------------------------------------------------------------
// Failure mode 3: a module disappears from measurement entirely. The percentage can
// still look fine because the missing module contributed nothing.
// ---------------------------------------------------------------------------------
await test('rejects a summary missing a required module', () => {
  const summary = healthySummary();
  const victim = path.join(repoRoot, 'lib/growth/dedupe.ts');
  delete summary[victim];
  // Keep the file count above the minimum so only the module check can catch this.
  summary[path.join(repoRoot, 'lib/extra-filler.ts')] = {
    statements: { pct: 90 },
    branches: { pct: 85 },
    functions: { pct: 80 },
    lines: { pct: 90 },
  };
  const { code, report } = runGate(summary);
  assert.equal(code, 1, 'a missing required module must not pass');
  assert.ok(
    report.problems.some((p) => p.includes('lib/growth/dedupe.ts')),
    `expected the missing module to be named, got: ${JSON.stringify(report.problems)}`,
  );
});

// ---------------------------------------------------------------------------------
// Failure mode 4: the global number drops below a floor. The most ordinary case, and
// the one most likely to regress if someone lowers a floor to make CI green.
// ---------------------------------------------------------------------------------
await test('rejects coverage below the global floor', () => {
  const summary = healthySummary();
  summary.total.statements.pct = 60;
  const { code, report } = runGate(summary);
  assert.equal(code, 1, 'coverage below the floor must not pass');
  assert.ok(
    report.problems.some((p) => p.toLowerCase().includes('statements')),
    `expected a statements problem, got: ${JSON.stringify(report.problems)}`,
  );
});

// ---------------------------------------------------------------------------------
// Failure mode 5: one file is well covered in aggregate but is a single low file.
// Averages hide this; the per-file floor is what catches it.
// ---------------------------------------------------------------------------------
await test('rejects a single file below the per-file floor', () => {
  const summary = healthySummary();
  summary[path.join(repoRoot, 'lib/barely-tested.ts')] = {
    statements: { pct: 10 },
    branches: { pct: 5 },
    functions: { pct: 0 },
    lines: { pct: 10 },
  };
  const { code, report } = runGate(summary);
  assert.equal(code, 1, 'a 10%-covered file must fail the per-file floor');
  assert.ok(
    report.problems.some((p) => p.includes('lib/barely-tested.ts')),
    `expected the low file to be named, got: ${JSON.stringify(report.problems)}`,
  );
});

// ---------------------------------------------------------------------------------
// Failure mode 6: a floor is quietly lowered in this file to make a bad build pass.
// Guards the review checkpoint rather than the summary.
// ---------------------------------------------------------------------------------
await test('floors are not silently weakened', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(GATE, 'utf8');
  const floors = source.match(/const floors = \{([^}]+)\}/);
  assert.ok(floors, 'could not find the floors declaration');
  const values = {};
  for (const pair of floors[1].split(',')) {
    const [k, v] = pair.split(':').map((x) => x.trim());
    if (k) values[k] = Number(v);
  }
  const minimums = { statements: 89, branches: 83, functions: 79, lines: 89 };
  for (const [metric, minimum] of Object.entries(minimums)) {
    assert.ok(
      values[metric] >= minimum,
      `floor for ${metric} was lowered to ${values[metric]}, below the recorded ${minimum}`,
    );
  }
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
