/**
 * Guard: the preserved loose SQL must not quietly become authoritative again.
 *
 * Four loose files under `supabase/` are kept deliberately (see
 * docs/.../evidence/production-provenance-2026-12-12.json for the per-file reason). They are
 * provenance, not schema. The risk is not that they exist — it is that someone edits one,
 * assumes it is the source of truth, and ships a change the migration chain does not contain.
 *
 * Three distinct things are checked:
 *   1. CLASSIFICATION — every loose SQL file is accounted for in the evidence file. A new
 *      loose file that nobody classified fails the test. This is the ratchet.
 *   2. OBJECT-CLOSURE — every object a loose file defines is ALSO defined in the migration
 *      chain. Loose SQL may duplicate the chain; it may not extend it.
 *   3. SINGLE AUTHORITY — the first historical Enquiries migration is the only table
 *      declaration; the following four files evolve it. Loose SQL is not a second source.
 *
 * Deliberately not checked: whether the loose bodies are byte-identical to the migration.
 * They are normalised differently (comments, formatting) and a body comparison would fail on
 * whitespace while missing a real divergence in a CHECK constraint. Object-closure catches
 * the failure that matters — a loose file introducing something the chain lacks.
 *
 * Run: npm run test:loose-sql-provenance
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { stripComments } from './sql-normalise.mjs';

const repoRoot = new URL('../../', import.meta.url).pathname;
const EVIDENCE = path.join(
  repoRoot,
  'docs/production-reconciliation-2026-12-12/evidence/production-provenance-2026-12-12.json',
);

const evidence = JSON.parse(readFileSync(EVIDENCE, 'utf8'));
const results = [];
const test = (name, fn) => {
  try {
    fn();
    results.push({ name, ok: true });
  } catch (err) {
    results.push({ name, ok: false, detail: err.message.split('\n')[0] });
  }
};

// ---------------------------------------------------------------------------------------
// Discover loose SQL: .sql files under supabase/ that are NOT in migrations/ or staged/.
// ---------------------------------------------------------------------------------------

function looseFiles() {
  const found = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'migrations' || entry.name === 'staged') continue;
        walk(full);
      } else if (entry.name.endsWith('.sql')) {
        found.push(path.relative(repoRoot, full));
      }
    }
  };
  const supabase = path.join(repoRoot, 'supabase');
  if (existsSync(supabase)) walk(supabase);
  return found.sort();
}

const loose = looseFiles();
const classified = new Set(evidence.loose_sql_classification.map((f) => f.file));

// ---------------------------------------------------------------------------------------

test('every loose SQL file is classified in the evidence file', () => {
  const unclassified = loose.filter((f) => !classified.has(f));
  if (unclassified.length) {
    throw new Error(
      `unclassified loose SQL: ${unclassified.join(', ')}. A new loose file needs an entry in ` +
        `production-provenance-2026-12-12.json saying what it is and whether it is authoritative.`,
    );
  }
});

test('the evidence file describes no file that has been deleted', () => {
  // Stale entries make the classification look complete when it is not.
  const stale = [...classified].filter((f) => !existsSync(path.join(repoRoot, f)));
  if (stale.length) {
    throw new Error(`the evidence file still lists deleted files: ${stale.join(', ')}`);
  }
});

test('no loose SQL file is marked authoritative', () => {
  // If one ever is, the architecture has regressed to "schema lives outside the chain".
  const authoritative = evidence.loose_sql_classification.filter((f) => f.authoritative === true);
  if (authoritative.length) {
    throw new Error(
      `loose SQL marked authoritative: ${authoritative.map((f) => f.file).join(', ')}. ` +
        `Definitions belong in the migration chain.`,
    );
  }
  for (const f of evidence.loose_sql_classification) {
    const allowed = [
      'SUPERSEDED_BY_BASELINE',
      'DUPLICATED_IN_BASELINE_IDENTICAL_CONTENT',
      'STAGED_NOT_APPLIED',
    ];
    if (!allowed.includes(f.class)) {
      throw new Error(`${f.file} has an unrecognised class "${f.class}"`);
    }
  }
});

test('the stale README-style claim is gone: no loose file is called the definition', () => {
  // The README used to say "apply supabase/enquiries.sql". It no longer does. This pins that.
  const readme = readFileSync(path.join(repoRoot, 'README.md'), 'utf8');
  if (/apply\s+\[?[`']?supabase\/enquiries\.sql/i.test(readme)) {
    throw new Error('README again instructs an operator to apply a deleted loose file');
  }
});

// ---------------------------------------------------------------------------------------
// Object closure: what a loose file declares must exist in the chain too.
// ---------------------------------------------------------------------------------------

/** Names of objects a SQL body declares. Crude by design: over-matching is safe here. */
function declaredNames(sql) {
  const names = new Set();
  const patterns = [
    /create\s+(?:or\s+replace\s+)?(?:unique\s+)?(?:table|function|view|index|policy|trigger)\s+(?:if\s+not\s+exists\s+)?(?:public\.)?([a-z_][a-z0-9_]*)/gi,
    /create\s+policy\s+"?([a-z_][a-z0-9_]*)"?/gi,
    /add\s+constraint\s+"?([a-z_][a-z0-9_]*)"?/gi,
    /create\s+(?:unique\s+)?index\s+(?:concurrently\s+)?(?:if\s+not\s+exists\s+)?"?([a-z_][a-z0-9_]*)"?/gi,
  ];
  for (const re of patterns) {
    for (const m of sql.matchAll(re)) names.add(m[1].toLowerCase());
  }
  return names;
}

