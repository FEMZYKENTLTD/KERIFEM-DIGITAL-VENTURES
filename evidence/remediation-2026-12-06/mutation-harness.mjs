/**
 * Mutation tests for B1-B4: prove each restore fix is actually load bearing.
 *
 * WHY THIS EXISTS.
 *
 * The previous verification round reported a fully green board while B1, B2 and B3 were all
 * live defects. The suites were green because none of them asserted the property in question,
 * not because the property held. A test that has never been shown to FAIL on the defect it
 * claims to cover is evidence of nothing.
 *
 * Each case below mechanically reverts one fix, runs the suite that is supposed to notice, and
 * requires that suite to go RED. A surviving mutant means the coverage claim for that blocker
 * is withdrawn, not that the blocker is unimportant.
 *
 * The mutation runs against a disposable copy of the repository, never the working tree. The
 * original in-place approach relied on a `finally` to restore the file, and `finally` does not
 * run on SIGINT/SIGTERM/SIGKILL -- an interrupted run would leave the tree holding a
 * deliberately broken replayer, where the next unrelated command would fail and a developer
 * could commit it. Copying first makes that structurally impossible.
 *
 * Run: npm run test:mutation-b1-b4
 */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, cpSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';

const repoRoot = path.resolve(import.meta.dirname, '../..');

const sandbox = mkdtempSync(path.join(tmpdir(), 'mutation-b1b4-'));
const root = path.join(sandbox, 'repo');
cpSync(repoRoot, root, {
  recursive: true,
  filter: (src) =>
    !/\/(node_modules|\.git|coverage|\.next|evidence\/remediation-2026-12-06)(\/|$)/.test(src),
});
// ESM ignores NODE_PATH, so the copy must SEE a node_modules. Symlink rather than copy:
// it keeps the sandbox creation fast and guarantees the child runs against the same
// dependency tree as the real repository, so a mutant cannot pass because of a different
// pglite version.
try {
  symlinkSync(path.join(repoRoot, 'node_modules'), path.join(root, 'node_modules'), 'dir');
} catch {
  /* if it cannot be linked the baseline assertion below will fail loudly, not silently */
}
process.on('exit', () => {
  try {
    rmSync(sandbox, { recursive: true, force: true });
  } catch {
    /* best effort: the OS reclaims tmpdir anyway */
  }
});

const REPLAY = 'scripts/backup/lib/replay.mjs';
const USABILITY = 'scripts/backup/test/restore-usability.test.mjs';
const results = [];

