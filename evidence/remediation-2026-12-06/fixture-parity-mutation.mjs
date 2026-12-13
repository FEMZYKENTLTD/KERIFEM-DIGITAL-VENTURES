/**
 * Mutation tests for the fixture-parity search_path check.
 *
 * `test:fixture-parity` was RED on the base commit. The cause was a false negative in the
 * check itself: it stripped `enquiry_metrics` from the PRODUCTION side while leaving it on the
 * fixture side, so a function both sides have correctly pinned to an empty search_path was
 * reported as "fixture-only" and failed the run. `prodOnlyExpected` means "production has it
 * and the repository migrations do not create it" -- never "do not compare it".
 *
 * Fixing a red test is only legitimate if the test still fails when it should. These two
 * mutants prove it does: they break the fixture's reconstruction in the two ways the check
 * exists to catch, and require it to go red.
 *
 * Run: node evidence/remediation-2026-12-06/fixture-parity-mutation.mjs
 */
import assert from 'node:assert/strict';
import {
  readFileSync,
  writeFileSync,
  copyFileSync,
  cpSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
} from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';

const repoRoot = path.resolve(import.meta.dirname, '../..');
const sandbox = mkdtempSync(path.join(tmpdir(), 'fixture-parity-mut-'));
const root = path.join(sandbox, 'repo');
cpSync(repoRoot, root, {
  recursive: true,
  filter: (src) =>
    !/\/(node_modules|\.git|coverage|\.next|evidence\/remediation-2026-12-06)(\/|$)/.test(src),
});
try {
  symlinkSync(path.join(repoRoot, 'node_modules'), path.join(root, 'node_modules'), 'dir');
} catch {
  /* the baseline assertion below fails loudly if resolution is broken */
}
process.on('exit', () => {
  try {
    rmSync(sandbox, { recursive: true, force: true });
  } catch {
    /* the OS reclaims tmpdir */
  }
});

const MIGRATION = 'supabase/migrations/20261121000000_enquiries_baseline.sql';

function run() {
  try {
    const out = execFileSync('node', ['scripts/db/fixture-parity.mjs'], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 300_000,
    });
    return { code: 0, out };
  } catch (err) {
    return { code: err.status ?? 1, out: `${err.stdout ?? ''}${err.stderr ?? ''}` };
  }
}

const results = [];
const baseline = run();
results.push({
  id: 'baseline',
  claim: 'parity passes when the fixture reconstructs production faithfully',
  code: baseline.code,
  ok: baseline.code === 0,
});
assert.equal(baseline.code, 0, 'baseline must pass or the mutants prove nothing');

for (const [id, find, replace, why] of [
  [
    'no-search-path',
    "set search_path = ''",
    '',
    'fixture stops pinning search_path, so the function no longer matches production',
  ],
  [
    'renamed',
    'function public.enquiry_metrics()',
    'function public.enquiry_metrics_x()',
    'fixture reconstructs the function under the wrong name',
  ],
]) {
  const abs = path.join(root, MIGRATION);
  const original = readFileSync(abs, 'utf8');
  assert.ok(original.includes(find), `anchor missing for ${id}`);
  try {
    writeFileSync(abs, original.replace(find, replace));
    const out = run();
    results.push({ id, claim: why, code: out.code, ok: out.code !== 0 });
  } finally {
    writeFileSync(abs, original, 'utf8');
  }
}

const survivors = results.filter((r) => !r.ok).map((r) => r.id);
const report = {
  ok: survivors.length === 0,
  suite: 'test:fixture-parity',
  mutations_run_against: 'a disposable copy of the repository, never the working tree',
  results,
  survivors,
  note:
    survivors.length === 0
      ? 'The parity check fails when the fixture diverges, so closing the red suite did not weaken it.'
      : 'The parity check does not detect divergence; the earlier failure was not fixed, only hidden.',
};
console.log(JSON.stringify(report, null, 2));
if (!report.ok) process.exitCode = 1;
