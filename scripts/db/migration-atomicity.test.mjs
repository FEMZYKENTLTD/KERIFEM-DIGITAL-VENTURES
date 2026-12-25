/**
 * Atomicity tests for the migration set.
 *
 * Two questions, both answered by experiment rather than by reading the SQL:
 *
 *   1. If a migration fails part-way, does it leave the schema half-changed?
 *   2. If it does, can the next attempt tell the database is in a state no migration
 *      produced?
 *
 * Those are the properties that turn a failed migration into an incident. A migration
 * wrapped in an explicit transaction fails cleanly: the database is exactly where it was,
 * and a retry starts from the same place. An unwrapped one leaves objects behind, so the
 * retry fails for a different reason than the first attempt did, and the schema is now
 * something neither the code nor the migrations describe.
 *
 * This file is deliberately not a "run every migration twice and see" check. Re-running a
 * migration that creates tables is *expected* to fail; that is not a defect. The defect is
 * a failure that leaves debris.
 *
 * Run: npm run test:migration-atomicity
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { ENQUIRIES_HISTORY_MIGRATIONS } from './base-schema.mjs';

const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const MIGRATIONS = path.join(repoRoot, 'supabase/migrations');
const HISTORICAL_ENQUIRIES_FILES = new Set(
  ENQUIRIES_HISTORY_MIGRATIONS.map((file) => path.basename(file)),
);

const results = [];
const test = async (name, fn) => {
  try {
    await fn();
    results.push({ name, ok: true });
  } catch (err) {
    results.push({ name, ok: false, detail: err.message.split('\n')[0] });
  }
};

/**
 * A database shaped like Supabase: the migrations reference `auth.uid()`, `storage.*` and
 * roles that a bare PGlite instance does not have. Using the project's own scaffold keeps
 * this test measuring migration behaviour rather than schema scaffolding.
 */
async function freshDb() {
  const { shapedScaffold } = await import('../backup/lib/shaped-db.mjs');
  return shapedScaffold({ includeBaseSchema: false });
}

/** Count the relations a database actually contains. */
async function relationCount(db) {
  const { rows } = await db.query(
    `select count(*)::int as n from pg_class c
       join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind in ('r','v','m','p')`,
  );
  return rows[0].n;
}

/**
 * Apply a migration the way a runner without transaction wrapping would: statement by
 * statement, failing part-way, then count what was left behind.
 *
 * Why statement-by-statement: PGlite's `exec()` wraps a multi-statement string in an
 * implicit transaction, so passing the whole file to `exec` makes *any* file atomic and
 * would hide the very property under test. Per-statement execution deliberately models a
 * runner that does not wrap the file in a transaction; this local probe does not establish
 * whether Supabase's runner adds transaction boundaries. The explicit wrappers remain a
 * repository-level safeguard, while the five historical files are kept verbatim and
 * reported as an exception until provider behavior is confirmed.
 */
async function debrisAfterFailure(sql, failAfter) {
  const db = await freshDb();
  const before = await relationCount(db);
  const statements = splitStatements(sql);
  let executed = 0;
  let failed = false;
  try {
    for (const statement of statements) {
      // Inject the failure *inside* the statement's own transaction when there is one,
      // so a wrapped migration is observed failing mid-flight rather than after commit.
      const withFailure =
        failAfter !== undefined && executed === failAfter - 1 && /^begin\b/i.test(statement)
          ? statement.replace(/\bcommit\s*$/i, 'select 1/0;\ncommit')
          : statement;
      await db.exec(`${withFailure};`);
      executed += 1;
      if (failAfter !== undefined && executed === failAfter && withFailure === statement) {
        throw new Error('injected failure');
      }
    }
  } catch {
    failed = true;
  }
  // If a transaction was left open by the injected failure, close it out so the count
  // observes committed state rather than an uncommitted session.
  try {
    await db.exec('rollback;');
  } catch {
    /* no transaction open */
  }
  let after = before;
  try {
    after = await relationCount(db);
  } catch {
    after = before; // a dead session cannot be counted; treat as no evidence of debris
  }
  try {
    await db.close();
  } catch {
    /* already closed by the error */
  }
  return { failed, before, after, debris: after - before, executed };
}

/**
 * Split SQL into statements, keeping a `begin ... commit` block as ONE statement.
 *
 * A naive split on `;` tears a transaction in half: `begin;` alone is not a meaningful
 * statement and the body then executes outside the transaction, which is exactly the
 * behaviour we are trying to distinguish. Strings and comments are skipped so a semicolon
 * inside a literal does not split.
 */
function splitStatements(sql) {
  const out = [];
  let current = '';
  let inString = false;
  let inLineComment = false;
  for (let i = 0; i < sql.length; i += 1) {
    const ch = sql[i];
    const next = sql[i + 1];
    if (inLineComment) {
      current += ch;
      if (ch === '\n') inLineComment = false;
      continue;
    }
    if (!inString && ch === '-' && next === '-') {
      inLineComment = true;
      current += ch;
      continue;
    }
    if (ch === "'") {
      inString = !inString;
      current += ch;
      continue;
    }
    if (!inString && ch === ';') {
      const trimmed = current.trim();
      if (trimmed) out.push(trimmed);
      current = '';
      continue;
    }
    current += ch;
  }
  const tail = current.trim();
  if (tail) out.push(tail);

  // Re-join an explicit transaction into a single unit.
  const merged = [];
  let buffer = null;
  for (const stmt of out) {
    const startsTx = /^begin\b/i.test(stmt);
    const endsTx = /\bcommit\b/i.test(stmt);
    if (buffer !== null) {
      buffer += `;\n${stmt}`;
      if (endsTx) {
        merged.push(buffer);
        buffer = null;
      }
      continue;
    }
    if (startsTx && !endsTx) {
      buffer = stmt;
      continue;
    }
    merged.push(stmt);
  }
  if (buffer !== null) merged.push(buffer);
  return merged;
}