/** Run a suite inside the sandbox copy; never throws on a non-zero exit. */
function runSuite(file, pattern) {
  const args = ['--test'];
  if (pattern) args.push(`--test-name-pattern=${pattern}`);
  args.push(file);
  try {
    const out = execFileSync('node', args, {
      cwd: root,
      env: {
        ...process.env,
        // The sandbox copy has no node_modules of its own; let the child resolve packages
        // (pglite, tsx, ...) from the real install rather than duplicating ~200MB per run.
        NODE_PATH: path.join(repoRoot, 'node_modules'),
      },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 600_000,
    });
    const pass = Number((out.match(/^# pass (\d+)$/m) ?? [])[1] ?? -1);
    const fail = Number((out.match(/^# fail (\d+)$/m) ?? [])[1] ?? -1);
    return { code: 0, pass, fail };
  } catch (err) {
    const out = `${err.stdout ?? ''}${err.stderr ?? ''}`;
    const pass = Number((out.match(/^# pass (\d+)$/m) ?? [])[1] ?? -1);
    const fail = Number((out.match(/^# fail (\d+)$/m) ?? [])[1] ?? -1);
    return { code: err.status ?? 1, pass, fail };
  }
}

/** Apply a textual mutation to REPLAY in the sandbox, run, then always restore the copy. */
function withMutation(find, replace, fn) {
  const abs = path.join(root, REPLAY);
  const original = readFileSync(abs, 'utf8');
  assert.ok(
    original.includes(find),
    `mutation anchor not present in ${REPLAY}: ${JSON.stringify(find.slice(0, 70))}`,
  );
  try {
    writeFileSync(abs, original.replace(find, replace), 'utf8');
    return fn();
  } finally {
    writeFileSync(abs, original, 'utf8');
  }
}

/**
 * Each case reverts ONE fix and names the suite that must notice.
 *
 * `mustFail` is true for every case, including the control: a control that is "expected to
 * survive" would be indistinguishable from a vacuous test.
 */
const CASES = [
  {
    id: 'B1',
    claim: 'sequence state is restored, so the first post-restore insert gets a fresh id',
    pattern: 'B1',
    find: 'export async function restoreSequenceState(db, dump, { log = () => {}, counts = {} } = {}) {',
    replace:
      'export async function restoreSequenceState(db, dump, { log = () => {}, counts = {} } = {}) {\n  return { restored: [], problems: [] }; // MUTANT',
  },
  {
    id: 'B1b',
    claim: 'identity columns are bound to the captured sequence, not a duplicate implicit one',
    // Must include `identity` too: the tests that observe the reconciliation are named
    // `identity: ...`, and a pattern of 'B1' alone silently excluded them -- the mutant
    // survived a harness run that looked green for that reason.
    pattern: 'B1|identity',
    // Skip the whole reconciliation step. Note this is NOT the same as B1c: skipping the
    // step leaves the identity intact but named x_id_seq1 with no captured state; B1c
    // degrades the column itself.
    find: '        const actual = (',
    replace: '        if (1) continue; // MUTANT\n        const actual = (',
  },
  {
    id: 'B1c-identity-contract',
    claim: 'identity columns keep attidentity; the fix does not degrade them to a nextval default',
    pattern: 'identity|B1',
    // The ORIGINAL B1b fix: drop identity and substitute default nextval(...). It produced
    // correct ids and a different contract, and passed every structure check because the
    // comparison ignored attidentity. Re-introducing it must be detected.
    find: "        const actualName = String(actual).split('.').pop();",
    replace:
      '        await db.exec(`alter table ${tbl} alter column ${col} drop identity if exists;`);\n' +
      '        await db.exec(`alter table ${tbl} alter column ${col} set default nextval(${quoteLiteral(`${seq.schema}.${seq.name}`)}::regclass);`);\n' +
      "        const actualName = String(actual).split('.').pop();",
  },
  {
    id: 'B2',
    claim: 'a failed replay is atomic: no partial rows are left committed',
    pattern: 'B2',
    // Must match replayData's guard, not replayRestore's bare BEGIN. The first version of
    // this mutant matched the wrong one, so it disabled the whole-restore transaction while
    // replayData's own atomicity was left intact -- and the harness reported a survivor that
    // was really a mis-targeted mutant.
    find: "if (!joinExisting) await db.exec('begin');",
    replace: "if (false) await db.exec('begin'); // MUTANT",
  },
  {
    id: 'B3',
    claim: 'a trigger that cannot be re-enabled fails the restore instead of logging a warning',
    pattern: 'B3',
    find: '  if (failures.length) {',
    replace: '  if (false && failures.length) { // MUTANT',
  },
  {
    id: 'B3b',
    claim:
      "a trigger's original tgenabled state is captured and restored, not overwritten with 'O'",
    pattern: 'B3',
    // NOT `enableClause` -> "enable trigger": that mutant is EQUIVALENT, because a trigger
    // whose captured state is 'D' is guarded by `if (!trg.changed) continue` and never reaches
    // enableClause at all, so mutating that branch changes no observable behaviour. Mutating
    // an unreachable branch proves nothing. The reachable defect is losing the state during
    // CAPTURE, which is what the original code did -- it re-enabled everything unconditionally.
    find: '      `select t.relname as tbl, trg.tgname, trg.tgenabled',
    replace: "      `select t.relname as tbl, trg.tgname, 'O' as tgenabled",
  },
  {
    id: 'B4',
    claim: 'an unordered foreign-key cycle fails the replay instead of guessing an order',
    pattern: 'B4',
    find: '      const err = new Error(',
    replace: '      break; // MUTANT: fall back to name order\n      const err = new Error(',
  },
  {
    id: 'B4-control',
    claim: 'the valid-order test is not vacuous: destroying ordering must fail it',
    pattern: 'B4',
    find: '  const ordered = [];',
    replace:
      "  throw Object.assign(new Error('mutant'), { code: 'FK_CYCLE' }); // MUTANT\n  const ordered = [];",
  },
];

// --- baseline ------------------------------------------------------------------------------

{
  const baseline = runSuite(USABILITY);
  results.push({
    id: 'baseline',
    claim: 'the usability suite passes when nothing is mutated',
    mutation: 'none',
    code: baseline.code,
    pass: baseline.pass,
    fail: baseline.fail,
    ok: baseline.code === 0 && baseline.fail === 0,
  });
  assert.equal(
    baseline.code,
    0,
    `baseline must pass or the mutants below prove nothing (pass=${baseline.pass} fail=${baseline.fail})`,
  );
}

// --- mutants -------------------------------------------------------------------------------

for (const testCase of CASES) {
  const run = withMutation(testCase.find, testCase.replace, () =>
    runSuite(USABILITY, testCase.pattern),
  );
  results.push({
    id: testCase.id,
    claim: testCase.claim,
    mutation: testCase.replace.split('\n')[0].slice(0, 90),
    code: run.code,
    pass: run.pass,
    fail: run.fail,
    ok: run.code !== 0,
  });
}

const survivors = results.filter((r) => !r.ok).map((r) => r.id);
const report = {
  ok: survivors.length === 0,
  suite: USABILITY,
  source: REPLAY,
  mutations_run_against: 'a disposable copy of the repository, never the working tree',
  results,
  survivors,
  note:
    survivors.length === 0
      ? 'Every B1-B4 fix has a suite that fails when the fix is reverted.'
      : 'A surviving mutant means the stated coverage for that blocker is withdrawn.',
};
console.log(JSON.stringify(report, null, 2));
if (!report.ok) process.exitCode = 1;
