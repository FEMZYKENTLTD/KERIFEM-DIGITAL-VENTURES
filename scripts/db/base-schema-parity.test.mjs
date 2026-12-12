/**
 * Keep the definition of the base `enquiries` table from silently diverging.
 *
 * The problem this addresses.
 *
 * The `enquiries` table is the base of the application schema, and no migration creates
 * it. Production's ledger records `create_private_enquiries` (20261121150119) for which the
 * repository has no migration file; the definition lives in `supabase/enquiries.sql`
 * instead. That file is not a migration, is not applied by any script, and is not in the
 * ledger.
 *
 * Because of that, two test fixtures each hand-write their own copy of the table:
 * `scripts/backup/lib/shaped-db.mjs` and `scripts/db/migration-sequence-check.mjs`. Both
 * copies currently match `supabase/enquiries.sql` and match production's 8 columns, which
 * was verified by a read-only catalog query on 2026-12-12.
 *
 * Three copies with nothing comparing them is how a schema quietly forks: someone adds a
 * column to one, the tests keep passing because they use a different copy, and the
 * divergence is discovered in production.
 *
 * This test makes the copies comparable. It does not fix the underlying structural problem
 * — `enquiries` still has no migration — but it stops the copies drifting while that
 * decision is made.
 *
 * Run: npm run test:base-schema-parity
 */
import assert from 'node:assert/strict';
import * as fsModule from 'node:fs';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');

/**
 * Text between the opening paren of a create-table and its matching close. Locating the
 * close by newline assumes the `);` sits at column 0, but inside a template literal it is
 * indented, which made an earlier version of this file treat column lines as tokens and
 * report a bogus divergence. Count parens instead.
 */
function blockBody(sql, start) {
  const open = sql.indexOf('(', start);
  let depth = 0;
  for (let i = open; i < sql.length; i += 1) {
    if (sql[i] === '(') depth += 1;
    else if (sql[i] === ')') {
      depth -= 1;
      if (depth === 0) return sql.slice(open + 1, i);
    }
  }
  throw new Error('unbalanced parentheses in create table block');
}

/**
 * Column names in the order declared, for a `create table public.enquiries (...)` block.
 * Deliberately simple: this compares column NAMES, which is the thing that drifts first
 * and the thing a missing column breaks loudly. Types are compared separately below.
 */
function columnsFromCreateTable(sql, source) {
  const start = sql.search(/create table (?:public\.)?enquiries\s*\(/i);
  assert.notEqual(start, -1, `${source} does not contain a create table for enquiries`);
  const body = blockBody(sql, start);
  const columns = [];
  for (const rawLine of body.split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('--')) continue;
    if (/^(constraint|primary key|unique|check|foreign key)\b/i.test(line)) continue;
    // A column line starts with an identifier; a table-level constraint does not.
    const m = line.match(/^([a-z_][a-z0-9_]*)\s+(.+?),?$/i);
    if (m) columns.push(m[1].toLowerCase());
  }
  return columns;
}

/** Normalise a declared SQL type so `timestamptz` and `timestamp with time zone` compare. */
function normaliseType(t) {
  const s = t.toLowerCase().replace(/\s+/g, ' ').trim();
  const map = {
    timestamptz: 'timestamp with time zone',
    timestamptz_: 'timestamp with time zone',
    varchar: 'character varying',
  };
  return map[s] ?? s;
}

