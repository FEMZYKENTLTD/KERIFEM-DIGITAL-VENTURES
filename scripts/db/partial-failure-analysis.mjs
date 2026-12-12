/**
 * Partial-failure recovery analysis for the non-transactional legacy migrations.
 *
 * The question is not "does a retry fail" - it is "after a failure, what state is
 * the database in, and can it be brought forward safely?" Those are different.
 *
 * For each migration this applies it to a database that already reflects it, then
 * simulates a mid-file failure at several points, and inspects what is left behind:
 * which objects exist that the failure did not create, which statements would then
 * fail on a retry, and whether a retry can ever converge.
 *
 * A migration is "recoverable" here when re-running it after a simulated partial
 * failure either succeeds or fails only on objects that already exist (i.e. the
 * state is a prefix of the intended state and the remaining work is additive).
 * It is "stuck" when a retry would need a manual repair first.
 *
 * Run: npm run test:partial-failure
 */
import { readFileSync } from 'node:fs';
import { shapedScaffold } from '../backup/lib/shaped-db.mjs';

const NON_ATOMIC = [
  '20261123000000_growthos_foundation.sql',
  '20261123010000_growthos_intelligence.sql',
  '20261123020000_growthos_csv_import.sql',
  '20261123050000_growthos_delete_prospect.sql',
  '20261128090000_growthos_campaigns.sql',
  '20261128164319_growthos_gmail_connection.sql',
  '20261128182200_growthos_hunter_discovery_limiter.sql',
  '20261128184655_growthos_hunter_contacts.sql',
];
const ALL = [
  ...NON_ATOMIC,
  '20261201000002_task_assignment_notifications.sql',
  '20261201000003_document_management.sql',
].sort();

/** Split a migration into its statements, without needing a full SQL parser. */
function statements(sqlRaw) {
  // Strip whole-line comments FIRST. Otherwise the first chunk of a file begins
  // with a `--` line, the "is this a comment" test below discards the entire chunk,
  // and the `create table` that follows the header comment is silently dropped --
  // which made every migration look like it created fewer objects than it does and
  // made the partial-failure simulation below meaningless.
  const sql = sqlRaw
    .split('\n')
    .filter((line) => !/^\s*--/.test(line))
    .join('\n');
  const out = [];
  let current = '';
  let inDollar = null;
  let inSingle = false;
  for (let i = 0; i < sql.length; i += 1) {
    const ch = sql[i];
    current += ch;
    if (inDollar) {
      if (sql.startsWith(inDollar, i)) {
        current += inDollar.slice(1);
        i += inDollar.length - 1;
        inDollar = null;
      }
      continue;
    }
    if (inSingle) {
      if (ch === "'" && sql[i + 1] === "'") {
        current += "'";
        i += 1;
      } else if (ch === "'") inSingle = false;
      continue;
    }
    // dollar-quoted block open: $tag$
    if (ch === '$') {
      const m = /^\$[A-Za-z_0-9]*\$/.exec(sql.slice(i));
      if (m) {
        inDollar = m[0];
        current += m[0].slice(1);
        i += m[0].length - 1;
        continue;
      }
    }
    if (ch === "'") inSingle = true;
    else if (ch === ';') {
      const stmt = current.trim();
      if (stmt) out.push(stmt);
      current = '';
    }
  }
  if (current.trim()) out.push(current.trim());
  return out;
}

/** What objects exist in public right now, as a comparable set. */
async function inventory(db) {
  const rows = (
    await db.query(`
      select 'table' as kind, c.relname as name from pg_class c
        join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r'
      union all
      select 'view', c.relname from pg_class c
        join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'v'
      union all
      select 'function', p.proname from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'
      union all
      select 'policy', pol.polname from pg_policy pol
        join pg_class c on c.oid = pol.polrelid
        join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public'
      union all
      select 'trigger', t.tgname from pg_trigger t
        join pg_class c on c.oid = t.tgrelid
        join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and not t.tgisinternal
    `)
  ).rows;
  return new Set(rows.map((r) => `${r.kind}:${r.name}`));
}

const report = [];

for (const file of ALL) {
  const sql = readFileSync(`supabase/migrations/${file}`, 'utf8');
  const stmts = statements(sql);
  if (!stmts.length) continue;

  // Baseline: the database as it is after this migration has fully applied.
  const db = await shapedScaffold();
  const before = new Set();
  for (const f of ALL.slice(0, ALL.indexOf(file))) {
    await db.exec(readFileSync(`supabase/migrations/${f}`, 'utf8'));
  }
  for (const k of await inventory(db)) before.add(k);
  await db.exec(sql);
  const after = await inventory(db);

  const created = [...after].filter((k) => !before.has(k));

  // Simulate a failure after each statement, on a database at the pre-state, and
  // ask whether re-running the whole file converges.
  const failures = [];
  for (let cut = 1; cut < stmts.length; cut += 1) {
    const trial = await shapedScaffold();
    for (const f of ALL.slice(0, ALL.indexOf(file))) {
      await trial.exec(readFileSync(`supabase/migrations/${f}`, 'utf8'));
    }
    // apply a prefix, as an interrupted run would have
    for (const s of stmts.slice(0, cut)) {
      try {
        await trial.exec(s + ';');
      } catch {
        break;
      }
    }
    // The prefix may have included a `begin;` whose commit never ran, leaving the
    // session in an aborted transaction where nothing can be read. Roll it back so
    // the inventory reflects committed state -- which is exactly what an operator
    // would find after a connection died mid-transaction.
    try {
      await trial.exec('rollback;');
    } catch {
      // no transaction open
    }
    let partial;
    try {
      partial = await inventory(trial);
    } catch {
      partial = new Set();
    }
    const leftBehind = [...partial].filter((k) => !before.has(k));
    // now retry the whole file
    let retryOutcome = 'converged';
    try {
      await trial.exec(sql);
    } catch (err) {
      try {
        await trial.exec('rollback;');
      } catch {
        /* nothing open */
      }
      const msg = err.message.split('\n')[0];
      retryOutcome = /already exists/.test(msg) ? `blocked: ${msg}` : `failed: ${msg}`;
    }
    let finalState;
    try {
      finalState = await inventory(trial);
    } catch {
      finalState = new Set();
    }
    const complete = created.every((k) => finalState.has(k));
    failures.push({ cut, leftBehind: leftBehind.length, retryOutcome, complete });
  }

  const stuck = failures.filter((f) => !f.complete);
  report.push({
    file,
    statements: stmts.length,
    objectsCreated: created.length,
    inExplicitTransaction: /^\s*begin\s*;/im.test(sql),
    worstCaseLeftBehind: Math.max(0, ...failures.map((f) => f.leftBehind)),
    retriesBlocked: failures.filter((f) => f.retryOutcome !== 'converged').length,
    retriesStuck: stuck.length,
    verdict: stuck.length === 0 ? 'recoverable-by-retry' : 'requires-repair',
    exampleStuck: stuck[0] ?? null,
  });
}

console.log(JSON.stringify(report, null, 2));
process.exit(0);
