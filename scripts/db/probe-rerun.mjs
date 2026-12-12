/**
 * For each migration, report WHY a second application fails.
 *
 * Applies the migration to a database that already reflects its own result (every
 * repo migration, then the target file again) and captures the first failing
 * statement and SQLSTATE. This is the input to deciding whether a forward-only
 * corrective migration is preferable to rewriting history.
 */
/**
 * Why is each migration not re-runnable, and does that matter?
 *
 * "Not re-runnable" conflates two very different things:
 *   - a migration wrapped in begin/commit fails on retry but rolls back cleanly,
 *     so nothing is left behind and a retry after a fix starts from the same
 *     state it started from the first time;
 *   - a migration with no transaction fails on retry AND leaves the objects it
 *     already created, so the schema is now in a state no migration produced.
 *
 * The second is the one that turns an incident into a second incident. This audit
 * records which files are which, and the first statement that fails, so the
 * runbook can require a snapshot before the dangerous ones rather than all of them.
 *
 * Run: npm run test:rerun-audit
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { shapedScaffold } from '../backup/lib/shaped-db.mjs';

const DIR = 'supabase/migrations';

const files = readdirSync(DIR)
  .filter((f) => f.endsWith('.sql'))
  .sort();
const results = [];

for (const file of files) {
  const db = await shapedScaffold();
  // apply every migration before it, then itself, then itself again
  try {
    for (const f of files.slice(0, files.indexOf(file) + 1)) {
      await db.exec(readFileSync(path.join(DIR, f), 'utf8'));
    }
    try {
      await db.exec(readFileSync(path.join(DIR, file), 'utf8'));
      results.push({ file, rerunnable: true });
    } catch (err) {
      const multi = /current transaction is aborted/.test(err.message);
      results.push({
        file,
        rerunnable: false,
        code: err.code ?? null,
        message: err.message.split('\n')[0],
        cascadedFromEarlierError: multi,
        inExplicitTransaction: /^begin;/m.test(readFileSync(path.join(DIR, file), 'utf8')),
      });
    }
  } finally {
    // Without this the PGlite worker keeps the event loop alive and the process is killed
    // at the timeout -- exit 99 -- so the exit code carried no information at all and the
    // audit could not be used as a gate. One handle per migration was being leaked.
    await db.close();
  }
}
const bad = results.filter((r) => !r.rerunnable);
const nonAtomic = bad.filter((r) => !r.inExplicitTransaction);
const atomicButNotRepeatable = bad.filter((r) => r.inExplicitTransaction);
console.log(
  JSON.stringify(
    {
      total: files.length,
      rerunnable: results.length - bad.length,
      // The dangerous class: a retry cannot recover, because objects already
      // exist and the failure is not rolled back.
      nonAtomic,
      // Benign class: retry fails, but the transaction rolled back cleanly.
      atomicButNotRepeatable,
      failures: bad,
    },
    null,
    2,
  ),
);

// Diagnostic, not a gate: "not re-runnable" is accepted by design for forward-only
// migrations. What must never be true is the dangerous class -- a migration that fails
// AND leaves a half-built schema, so a retry cannot recover. That is a real defect, so it
// exits nonzero and can be wired into CI without changing the meaning of the rest.
process.exit(nonAtomic.length === 0 ? 0 : 1);