/** Column name -> normalised type, for a create-table block. */
function typesFromCreateTable(sql) {
  const start = sql.search(/create table (?:public\.)?enquiries\s*\(/i);
  const body = blockBody(sql, start);
  const out = {};
  for (const rawLine of body.split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('--')) continue;
    if (/^(constraint|primary key|unique|check|foreign key)\b/i.test(line)) continue;
    // Take the declared type as the run of type-ish words right after the name, stopping
    // at the first constraint keyword. `timestamptz not null default now()` -> `timestamptz`.
    const m = line.match(/^([a-z_][a-z0-9_]*)\s+(.+?),?$/i);
    if (!m) continue;
    const typeWords = m[2]
      .split(/\s+/)
      .filter((w) => !/^(not|null|default|primary|references|check|unique|collate)$/i.test(w));
    const base = typeWords.slice(0, 2).join(' ').replace(/\(.*$/, '').trim();
    out[m[1].toLowerCase()] = normaliseType(base);
  }
  return out;
}

const SOURCES = {
  'supabase/enquiries.sql': readFileSync(path.join(repoRoot, 'supabase/enquiries.sql'), 'utf8'),
  'scripts/backup/lib/shaped-db.mjs': readFileSync(
    path.join(repoRoot, 'scripts/backup/lib/shaped-db.mjs'),
    'utf8',
  ),
  'scripts/db/migration-sequence-check.mjs': readFileSync(
    path.join(repoRoot, 'scripts/db/migration-sequence-check.mjs'),
    'utf8',
  ),
};

/**
 * Production's column list, read-only, from
 * information_schema.columns on project enhvqlqsuulfjyvmqxxv, 2026-12-12.
 * Recorded here so the test also catches the case where all three local copies drift
 * together, away from production.
 */
const PRODUCTION_COLUMNS = [
  'id',
  'created_at',
  'payload',
  'notification',
  'notification_detail',
  'notification_message_id',
  'workflow_status',
  'deleted_at',
];

const results = [];
const test = (name, fn) => {
  try {
    fn();
    results.push({ name, ok: true });
  } catch (err) {
    results.push({ name, ok: false, detail: err.message.split('\n')[0] });
  }
};

test('every copy declares the same columns, in the same order', () => {
  const reference = columnsFromCreateTable(
    SOURCES['supabase/enquiries.sql'],
    'supabase/enquiries.sql',
  );
  assert.ok(reference.length > 0, 'reference copy has no columns');
  for (const [file, sql] of Object.entries(SOURCES)) {
    const cols = columnsFromCreateTable(sql, file);
    assert.deepEqual(
      cols,
      reference,
      `${file} column list differs from supabase/enquiries.sql\n` +
        `  reference: ${reference.join(', ')}\n  actual:    ${cols.join(', ')}`,
    );
  }
});

test('every copy matches the columns production actually has', () => {
  // If all three local copies drifted together, the test above would still pass. This
  // one compares against the live schema as read on 2026-12-12.
  for (const [file, sql] of Object.entries(SOURCES)) {
    const cols = columnsFromCreateTable(sql, file);
    assert.deepEqual(
      cols,
      PRODUCTION_COLUMNS,
      `${file} no longer matches production's enquiries columns\n` +
        `  production:  ${PRODUCTION_COLUMNS.join(', ')}\n  ${file}: ${cols.join(', ')}`,
    );
  }
});

test('declared column types agree across copies', () => {
  const ref = typesFromCreateTable(SOURCES['supabase/enquiries.sql']);
  for (const [file, sql] of Object.entries(SOURCES)) {
    const t = typesFromCreateTable(sql);
    for (const [col, type] of Object.entries(ref)) {
      assert.equal(
        t[col],
        type,
        `${file}: column ${col} is declared ${t[col] ?? '(absent)'}, reference says ${type}`,
      );
    }
  }
});

test('no migration creates enquiries, and this test says so rather than hiding it', () => {
  // A regression here would mean someone added a migration for enquiries WITHOUT removing
  // the loose definitions -- producing a genuinely ambiguous record of where the table
  // comes from. If this test starts failing because a migration was added, delete the
  // duplicated copies and this test together; that is the correct fix, not a waiver.
  const { readdirSync } = fsModule;
  const dir = path.join(repoRoot, 'supabase/migrations');
  const creators = readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .filter((f) =>
      /create table (?:if not exists )?(?:public\.)?enquiries\b/i.test(
        readFileSync(path.join(dir, f), 'utf8'),
      ),
    );
  assert.deepEqual(
    creators,
    [],
    `these migrations now create enquiries: ${creators.join(', ')} — if that is intended, ` +
      `delete the hand-written copies in supabase/enquiries.sql and the two fixtures, and ` +
      `remove this test`,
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
