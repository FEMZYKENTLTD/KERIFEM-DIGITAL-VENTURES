/**
 * There must be exactly ONE definition of `public.enquiries` in the repository.
 *
 * This replaces `base-schema-parity.test.mjs`, which compared several hand-written copies of
 * the table and asserted they matched. That test was the right guard for the wrong
 * architecture: it kept three copies honest instead of removing the duplication that made
 * drift possible. Its own failure message said so once a migration existed:
 *
 *   "these migrations now create enquiries: 20261121000000_enquiries_baseline.sql — if that
 *    is intended, delete the hand-written copies... and remove this test"
 *
 * That is now done. `supabase/enquiries.sql` is deleted, both fixtures read the canonical
 * migration through `scripts/db/base-schema.mjs`, and this test enforces the invariant that
 * made the old one unnecessary: one definition, no transcriptions.
 *
 * What "one definition" means concretely: `create table ... enquiries` may appear only in the
 * baseline migration. Anywhere else — a fixture, a loose SQL file, a test helper — is a fork
 * waiting to happen, and fails here.
 *
 * Run: npm run test:base-schema-single-source
 */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { stripComments } from './sql-normalise.mjs';

const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');

const results = [];
const test = (name, fn) => {
  try {
    fn();
    results.push({ name, ok: true });
  } catch (err) {
    results.push({ name, ok: false, detail: err.message.split('\n')[0] });
  }
};

const CANONICAL = 'supabase/migrations/20261121000000_enquiries_baseline.sql';

/** Every .sql / .mjs / .ts file under the repo, excluding vendored and generated trees. */
function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (
      ['node_modules', '.git', '.next', 'coverage', 'dist', 'build', '.arena'].includes(entry.name)
    ) {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(sql|mjs|js|ts|tsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

const files = walk(repoRoot).filter((f) => {
  // Deliberately scanned: everything. Deliberately excluded: this test's own source, which
  // necessarily contains the search pattern.
  // This test file contains the pattern; base-schema.mjs locates the declaration by string
  // search, so it legitimately names the statement without declaring anything.
  return (
    !f.endsWith('base-schema-single-source.test.mjs') && !f.endsWith('scripts/db/base-schema.mjs')
  );
});

const declareRe = /create\s+table\s+(?:if\s+not\s+exists\s+)?public\.enquiries\b/i;

function declaresEnquiries(file) {
  const text = readFileSync(file, 'utf8');
  // For SQL, strip comments so a commented-out example is not a definition. For JS/TS the
  // definition lives inside a template literal, so comment-stripping is still safe: `--` is
  // not a JS comment marker, and `/*` blocks are matched anyway.
  const body = /\.sql$/.test(file) ? stripComments(text) : text;
  return declareRe.test(body);
}

const declaring = files.filter(declaresEnquiries).map((f) => path.relative(repoRoot, f));

test('exactly one file declares create table public.enquiries', () => {
  assert.deepEqual(
    declaring,
    [CANONICAL],
    `expected only ${CANONICAL} to declare the table, found: ${declaring.join(', ')}`,
  );
});

test('the canonical declaration is the baseline migration', () => {
  assert.ok(
    declaring.includes(CANONICAL),
    `the canonical baseline migration does not declare the table; declaring files: ${declaring.join(', ')}`,
  );
});

test('supabase/enquiries.sql no longer exists', () => {
  // Deleted because the baseline migration supersedes it. If it comes back, there are two
  // sources of truth again, which is the thing this test exists to prevent.
  let exists = true;
  try {
    statSync(path.join(repoRoot, 'supabase/enquiries.sql'));
  } catch {
    exists = false;
  }
  assert.equal(exists, false, 'supabase/enquiries.sql reappeared — it must not; use the migration');
});

test('the baseline declares all eight production columns', () => {
  const sql = stripComments(readFileSync(path.join(repoRoot, CANONICAL), 'utf8'));
  for (const col of [
    'id',
    'created_at',
    'payload',
    'notification',
    'notification_detail',
    'notification_message_id',
    'workflow_status',
    'deleted_at',
  ]) {
    assert.match(
      sql,
      new RegExp(`\\b${col}\\b`, 'i'),
      `baseline migration is missing column ${col}`,
    );
  }
});

test('fixtures import the shared module rather than restating the table', () => {
  for (const rel of [
    'scripts/backup/lib/shaped-db.mjs',
    'scripts/db/migration-sequence-check.mjs',
  ]) {
    const text = readFileSync(path.join(repoRoot, rel), 'utf8');
    assert.match(
      text,
      /from\s+['"]\.\.?\/(?:\.\.\/)?(?:db\/)?base-schema\.mjs['"]/,
      `${rel} must import from base-schema.mjs`,
    );
  }
});

test('this test can actually detect a second declaration', () => {
  // Negative control. The four assertions above would all pass on a repository where the
  // regex silently matched nothing, so prove the matcher works before trusting its silence.
  assert.equal(declareRe.test('create table public.enquiries (id uuid);'), true);
  assert.equal(declareRe.test('create table if not exists public.enquiries (id uuid);'), true);
  assert.equal(declareRe.test('create table public.enquiries_archive (id uuid);'), false);
  assert.equal(
    declareRe.test(stripComments('-- create table public.enquiries (id uuid);')),
    false,
    'a commented-out declaration must not count',
  );
});

const failed = results.filter((r) => !r.ok);
console.log(
  JSON.stringify(
    {
      ok: failed.length === 0,
      passed: results.length - failed.length,
      total: results.length,
      files_scanned: files.length,
      declaring,
      results,
    },
    null,
    2,
  ),
);
process.exit(failed.length === 0 ? 0 : 1);
