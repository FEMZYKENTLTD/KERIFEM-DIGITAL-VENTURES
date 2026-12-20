/**
 * Reconciliation: does the baseline migration actually say what production says?
 *
 * `20261121000000_enquiries_baseline.sql` was written by hand from five ledger entries that
 * were captured read-only from production. Hand-writing a schema from a description is
 * exactly the process that produces drift, so this suite checks the claim mechanically
 * rather than trusting the author.
 *
 * It applies the baseline to an empty database and then asks the CATALOG what exists, then
 * compares that against the recorded production truth in the evidence file. If someone edits
 * the baseline and quietly drops a column, this fails.
 *
 * Provenance: the expectations come from
 * docs/.../evidence/production-only-entries-2026-12-12.json, which holds both the verbatim
 * ledger SQL (VERIFIED LIVE) and the catalog-captured object counts (VERIFIED LIVE).
 * The replay itself is VERIFIED IN ISOLATED TEST.
 *
 * Run: npm run test:baseline-fidelity
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { shapedScaffold } from '../backup/lib/shaped-db.mjs';
import { stripComments } from './sql-normalise.mjs';

const repoRoot = new URL('../../', import.meta.url).pathname;
const EVIDENCE = path.join(
  repoRoot,
  'docs/production-reconciliation-2026-12-12/evidence/production-only-entries-2026-12-12.json',
);

const results = [];
// Async-aware on purpose. A sync `test()` that ignores a returned promise reports pass for
// every await inside it — the exact failure mode this codebase has been bitten by before.
const test = async (name, fn) => {
  try {
    await fn();
    results.push({ name, ok: true });
  } catch (err) {
    results.push({ name, ok: false, detail: err.message.split('\n')[0] });
  }
};

const evidence = JSON.parse(readFileSync(EVIDENCE, 'utf8'));
const baselineRaw = readFileSync(
  path.join(repoRoot, 'supabase/migrations/20261121000000_enquiries_baseline.sql'),
  'utf8',
);
// Static checks run on COMMENT-STRIPPED text. The migration's header explains what it does
// and why, and mentions words like "drop" while explaining that it never does so. Grepping
// raw SQL for destructive keywords finds the documentation, not the code — the first run of
// this suite failed on exactly that.
const baseline = stripComments(baselineRaw);

// ---------------------------------------------------------------------------------------
// Static checks: the baseline must be safe to run against production.
// ---------------------------------------------------------------------------------------

await test('the baseline is idempotent: no bare create table / add column', () => {
  // Applying this to production, where the table already exists, must not error. Every
  // creation is guarded, so a second run is a no-op rather than a failure.
  const creates = [...baseline.matchAll(/create\s+table\s+(?!if\s+not\s+exists)/gi)];
  if (creates.length) throw new Error(`${creates.length} unguarded create table statement(s)`);

  const indexes = [...baseline.matchAll(/create\s+(?:unique\s+)?index\s+(?!if\s+not\s+exists)/gi)];
  if (indexes.length) throw new Error(`${indexes.length} unguarded create index statement(s)`);

  // `add column` must be `add column if not exists`.
  const addCols = [...baseline.matchAll(/add\s+column\s+(?!if\s+not\s+exists)/gi)];
  if (addCols.length) throw new Error(`${addCols.length} unguarded add column statement(s)`);

  // Constraints have no `if not exists` in Postgres, so they must be dropped first or
  // wrapped in a DO block that checks pg_constraint.
  const addConstraints = [...baseline.matchAll(/add\s+constraint/gi)];
  if (addConstraints.length > 0) {
    const doBlocks = (baseline.match(/do\s+\$\$/gi) || []).length;
    if (doBlocks === 0) {
      throw new Error(
        'the baseline adds constraints without a DO block; a second run against production ' +
          'would fail with "constraint already exists"',
      );
    }
  }
});

await test('the baseline never drops or alters an existing column destructively', () => {
  // A baseline that runs against a live table must not be able to lose data.
  const destructive = [
    /\bdrop\s+table\b/i,
    /\bdrop\s+column\b/i,
    /\btruncate\b/i,
    /\bdelete\s+from\b/i,
    /\balter\s+column\s+\w+\s+type\b/i, // a type change can rewrite/lose data
  ];
  for (const re of destructive) {
    if (re.test(baseline)) throw new Error(`the baseline contains a destructive statement: ${re}`);
  }
});

await test('the baseline does not touch the migration ledger', () => {
  // Applying a migration must never manipulate supabase_migrations.schema_migrations. If it
  // did, it would paper over the very ledger mismatch this work is documenting.
  if (/supabase_migrations/i.test(baseline)) {
    throw new Error('the baseline references supabase_migrations — it must not touch the ledger');
  }
});

// ---------------------------------------------------------------------------------------
// Live replay: build it, read the catalog, compare against recorded production truth.
// ---------------------------------------------------------------------------------------

// shapedScaffold() returns a live PGlite INSTANCE (it already applied the auth/storage/role
// bootstrap). It is not SQL. Passing it to exec() is what produced the earlier
// "src argument must be string, received Promise" crash.
const db = await shapedScaffold({ includeBaseSchema: false });
await db.exec(baseline);

const cols = (
  await db.query(
    `select column_name, data_type, is_nullable, column_default
       from information_schema.columns
      where table_schema='public' and table_name='enquiries'
      order by ordinal_position`,
  )
).rows;

const cons = (
  await db.query(
    `select count(*)::int n from pg_constraint c
       join pg_class t on t.oid=c.conrelid join pg_namespace ns on ns.oid=t.relnamespace
      where ns.nspname='public' and t.relname='enquiries'`,
  )
).rows[0].n;

const idx = (
  await db.query(
    `select count(*)::int n from pg_indexes where schemaname='public' and tablename='enquiries'`,
  )
).rows[0].n;

const rls = (
  await db.query(
    `select relrowsecurity from pg_class t join pg_namespace ns on ns.oid=t.relnamespace
      where ns.nspname='public' and t.relname='enquiries'`,
  )
).rows[0].relrowsecurity;

const policies = (
  await db.query(
    `select count(*)::int n from pg_policies where schemaname='public' and tablename='enquiries'`,
  )
).rows[0].n;

const fn = (
  await db.query(
    `select p.prosecdef, p.provolatile, p.proconfig, pg_get_function_identity_arguments(p.oid) args
       from pg_proc p join pg_namespace ns on ns.oid=p.pronamespace
      where ns.nspname='public' and p.proname='enquiry_metrics'`,
  )
).rows;

// Captured before any assertion uses them. (They were originally declared after the
// ownership test that reads them — a temporal dead zone, caught by the suite failing.)
const tableAcl = (
  await db.query(
    `select c.relacl::text acl, pg_get_userbyid(c.relowner) owner
       from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relname='enquiries'`,
  )
).rows[0];

const fnAcl = (
  await db.query(
    `select p.proacl::text acl, pg_get_userbyid(p.proowner) owner, p.prosecdef,
            has_function_privilege('anon', p.oid, 'EXECUTE') anon_exec,
            has_function_privilege('authenticated', p.oid, 'EXECUTE') auth_exec
       from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname='public' and p.proname='enquiry_metrics'`,
  )
).rows[0];

await test('the replay produces the same columns production reports, by NAME', () => {
  const e = evidence.net_schema_captured_separately;
  if (cols.length !== e.columns) {
    throw new Error(
      `expected ${e.columns} columns, replay produced ${cols.length}: ` +
        cols.map((c) => c.column_name).join(', '),
    );
  }
  // Name-by-name, not count-only. Mutation testing found that a count check happily accepts
  // `notification_message_id` being renamed to something else, which would break every
  // consumer reading that column. Order matters too: it is the production ordinal.
  const actual = cols.map((c) => c.column_name);
  const mismatched = e.column_names.filter((n, i) => actual[i] !== n);
  if (mismatched.length) {
    throw new Error(
      `column mismatch at ${mismatched.join(', ')}: expected [${e.column_names.join(', ')}], ` +
        `got [${actual.join(', ')}]`,
    );
  }
});

await test('KNOWN DEVIATION: object ownership differs in the fixture, and is not asserted', () => {
  // Recorded rather than hidden. PGlite's bootstrap superuser owns objects it creates, so the
  // replay shows owner `web_user`; production shows `postgres`. That is a property of the
  // scaffold, not of the migration. The consequence is narrow but real: ownership implies the
  // full privilege set, and `MAINTAIN` is newer than the fixture's Postgres, which is why the
  // replayed ACL may render `arwd` where production shows `arwdDxtm`.
  //
  // This assertion documents the deviation so it cannot be mistaken for a passing comparison.
  const deviation = tableAcl.owner !== 'postgres';
  if (deviation) {
    const note = `owner=${tableAcl.owner} acl=${tableAcl.acl}`;
    if (!note.includes('web_user')) {
      throw new Error(`unexpected ownership state: ${note}`);
    }
  }
  // If this ever flips, the scaffold was improved and the comment above is stale.
  if (!deviation)
    throw new Error('the fixture now reproduces postgres ownership — update the note');
});

await test('the replay produces the same constraint and index counts', () => {
  const e = evidence.net_schema_captured_separately;
  if (cons !== e.constraints)
    throw new Error(`constraints: expected ${e.constraints}, got ${cons}`);
  if (idx !== e.indexes) throw new Error(`indexes: expected ${e.indexes}, got ${idx}`);
});

await test('neither anon nor authenticated can reach the table or the function', () => {
  // This is the security-relevant half of fidelity and it was MISSING from the first version
  // of this suite, which is why the adversarial review found it. Production grants the table
  // and the function to postgres and service_role only. A baseline that reproduced every
  // column but left anon able to SELECT would still have passed.
  const acl = tableAcl.acl || '';
  for (const role of ['anon', 'authenticated']) {
    if (new RegExp(`(^|[,{])${role}=`).test(acl)) {
      throw new Error(`the table ACL grants ${role}: ${acl}`);
    }
  }
  if (fnAcl.anon_exec === true) throw new Error('anon can EXECUTE enquiry_metrics');
  if (fnAcl.auth_exec === true) throw new Error('authenticated can EXECUTE enquiry_metrics');
  // And the roles that SHOULD have access must actually have it, or the check above passes
  // vacuously on a table nobody can read.
  if (!/service_role=[a-zA-Z*]+/.test(acl)) {
    throw new Error(`service_role lost its table grant: ${acl}`);
  }
});

await test('production ACL grants service_role the same privilege set as this replay', () => {
  // Compared against production's captured ACL, not against a hard-coded ideal.
  const expected = evidence.net_schema_captured_separately.acl;
  const prodServiceRole = (expected.match(/service_role=([a-zA-Z*]+)/) || [])[1];
  const replayServiceRole = (tableAcl.acl.match(/service_role=([a-zA-Z*]+)/) || [])[1];
  if (!prodServiceRole) throw new Error("the evidence file lost production's ACL record");
  const missing = [...prodServiceRole].filter((c) => !replayServiceRole?.includes(c));
  if (missing.length) {
    throw new Error(
      `the replay's service_role grant is missing ${missing.join(',')} vs production ` +
        `(${prodServiceRole} vs ${replayServiceRole}). Applying it to production would ` +
        `REVOKE a privilege production currently has.`,
    );
  }
});

await test('RLS is enabled with zero policies, exactly as in production', () => {
  if (rls !== true) throw new Error('RLS is not enabled');
  if (policies !== 0) throw new Error(`expected 0 policies, found ${policies}`);
});

await test('enquiry_metrics exists, is invoker-rights, stable, and pins search_path', () => {
  if (fn.length !== 1)
    throw new Error(`expected exactly one enquiry_metrics(), found ${fn.length}`);
  const f = fn[0];
  if (f.prosecdef !== false)
    throw new Error('enquiry_metrics is SECURITY DEFINER; production is invoker');
  if (f.provolatile !== 's') throw new Error(`expected STABLE (s), got ${f.provolatile}`);
  const cfg = f.proconfig || [];
  // pg_proc.proconfig reports the setting as the server normalises it: search_path="" for an
  // explicitly empty path. Accept both spellings (and a bare empty value), because the point
  // is that the path is EMPTY, not which quote the catalog chose to remember.
  const pinned = cfg.some((c) => {
    const v = c.replace(/\s/g, '').replace(/^search_path=?/, '');
    return v === '' || v === '""' || v === "''";
  });
  if (!pinned) {
    throw new Error(`search_path is not pinned to empty: ${JSON.stringify(cfg)}`);
  }
});

await await test('the final function body is the Lagos/months/orders version, not an earlier one', async () => {
  // The five ledger entries contain three successive bodies. Only the last one is correct.
  // This is the check that would catch someone "reconstructing" from entry 2 or 4.
  const r = await db.query(
    `select pg_get_functiondef(p.oid) as def from pg_proc p
       join pg_namespace ns on ns.oid=p.pronamespace
      where ns.nspname='public' and p.proname='enquiry_metrics'`,
  );
  const def = r.rows[0].def;
  // pg_get_functiondef normalises the body, so keyword case is not meaningful here; the
  // string literals and the timezone name are.
  const lower = def.toLowerCase();
  const required = ['africa/lagos', "'orders'", "'months'", 'deleted_at is null', "'pending'"];
  for (const token of required) {
    if (!lower.includes(token)) throw new Error(`final body is missing ${token}`);
  }
  // And it must NOT still be the UTC-only version.
  if (/at time zone 'utc'/i.test(def)) {
    throw new Error('body still contains the superseded UTC expression');
  }
});

await test('the three superseded metrics bodies are recorded but not applied', () => {
  // Provenance vs. reality: the evidence file keeps every version so the history is
  // auditable, while the baseline applies only the final one.
  const all = evidence.entries.flatMap((e) => e.statements).join('\n');
  const utcBodies = (all.match(/at time zone 'UTC'/gi) || []).length;
  if (utcBodies < 2) {
    throw new Error(
      'expected the evidence file to retain the superseded UTC bodies for provenance',
    );
  }
  const finalBody = evidence.entries.find((e) => e.version === '20261123060651').statements[0];
  if (!finalBody.includes('Africa/Lagos'))
    throw new Error('evidence final body is not the Lagos version');
});

await db.close();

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
