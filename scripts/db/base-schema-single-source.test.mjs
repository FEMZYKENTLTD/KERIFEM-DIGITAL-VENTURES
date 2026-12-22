/**
 * Guard the canonical Enquiries table declaration and its five-file migration history.
 *
 * `public.enquiries` is declared once by the first historical migration, then extended by
 * the following four migrations. Fixtures consume those exact files through
 * `scripts/db/base-schema.mjs`; this test prevents a second handwritten table definition
 * from drifting away from the deployable chain.
 *
 * Run: npm run test:base-schema-single-source
 */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { ENQUIRIES_HISTORY_MIGRATIONS } from './base-schema.mjs';
import { stripComments } from './sql-normalise.mjs';

const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const CANONICAL = ENQUIRIES_HISTORY_MIGRATIONS[0];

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

const files = walk(repoRoot).filter((file) => {
  // This test and the shared reader necessarily name the canonical declaration but do not
  // declare it; exclude them so the check counts actual SQL definitions.
  return (
    !file.endsWith('base-schema-single-source.test.mjs') &&
    !file.endsWith('scripts/db/base-schema.mjs')
  );
});

const declareRe = /create\s+table\s+(?:if\s+not\s+exists\s+)?public\.enquiries\b/i;
function declaresEnquiries(file) {
  const text = readFileSync(file, 'utf8');
  const body = /\.sql$/.test(file) ? stripComments(text) : text;
  return declareRe.test(body);
}

const declaring = files.filter(declaresEnquiries).map((file) => path.relative(repoRoot, file));
const results = [];
const test = (name, fn) => {
  try {
    fn();
    results.push({ name, ok: true });
  } catch (err) {
    results.push({ name, ok: false, detail: err.message.split('\n')[0] });
  }
};

test('only the first historical migration declares public.enquiries', () => {
  assert.deepEqual(
    declaring,
    [CANONICAL],
    `expected only ${CANONICAL} to declare the table, found: ${declaring.join(', ')}`,
  );
});

test('the five canonical history files exist in version order', () => {
  assert.equal(ENQUIRIES_HISTORY_MIGRATIONS.length, 5);
  assert.deepEqual(
    [...ENQUIRIES_HISTORY_MIGRATIONS].sort(),
    ENQUIRIES_HISTORY_MIGRATIONS,
    'Enquiries history files must remain in filename/version order',
  );
  for (const relative of ENQUIRIES_HISTORY_MIGRATIONS) {
    assert.ok(statSync(path.join(repoRoot, relative)).isFile(), `${relative} is missing`);
  }
});

test('the five migrations collectively declare every production Enquiries column', () => {
  const sql = stripComments(
    ENQUIRIES_HISTORY_MIGRATIONS.map((relative) =>
      readFileSync(path.join(repoRoot, relative), 'utf8'),
    ).join('\n'),
  );
  for (const column of [
    'id',
    'created_at',
    'payload',
    'notification',
    'notification_detail',
    'notification_message_id',
    'workflow_status',
    'deleted_at',
  ]) {
    assert.match(sql, new RegExp(`\\b${column}\\b`, 'i'), `history is missing ${column}`);
  }
});

test('the deleted consolidated pseudo-baseline stays absent', () => {
  const oldBaseline = '20261121000000_enquiries_baseline.sql';
  assert.ok(
    !readdirSync(path.join(repoRoot, 'supabase/migrations')).includes(oldBaseline),
    `${oldBaseline} must not return alongside the five historical migrations`,
  );
});

test('supabase/enquiries.sql is not a second table definition', () => {
  let exists = true;
  try {
    statSync(path.join(repoRoot, 'supabase/enquiries.sql'));
  } catch {
    exists = false;
  }
  assert.equal(exists, false, 'supabase/enquiries.sql reappeared; keep one migration source');
});

test('base-schema fixture imports the shared migration-history reader', () => {
  const shapedDb = readFileSync(path.join(repoRoot, 'scripts/backup/lib/shaped-db.mjs'), 'utf8');
  assert.match(
    shapedDb,
    /from\s+['"]\.\.?\/(?:\.\.\/)?(?:db\/)?base-schema\.mjs['"]/,
    'shaped-db.mjs must build its Enquiries base from base-schema.mjs',
  );
});

test('fresh-install replay does not pre-create Enquiries outside its migration history', () => {
  const sequenceCheck = readFileSync(
    path.join(repoRoot, 'scripts/db/migration-sequence-check.mjs'),
    'utf8',
  );
  assert.doesNotMatch(sequenceCheck, /enquiriesFullSql|ENQUIRIES_HISTORY_MIGRATIONS/);
  assert.match(sequenceCheck, /readdirSync\(DIR\)[\s\S]*?\.sort\(\)/);
});

test('this test detects real and commented-out table declarations correctly', () => {
  assert.equal(declareRe.test('create table public.enquiries (id uuid);'), true);
  assert.equal(declareRe.test('create table if not exists public.enquiries (id uuid);'), true);
  assert.equal(declareRe.test('create table public.enquiries_archive (id uuid);'), false);
  assert.equal(declareRe.test(stripComments('-- create table public.enquiries (id uuid);')), false);
});

const failed = results.filter((result) => !result.ok);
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