// --- the hazard, then the guarantee ---------------------------------------

await test('only the source-faithful Enquiries history is exempt from explicit wrappers', async () => {
  const { readdirSync } = await import('node:fs');
  const files = readdirSync(MIGRATIONS).filter((file) => file.endsWith('.sql'));
  const unwrapped = files.filter((file) => {
    const sql = readFileSync(path.join(MIGRATIONS, file), 'utf8');
    return !/^\s*begin\s*;/im.test(sql) || !/\bcommit\s*;\s*$/im.test(sql.trim());
  });
  assert.deepEqual(
    unwrapped.sort(),
    [...HISTORICAL_ENQUIRIES_FILES].sort(),
    'only the five verbatim archived Enquiries migrations may lack explicit wrappers',
  );
});

await test('an injected mid-file failure exposes the unwrapped initial Enquiries migration risk', async () => {
  const firstHistoryFile = path.basename(ENQUIRIES_HISTORY_MIGRATIONS[0]);
  const sql = readFileSync(path.join(MIGRATIONS, firstHistoryFile), 'utf8');
  const outcome = await debrisAfterFailure(sql, 1);
  assert.equal(outcome.failed, true, 'the injected failure must occur');
  assert.ok(
    outcome.debris > 0,
    'the archived unwrapped migration should leave its first created object in this statement-by-statement model',
  );
});

await test('wrapping that same work in a transaction leaves nothing behind', async () => {
  // A minimal, self-contained demonstration of the mechanism, independent of the
  // migration file's own splitting rules: two tables created, then a failure, inside one
  // explicit transaction.
  const { shapedScaffold } = await import('../backup/lib/shaped-db.mjs');
  const db = await shapedScaffold();
  const count = async () =>
    (
      await db.query(
        `select count(*)::int n from pg_class c join pg_namespace n on n.oid=c.relnamespace
          where n.nspname='public' and c.relname in ('atomicity_probe_a','atomicity_probe_b')`,
      )
    ).rows[0].n;

  let failed = false;
  try {
    await db.exec('begin;');
    await db.exec('create table atomicity_probe_a (id int);');
    await db.exec('create table atomicity_probe_b (id int);');
    await db.exec('select 1/0;');
    await db.exec('commit;');
  } catch {
    failed = true;
    await db.exec('rollback;').catch(() => {});
  }
  const after = await count();
  await db.close();

  assert.equal(failed, true, 'the injected failure must actually fail');
  assert.equal(after, 0, `a transaction must roll back both tables, found ${after}`);
});

await test('all 25 non-historical migrations retain explicit transaction wrappers', async () => {
  const { readdirSync } = await import('node:fs');
  const files = readdirSync(MIGRATIONS).filter((file) => file.endsWith('.sql'));
  assert.equal(files.length, 30, `expected 30 canonical migrations, found ${files.length}`);

  const unwrappedNonHistorical = [];
  for (const file of files) {
    if (HISTORICAL_ENQUIRIES_FILES.has(file)) continue;
    const sql = readFileSync(path.join(MIGRATIONS, file), 'utf8');
    const hasBegin = /^\s*begin\s*;/im.test(sql);
    const hasCommit = /^\s*commit\s*;/im.test(sql);
    if (!hasBegin || !hasCommit) unwrappedNonHistorical.push(file);
  }
  assert.deepEqual(
    unwrappedNonHistorical,
    [],
    `non-historical migrations without begin/commit: ${unwrappedNonHistorical.join(', ')}`,
  );
});

await test('no migration uses a statement that cannot run inside a transaction', async () => {
  const { readdirSync } = await import('node:fs');
  // These cannot be wrapped; if one appears, the blanket "must be wrapped" rule needs a
  // documented exception rather than a silent violation.
  const forbidden =
    /create\s+(unique\s+)?index\s+concurrently|^\s*vacuum|^\s*reindex|create\s+database|drop\s+database|alter\s+system|create\s+tablespace/im;
  const offenders = [];
  for (const file of readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql'))) {
    const sql = readFileSync(path.join(MIGRATIONS, file), 'utf8');
    if (forbidden.test(sql)) offenders.push(file);
  }
  assert.deepEqual(offenders, [], `non-transactional statements found in: ${offenders.join(', ')}`);
});

// --- existing-schema drift -------------------------------------------------

await test('the schema reaches the expected shape from zero', async () => {
  // A drift guard: if a migration is edited, reordered or silently skipped, these counts
  // move. They are the cheapest signal that "it applied" is not the same as "it applied
  // the thing we meant".
  const { execFileSync } = await import('node:child_process');
  const out = execFileSync('npm', ['run', '-s', 'test:migrations'], {
    cwd: repoRoot,
    encoding: 'utf8',
    timeout: 900_000,
  });
  assert.match(out, /PASS all \d+ migrations apply on a fresh database/);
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