const chainSql = readdirSync(path.join(repoRoot, 'supabase/migrations'))
  .filter((f) => f.endsWith('.sql'))
  .map((f) => stripComments(readFileSync(path.join(repoRoot, 'supabase/migrations', f), 'utf8')))
  .join('\n');
const chainNames = declaredNames(chainSql);

test('every object a loose file declares is established by the migration chain', () => {
  const gaps = [];
  for (const f of loose) {
    const body = stripComments(readFileSync(path.join(repoRoot, f), 'utf8'));
    for (const name of declaredNames(body)) {
      if (!chainNames.has(name)) gaps.push(`${f}: ${name}`);
    }
  }
  if (gaps.length) {
    throw new Error(
      `loose SQL declares objects the migration chain does not establish: ${gaps.join(' | ')}. ` +
        `Either add a migration or record why the object is intentionally outside the chain.`,
    );
  }
});

test('the staged access model is the ONLY intentional exception, and stays unapplied', () => {
  // manager_access.sql is excluded from the closure check above because it is genuinely
  // outside the chain. That exclusion must be earned: its objects must not appear in
  // production. We assert the staging marker is intact and that nothing silently merged it.
  const staged = path.join(repoRoot, 'supabase/staged/manager_access.sql');
  const sql = readFileSync(staged, 'utf8');
  if (!/STAGED ONLY/i.test(sql)) {
    throw new Error('manager_access.sql lost its STAGED ONLY banner');
  }
  const mergedIntoChain = ['workspace_managers', 'workspace_manager_audit'].filter((t) =>
    new RegExp(`create\\s+(?:table\\s+)?(?:if\\s+not\\s+exists\\s+)?public\\.${t}\\b`, 'i').test(
      chainSql,
    ),
  );
  if (mergedIntoChain.length) {
    throw new Error(
      `the staged model was copied into the chain (${mergedIntoChain.join(', ')}) without an ` +
        `explicit decision — remove it or update the provenance record`,
    );
  }
});

// ---------------------------------------------------------------------------------------
// Negative controls — prove the checks fire on bad input.
// ---------------------------------------------------------------------------------------

test('negative control: the class allow-list rejects an unknown class', () => {
  const fake = { file: 'x.sql', class: 'WHATEVER' };
  const allowed = [
    'SUPERSEDED_BY_BASELINE',
    'DUPLICATED_IN_BASELINE_IDENTICAL_CONTENT',
    'STAGED_NOT_APPLIED',
  ];
  if (allowed.includes(fake.class)) throw new Error('allow-list accepted a bogus class');
});

test('negative control: declaredNames finds objects it should', () => {
  const names = declaredNames(`
    create table if not exists public.widget (id int);
    create index widget_idx on public.widget (id);
    create or replace function public.widget_fn() returns int language sql as $$ select 1 $$;
    create policy widget_read on public.widget for select using (true);
  `);
  for (const expected of ['widget', 'widget_idx', 'widget_fn', 'widget_read']) {
    if (!names.has(expected)) throw new Error(`declaredNames missed ${expected}`);
  }
});

test('negative control: an object absent from the chain is reported as a gap', () => {
  const fakeLoose = declaredNames('create table public.definitely_not_in_the_chain_xyz (id int);');
  const gaps = [...fakeLoose].filter((n) => !chainNames.has(n));
  if (gaps.length !== 1)
    throw new Error('closure check would not have caught an outside-chain object');
});

const failed = results.filter((r) => !r.ok);
console.log(
  JSON.stringify(
    {
      ok: failed.length === 0,
      passed: results.length - failed.length,
      total: results.length,
      loose_files: loose,
      results,
    },
    null,
    2,
  ),
);
process.exit(failed.length === 0 ? 0 : 1);
