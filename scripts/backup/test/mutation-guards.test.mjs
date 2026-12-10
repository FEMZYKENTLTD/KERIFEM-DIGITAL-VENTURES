/**
 * Mutation tests: prove the security guarantees are actually load bearing.
 *
 * A green suite proves the code passes its own tests. It does not prove those tests
 * would notice if the protection were removed. Each case below deliberately breaks
 * one guarantee and asserts the suite reports it -- so a future refactor that
 * accidentally makes a check vacuous fails here rather than passing silently.
 *
 * These run the real assertions from the other suites, against mutated inputs. They
 * are slower than a unit test by design: a mutation test that does not execute the
 * real code proves nothing.
 *
 * Run: npm run test:mutation-guards
 */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, copyFileSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../..');
const results = [];

/** Run a script and return {code, out}; never throws on a non-zero exit. */
function run(script, args = []) {
  try {
    const out = execFileSync('node', [script, ...args], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 600_000,
    });
    return { code: 0, out };
  } catch (err) {
    return { code: err.status ?? 1, out: `${err.stdout ?? ''}${err.stderr ?? ''}` };
  }
}

const test = (name, fn) => {
  try {
    fn();
    results.push({ name, ok: true });
  } catch (err) {
    results.push({ name, ok: false, detail: err.message.split('\n')[0] });
  }
};

/** Temporarily replace a file, run, then always restore it. */
function withMutatedFile(relPath, transform, fn) {
  const abs = path.join(root, relPath);
  const backup = path.join(mkdtempSync(path.join(tmpdir(), 'mut-')), 'orig');
  copyFileSync(abs, backup);
  try {
    writeFileSync(abs, transform(readFileSync(abs, 'utf8')));
    return fn();
  } finally {
    copyFileSync(backup, abs);
  }
}

// --- the preflight ---------------------------------------------------------

test('preflight passes unmodified (baseline)', () => {
  const { code } = run('scripts/backup/migration-preflight.mjs');
  assert.equal(
    code,
    0,
    'baseline preflight should pass, otherwise the mutants below prove nothing',
  );
});

test('preflight FAILS when the revocation is removed from 000008', () => {
  const { code, out } = withMutatedFile(
    'supabase/migrations/20261201000008_site_analytics_purge_hardening.sql',
    (s) => s.replace(/revoke[^;]+;/g, 'select 1;'),
    () => run('scripts/backup/migration-preflight.mjs'),
  );
  assert.equal(code, 1, 'removing the REVOKE must fail the preflight');
  assert.match(
    out,
    /anon cannot execute purge/,
    `expected the anon-execution check to fail: ${out.slice(-300)}`,
  );
});

test('preflight FAILS when 000009 over-revokes a table the app reads', () => {
  // The realistic over-correction: someone adds a customer table to the
  // server-only list. Every other grant keeps the total count above zero, so only
  // a per-relation assertion can catch it.
  const { code, out } = withMutatedFile(
    'supabase/migrations/20261201000009_anon_privilege_hardening.sql',
    (s) =>
      s.replace(
        "'site_analytics_events','site_analytics_sessions','enquiries'",
        "'site_analytics_events','site_analytics_sessions','enquiries','growth_prospects','growth_documents','growth_tasks'",
      ),
    () => run('scripts/backup/migration-preflight.mjs'),
  );
  assert.equal(code, 1, 'over-revoking authenticated must fail the preflight');
  assert.match(
    out,
    /authenticated still has SELECT/,
    `expected the per-relation grant check: ${out.slice(-300)}`,
  );
});

// --- the restore path ------------------------------------------------------

test('restore scenarios FAIL when the ACL reset is removed', () => {
  // Without resetting ACLs to zero first, a Supabase target's default privileges
  // leave every restored table with ALL -- including TRUNCATE -- so the restore grants
  // more than the backup contained.
  const { code, out } = withMutatedFile(
    'scripts/backup/lib/replay.mjs',
    (s) =>
      s.replace(
        /revoke all on \$\{ident\(table\.schemaName\)\}/,
        'select 1 from ${ident(table.schemaName)}',
      ),
    () => run('scripts/backup/test/logical-scenarios.test.mjs'),
  );
  assert.equal(code, 1, 'removing the ACL reset must fail the scenarios suite');
  assert.match(
    out,
    /privileges match the manifest|production-shaped/,
    `expected a privilege failure: ${out.slice(-300)}`,
  );
});

test('restore scenarios FAIL when view options are dropped', () => {
  const { code, out } = withMutatedFile(
    'scripts/backup/lib/replay.mjs',
    (s) =>
      s.replace(
        "const withOptions = options ? ` with (${options})` : '';",
        "const withOptions = '';",
      ),
    () => run('scripts/backup/test/logical-scenarios.test.mjs'),
  );
  assert.equal(code, 1, 'dropping view options must fail the scenarios suite');
  assert.match(
    out,
    /security_invoker|view options/,
    `expected a view-options failure: ${out.slice(-300)}`,
  );
});

test('the drill FAILS when a statement is skipped during replay', () => {
  // Remove the function a view depends on, so the view cannot be replayed. The
  // replayer records the skip rather than throwing, so without the skipped[]
  // assertion the drill would report every comparison green.
  const { code, out } = withMutatedFile(
    'scripts/backup/lib/replay.mjs',
    (s) =>
      // make one function fail to create, deterministically
      s.replace(
        'await db.exec(fn.definition);',
        'if (/touch/.test(String(fn.signature))) throw new Error("simulated failure");\n        await db.exec(fn.definition);',
      ),
    () => run('scripts/backup/logical-backup.mjs', ['--self-test']),
  );
  assert.equal(code, 1, 'a skipped statement must fail the drill');
  assert.match(
    out,
    /skipped|no statement was skipped/,
    `expected the skip assertion to fire: ${out.slice(-400)}`,
  );
});

test('permission matrix FAILS when anon is re-granted TRUNCATE', () => {
  // The matrix must read live privilege state. Re-granting TRUNCATE inside the
  // shaped database is exactly the regression the security migrations prevent, so the
  // matrix has to report it.
  const { code, out } = withMutatedFile(
    'scripts/backup/lib/shaped-db.mjs',
    (s) =>
      s.replace(
        '  return { db, failures };',
        `  if (applySecurity) {
    for (const t of (await db.query("select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r'")).rows) {
      await db.exec(\`grant truncate on public.\${t.relname} to anon\`);
    }
  }
  return { db, failures };`,
      ),
    () => run('scripts/db/permission-matrix.mjs'),
  );
  assert.equal(code, 1, 'a re-granted TRUNCATE must fail the matrix');
  assert.match(
    out,
    /truncate|destructive/,
    `expected a destructive-privilege failure: ${out.slice(-400)}`,
  );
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
