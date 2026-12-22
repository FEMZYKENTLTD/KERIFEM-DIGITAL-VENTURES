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
import {
  readFileSync,
  writeFileSync,
  copyFileSync,
  cpSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
} from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';

const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../..');

/**
 * Mutations run against a disposable copy of the repository, never the working tree.
 *
 * The original harness mutated tracked files in place and relied on a `finally` to
 * restore them. `finally` does not run on SIGINT/SIGTERM/SIGKILL, so interrupting a
 * run -- a cancelled CI job, Ctrl-C, an OOM kill -- left the working tree holding a
 * deliberately broken migration or guard, with no error and no restore. The next
 * unrelated command would then "fail" against sabotaged source, and a developer who
 * trusted `git status` could commit the mutant. Copying first makes corruption of the
 * real tree structurally impossible rather than merely unlikely.
 *
 * The copy is created once per process and removed on exit; no cleanup is needed for
 * correctness, only for tidiness.
 */
const sandbox = mkdtempSync(path.join(tmpdir(), 'mutation-sandbox-'));
const root = path.join(sandbox, 'repo');
cpSync(repoRoot, root, {
  recursive: true,
  // `node_modules` is large and no mutant needs it: the child processes are Node
  // built-ins plus local relative imports, and tsx is resolved from the parent's
  // node_modules via PATH/NODE_PATH below.
  filter: (src) => !/\/(node_modules|\.git|coverage|\.next)(\/|$)/.test(src),
});
/**
 * Link the real `node_modules` into the sandbox.
 *
 * The filter above excludes node_modules from the copy, and `NODE_PATH` is set for the child
 * processes -- but **ESM ignores NODE_PATH**. Without this link a sandboxed run cannot resolve
 * `@electric-sql/pglite`, so the PGlite-backed scenarios fail with
 * `Cannot find package '@electric-sql/pglite'` instead of exercising the mutated code. The
 * sequence-ownership guard then reports "mutation not caught" when the mutation was never really
 * run: the harness was testing its own broken environment. A symlink is enough and costs nothing.
 */
try {
  symlinkSync(path.join(repoRoot, 'node_modules'), path.join(root, 'node_modules'), 'dir');
} catch (err) {
  console.error(`[mutation-guards] could not link node_modules into the sandbox: ${err.message}`);
  process.exit(1);
}
process.on('exit', () => {
  try {
    rmSync(sandbox, { recursive: true, force: true });
  } catch {
    /* best effort: the OS reclaims tmpdir anyway */
  }
});

const results = [];

