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
import { ENQUIRIES_HISTORY_MIGRATIONS } from './base-schema.mjs';

const DIR = 'supabase/migrations';

const files = readdirSync(DIR)
  .filter((f) => f.endsWith('.sql'))
  .sort();
const results = [];

for (const file of files) {
  const db = await shapedScaffold({ includeBaseSchema: false });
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
const historicalEnquiriesFiles = new Set(
  ENQUIRIES_HISTORY_MIGRATIONS.map((file) => path.basename(file)),
);
const knownHistoricalUnwrapped = nonAtomic.filter((r) => historicalEnquiriesFiles.has(r.file));
const unexpectedNonAtomic = nonAtomic.filter((r) => !historicalEnquiriesFiles.has(r.file));
console.log(
  JSON.stringify(
    {
      total: files.length,
      rerunnable: results.length - bad.length,
      nonAtomic,
      knownHistoricalUnwrapped,
      unexpectedNonAtomic,
      // These migrations are preserved verbatim from archived production statements and
      // intentionally have no added BEGIN/COMMIT wrapper. Their runner-level transaction
      // behavior is not established by this PGlite retry probe.
      note: 'The initial Enquiries history migration is not re-runnable and may leave partial state under statement-by-statement failure; verify Supabase migration-runner semantics before any replay. This audit never contacts Supabase.',
      // Retry failures inside explicit transactions roll back cleanly in this PGlite model.
      atomicButNotRepeatable,
      failures: bad,
    },
    null,
    2,
  ),
);

// Not re-runnable is accepted for forward-only migrations. The one known unwrapped
// historical file remains visible above; fail CI if any additional non-transactional
// migration appears. Its explicit risk is separately exercised by migration-atomicity.
process.exit(unexpectedNonAtomic.length === 0 ? 0 : 1);