/** Run a script and return {code, out}; never throws on a non-zero exit. */
function run(script, args = []) {
  try {
    const out = execFileSync('node', [script, ...args], {
      cwd: root,
      env: {
        ...process.env,
        // The sandbox has no node_modules of its own; let child processes resolve
        // packages (tsx, etc.) from the real install.
        NODE_PATH: path.join(repoRoot, 'node_modules'),
      },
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
    'supabase/migrations/20261220130311_20261201000008_site_analytics_purge_hardening.sql',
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
    'supabase/migrations/20261220130325_20261201000009_anon_privilege_hardening.sql',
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

// --- capture completeness --------------------------------------------------

test('the drill FAILS if the grant capture only covers one object type', () => {
  // This is the shape of the information_schema regression: role_table_grants covers
  // tables but silently returns nothing for sequences, functions and schemas, because
  // those views only report privileges granted by or to the CURRENT role. A dump-vs-
  // restore comparison cannot see it -- both sides are equally empty for those object
  // types -- so the verifier needs an independent coverage predicate over the dump.
  //
  // Note: PGlite's bootstrapped `enabled_roles` lists every role, so the precise
  // information_schema filter cannot be reproduced in this fixture. The coverage
  // predicate is therefore mutated directly, which is the guard that must be
  // load-bearing regardless of which upstream view regresses.
  const { code, out } = withMutatedFile(
    'scripts/backup/lib/logical-dump.sql',
    (s) =>
      s.replace(/      union all\n      select 'sequence',[\s\S]*?group by n\.nspname, 3\n/, ''),
    () => run('scripts/backup/test/logical-scenarios.test.mjs'),
  );
  assert.equal(code, 1, 'a single-object-type grant capture must fail the scenarios suite');
  assert.match(
    out,
    /capture is complete|schema grants|no privileges captured for/,
    `expected the coverage assertion: ${out.slice(-400)}`,
  );
});

test('the restore FAILS if table ownership is not applied', () => {
  // Owner carries the full implicit privilege set. A table restored under the
  // restoring role has different effective rights from the backed-up one even when
  // every explicit grant matches, so the comparison must check the recorded owner.
  const { code, out } = withMutatedFile(
    'scripts/backup/lib/replay.mjs',
    (s) => s.replace(/      if \(table\.owner\) \{[\s\S]*?\n      \}\n/, ''),
    () => run('scripts/backup/test/logical-scenarios.test.mjs'),
  );
  assert.equal(code, 1, 'dropping table ownership must fail the scenarios suite');
  assert.match(
    out,
    /every table keeps its owner/,
    `expected a table-ownership failure: ${out.slice(-300)}`,
  );
});

test('the drill FAILS if sequence ownership is not applied on restore', () => {
  const { code, out } = withMutatedFile(
    'scripts/backup/lib/replay.mjs',
    (s) => s.replace(/if \(seq\.owned_by\) \{[\s\S]*?\n      \}\n/, ''),
    () => run('scripts/backup/test/logical-scenarios.test.mjs'),
  );
  assert.equal(code, 1, 'dropping sequence ownership must fail the scenarios suite');
  // Assert the SPECIFIC check that caught it, not a generic word. Owners are reported by
  // verify-restore.mjs as check 'every sequence keeps its owner'; the old pattern
  // /privileges match the manifest|sequence/ matched neither the check name nor the failure
  // detail, so this guard could not pass even when the mutation was correctly caught. (It also
  // failed in CI on b7a20d1, which skipped every later step including the pg_dump drill.)
  assert.match(
    out,
    /every sequence keeps its owner/,
    `expected a sequence-ownership failure: ${out.slice(-400)}`,
  );
});

test('permission matrix FAILS when an RLS policy becomes permissive', () => {
  // documents/tasks/notifications assert a *visible row count of zero*, not "an error
  // was raised". Widening the policy is the regression that a privilege-only probe
  // cannot see: every grant is unchanged, the rows just become readable.
  const { code, out } = withMutatedFile(
    'scripts/backup/lib/shaped-db.mjs',
    (s) =>
      s.replace(
        '  return { db, failures };',
        `  if (applySecurity) {
    for (const t of ['growth_documents', 'growth_tasks', 'growth_notifications']) {
      await db.exec('drop policy if exists ' + t + '_owner on public.' + t);
      await db.exec(
        'create policy ' + t + '_open on public.' + t + ' for select to authenticated using (true)',
      );
    }
  }
  return { db, failures };`,
      ),
    () => run('scripts/db/permission-matrix.mjs'),
  );
  assert.equal(code, 1, 'a permissive RLS policy must fail the matrix');
  assert.match(
    out,
    /visible|documents|tasks|notifications/,
    `expected a row-visibility failure: ${out.slice(-400)}`,
  );
});

test('fixture parity FAILS when the fixture diverges from production', () => {
  // Remove the bare-truth comment only; instead break a real property: make the
  // scaffold stop granting service_role BYPASSRLS, which production has.
  const { code, out } = withMutatedFile(
    'scripts/backup/lib/shaped-db.mjs',
    (s) => s.replace('create role service_role bypassrls;', 'create role service_role;'),
    () => run('scripts/db/fixture-parity.mjs'),
  );
  assert.equal(code, 1, 'a role-attribute divergence must fail parity');
  assert.match(out, /service_role|bypass/, `expected a role failure: ${out.slice(-400)}`);
});

test('the fixture FAILS if ownership transfer does not take effect', () => {
  // Ownership is the premise every privilege comparison rests on. The transfer is
  // best-effort in three places (explicit public transfer, blanket reassign, per-object
  // loop) and all three can no-op. Without a post-condition, a total failure left every
  // object owned by the bootstrap role and reported ZERO failures -- so every downstream
  // privilege assertion was measuring the wrong role.
  const { code, out } = withMutatedFile(
    'scripts/backup/lib/shaped-db.mjs',
    (s) =>
      s
        // Recent PGlite versions bootstrap as postgres, so ownership already matches
        // before the transfer code runs. Seed a deliberately wrong owner first; otherwise
        // removing the transfers would be a no-op mutation and this test would prove
        // nothing on those versions.
        .replace(
          '  const ownershipErrors = [];',
          `  const mutationOwner = (await db.query("select rolname from pg_roles where rolname = 'mutation_owner'")).rows;
  if (!mutationOwner.length) await db.exec('create role mutation_owner;');
  await db.exec('grant create on schema public to mutation_owner;');
  await db.exec('alter table public.enquiries owner to mutation_owner;');
  const ownershipErrors = [];`,
        )
        .replace(
          /await db\.exec\(`alter \$\{keyword\} public\.\$\{ident\(r\.relname\)\} owner to postgres;`\);/,
          'await db.exec(`select 1`);',
        )
        .replace(/\? `alter table \$\{o\.n\} owner to postgres`/, '? `select 1`')
        .replace(
          "await db.exec('reassign owned by web_user to postgres;');",
          "await db.exec('select 1;');",
        ),
    () => run('scripts/db/fixture-parity.mjs'),
  );
  assert.equal(code, 1, 'a silent ownership-transfer failure must fail fixture parity');
  assert.match(
    out,
    /not owned by postgres|web_user ACL/,
    `expected an ownership post-condition failure: ${out.slice(-400)}`,
  );
});

// --- the DR drill's exit code must be decided by the independent completeness check ---------
//
// The drill computed `completeness_ok` (manifest-from-catalog vs bundle-from-export) and put it in
// its report, but the exit code was `structureOk && dataOk`. Dropping one table from
// `data-export.sql` therefore produced `"completeness_ok": false`, `tables_covered_by_export: 27`
// against `tables_in_schema: 28`, `failures: []` — and exit 0. rowCensus cannot see that case:
// it only counts rows that existed and were lost, so a table that is EMPTY in the source and
// missing from the export costs zero rows. This guard keeps the drill honest, and is skipped
// (loudly) only when no PostgreSQL binaries are present, because the drill needs a real server.
test('the DR drill FAILS when the export silently omits a table', () => {
  const pgb = process.env.PGBIN;
  const usable =
    pgb &&
    ['initdb', 'psql', 'pg_ctl', 'createdb'].every((b) => {
      try {
        readFileSync(path.join(pgb, b), { flag: 'r' });
        return true;
      } catch {
        return false;
      }
    });
  if (!usable) {
    // A MISSING TOOLCHAIN IS A FAILURE, not a skip.
    //
    // This previously pushed `ok: true` with detail "SKIPPED", so the guard reported success
    // without executing anything — and because it ran before CI installed PostgreSQL, it did
    // exactly that on every run. A guard that cannot run must not be counted as a guard that
    // passed. Set MUTATION_GUARDS_ALLOW_NO_PG=1 only for an environment that genuinely cannot
    // run PostgreSQL, and expect the reason to be visible in the output.
    if (process.env.MUTATION_GUARDS_ALLOW_NO_PG === '1') {
      results.push({
        name: 'the DR drill FAILS when the export silently omits a table',
        ok: true,
        detail: 'EXPLICITLY SKIPPED via MUTATION_GUARDS_ALLOW_NO_PG — the guard did not run',
      });
      return;
    }
    results.push({
      name: 'the DR drill FAILS when the export silently omits a table',
      ok: false,
      detail: `PGBIN is unset or incomplete (${pgb || 'unset'}); the DR-completeness guard cannot run`,
    });
    return;
  }
  const { code, out } = withMutatedFile(
    'scripts/backup/lib/data-export.sql',
    (s) =>
      s.replace(
        "  and c.relkind = 'r'\n",
        "  and c.relkind = 'r'\n  and c.relname <> 'growth_prospects'\n",
      ),
    () => run('scripts/backup/dr-drill.mjs', ['--iterations', '1']),
  );
  assert.equal(code, 1, 'omitting a table from the export must fail the drill');
  assert.match(
    out,
    /"kind": "completeness"/,
    `expected a completeness failure: ${out.slice(-300)}`,
  );
  assert.match(
    out,
    /every table in the schema is represented in the export/,
    'expected the failing check to be named',
  );
});

// --- a forged manifest must not be able to produce a green drill ---------------------------
//
// The completeness check compares a manifest built from the catalog against the export. Both come
// from this process, so a manifest that is wrong in the same direction as the export agrees with
// it. Proven by mutation before this guard existed: forcing `missingTables` to empty in
// compareManifest while omitting a table from the export produced `ok: true`, `failures: []` and
// exit 0. The guard below applies that exact combination and requires the drill to fail anyway,
// which is only possible via the catalog-vs-export census in rowCensus — the one signal that does
// not pass through the manifest.
test('a forged manifest cannot make the DR drill green when the export omits a table', () => {
  const pgb = process.env.PGBIN;
  const usable =
    pgb &&
    ['initdb', 'psql', 'pg_ctl', 'createdb'].every((b) => {
      try {
        readFileSync(path.join(pgb, b), { flag: 'r' });
        return true;
      } catch {
        return false;
      }
    });
  if (!usable) {
    results.push({
      name: 'a forged manifest cannot make the DR drill green when the export omits a table',
      ok: process.env.MUTATION_GUARDS_ALLOW_NO_PG === '1',
      detail: `PGBIN unset/incomplete (${pgb || 'unset'}); this guard cannot run`,
    });
    return;
  }
  // Omitting a table AND forging the manifest check that would have noticed.
  const omit = withMutatedFile(
    'scripts/backup/lib/data-export.sql',
    (s) =>
      s.replace(
        "  and c.relkind = 'r'\n",
        "  and c.relkind = 'r'\n  and c.relname <> 'growth_prospects'\n",
      ),
    () =>
      withMutatedFile(
        'scripts/backup/lib/data-manifest.mjs',
        (s) =>
          s.replace(
            '  const missingTables = manifest.tables',
            '  const missingTables = []; const _unused = manifest.tables',
          ),
        () => run('scripts/backup/dr-drill.mjs', ['--iterations', '1']),
      ),
  );
  assert.equal(omit.code, 1, 'a forged manifest must not hide an omitted table');
  assert.match(
    omit.out,
    /"kind": "coverage"/,
    `expected a coverage failure: ${omit.out.slice(-400)}`,
  );
  assert.match(omit.out, /public\.growth_prospects/, 'expected the missing table to be named');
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
