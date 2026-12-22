/**
 * Guard: no migration may reintroduce the privilege exposure that migrations 08/09/10 remove.
 *
 * The security remediation is three files. Nothing stops a *later* migration — written next
 * month by someone who never reads this repository's history — from undoing it in one line:
 *
 *     create table public.new_thing (...);
 *     grant all on public.new_thing to anon;
 *
 * or, more realistically, from creating a SECURITY DEFINER function with a redirectable
 * search_path, which is exactly the class of defect migration 08 fixes.
 *
 * This is a static guard over the migration chain, applied in timestamp order so it can tell
 * "before the remediation" from "after it". It is deliberately conservative: it does not
 * understand intent, only patterns. When it fires on something legitimate, the fix is to
 * annotate the line with an explicit allow-marker and a reason — not to delete the check.
 *
 * What it does NOT do: run the migrations. `test:security-remediation` and
 * `test:production-fidelity` do that. This catches the class of change that those suites
 * would only notice once someone applied it.
 *
 * Run: npm run test:privilege-regression
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { stripComments } from './sql-normalise.mjs';

const repoRoot = new URL('../../', import.meta.url).pathname;
const MIGDIR = path.join(repoRoot, 'supabase/migrations');

/** The remediation. Grants to anon at or after these files are regressions. */
const REMEDIATION = [
  '20261220130311_20261201000008_site_analytics_purge_hardening.sql',
  '20261220130325_20261201000009_anon_privilege_hardening.sql',
  '20261220130352_20261201000010_default_privilege_hardening.sql',
];
const REMEDIATION_START = REMEDIATION[0];

/**
 * A line may be exempted by ending it with this marker plus a reason. Used for the
 * remediation files themselves, which legitimately re-grant to non-anon roles.
 */
const ALLOW = 'privilege-guard-allow:';

const CLIENT_ROLES = ['anon', 'authenticated'];

const results = [];
const test = (name, fn) => {
  try {
    fn();
    results.push({ name, ok: true });
  } catch (err) {
    results.push({ name, ok: false, detail: err.message.split('\n')[0] });
  }
};

const files = readdirSync(MIGDIR)
  .filter((f) => f.endsWith('.sql'))
  .sort();

const read = (f) => stripComments(readFileSync(path.join(MIGDIR, f), 'utf8'));

/** Statements that hand a destructive privilege to a client role. */
function destructiveGrantsToClient(file, sql) {
  const hits = [];
  const lines = sql.split('\n');
  for (const line of lines) {
    if (line.includes(ALLOW)) continue;
    const isGrant = /\bgrant\b/i.test(line);
    const isAlterDefault = /\balter\s+default\s+privileges\b/i.test(line);
    if (!isGrant && !isAlterDefault) continue;
    if (/\brevoke\b/i.test(line)) continue;
    const toClient = CLIENT_ROLES.some((r) =>
      new RegExp(`\\b(to|from)\\s+[^;]*\\b${r}\\b`, 'i').test(line),
    );
    if (!toClient) continue;
    // TRUNCATE / ALL / full-table grants are what matter. SELECT/INSERT/UPDATE on a
    // specific table can be legitimate; TRUNCATE and ALL never are for a client role.
    if (/\b(truncate|all)\b/i.test(line)) hits.push({ file, line: line.trim() });
  }
  return hits;
}

/** A SECURITY DEFINER function whose search_path is not pinned to empty. */
function unsafeDefiners(file, sql) {
  const hits = [];
  const stmts = sql.split(/;\s*(?=\n|$)/);
  for (const stmt of stmts) {
    if (!/security\s+definer/i.test(stmt)) continue;
    const pinned = /set\s+search_path\s*(=|to)\s*(''|""|\$?\$?)/i.test(stmt);
    const pinnedEmpty = /set\s+search_path\s*(=|to)\s*''/i.test(stmt);
    if (!pinned || !pinnedEmpty) {
      const name = (stmt.match(/function\s+([\w."]+)/i) || [])[1] || '(unnamed)';
      hits.push({ file, function: name, pinned: pinned ? 'non-empty' : 'absent' });
    }
  }
  return hits;
}

// ---------------------------------------------------------------------------------------

test('no migration after the remediation grants TRUNCATE/ALL to a client role', () => {
  const offenders = [];
  for (const f of files) {
    if (f < REMEDIATION_START) continue;
    offenders.push(...destructiveGrantsToClient(f, read(f)));
  }
  if (offenders.length) {
    throw new Error(
      `a post-remediation migration re-grants a destructive privilege to a client role: ` +
        offenders.map((o) => `${o.file}: ${o.line}`).join(' | '),
    );
  }
});

test('no migration after the remediation creates an unpinned SECURITY DEFINER function', () => {
  // Migration 08 exists because purge_site_analytics was a SECURITY DEFINER with
  // `search_path = public`. This stops the same defect being reintroduced.
  const offenders = [];
  for (const f of files) {
    if (f < REMEDIATION_START) continue;
    offenders.push(...unsafeDefiners(f, read(f)));
  }
  if (offenders.length) {
    throw new Error(
      `post-remediation SECURITY DEFINER function without search_path = '': ` +
        offenders.map((o) => `${o.file}:${o.function} (${o.pinned})`).join(' | '),
    );
  }
});

test('the remediation files still exist and still do their job', () => {
  // If someone deletes or empties them, the guards above would pass vacuously on a
  // database that had never been remediated at all.
  for (const f of REMEDIATION) {
    let body;
    try {
      body = read(f);
    } catch {
      throw new Error(`remediation migration missing: ${f}`);
    }
    if (body.length < 200) throw new Error(`remediation migration is suspiciously short: ${f}`);
  }
  const m09 = read('20261220130325_20261201000009_anon_privilege_hardening.sql');
  if (!/revoke all on public\.%I from anon/i.test(m09)) {
    throw new Error('migration 09 no longer revokes anon privileges');
  }
  const m08 = read('20261220130311_20261201000008_site_analytics_purge_hardening.sql');
  if (!/set search_path = ''/i.test(m08)) {
    throw new Error("migration 08 no longer pins search_path to ''");
  }
});

test('every table created in the chain after the remediation is revoked from anon', () => {
  // `create table` followed by nothing leaves the table at the mercy of default privileges.
  // Requiring an explicit revoke makes the posture independent of that.
  const offenders = [];
  for (const f of files) {
    if (f < REMEDIATION_START) continue;
    const sql = read(f);
    const created = [
      ...sql.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?(?:public\.)?([\w]+)/gi),
    ].map((m) => m[1]);
    for (const t of created) {
      const revoked = new RegExp(
        `revoke[^;]*\\b${t}\\b[^;]*\\banon\\b|revoke[^;]*\\banon\\b[^;]*\\b${t}\\b`,
        'i',
      ).test(sql);
      if (!revoked) offenders.push(`${f}: ${t}`);
    }
  }
  // No post-remediation migration currently creates a table, so this is expected empty.
  // If it fires, either add the revoke or extend the allowance deliberately.
  if (offenders.length) {
    throw new Error(`table created without an explicit anon revoke: ${offenders.join(' | ')}`);
  }
});

// ---------------------------------------------------------------------------------------
// Negative controls. Without these the suite could pass because every regex misses.
// ---------------------------------------------------------------------------------------

test('the guard detects a destructive grant to anon', () => {
  const hits = destructiveGrantsToClient('synthetic.sql', 'grant all on public.t to anon;');
  if (hits.length !== 1) throw new Error('guard failed to catch `grant all ... to anon`');
  const hits2 = destructiveGrantsToClient(
    'synthetic.sql',
    'grant truncate on public.t to authenticated;',
  );
  if (hits2.length !== 1) throw new Error('guard failed to catch grant truncate to authenticated');
  const clean = destructiveGrantsToClient(
    'synthetic.sql',
    'grant select on public.t to authenticated;',
  );
  if (clean.length !== 0) throw new Error('guard wrongly flagged a plain select grant');
});

test('the guard detects an unpinned SECURITY DEFINER', () => {
  const bad = unsafeDefiners(
    'synthetic.sql',
    `create function f() returns int language sql security definer as $$ select 1 $$;`,
  );
  if (bad.length !== 1)
    throw new Error('guard failed to catch SECURITY DEFINER with no search_path');
  const bad2 = unsafeDefiners(
    'synthetic.sql',
    `create function f() returns int language sql security definer set search_path = public as $$ select 1 $$;`,
  );
  if (bad2.length !== 1) throw new Error('guard failed to catch a redirectable search_path');
  const good = unsafeDefiners(
    'synthetic.sql',
    `create function f() returns int language sql security definer set search_path = '' as $$ select 1 $$;`,
  );
  if (good.length !== 0) throw new Error('guard wrongly flagged a properly pinned function');
});

test('a comment mentioning a destructive grant is not a finding', () => {
  const sql = stripComments('-- grant all on public.t to anon;\nselect 1;');
  if (destructiveGrantsToClient('synthetic.sql', sql).length !== 0) {
    throw new Error('comment stripping failed');
  }
});

const failed = results.filter((r) => !r.ok);
console.log(
  JSON.stringify(
    {
      ok: failed.length === 0,
      passed: results.length - failed.length,
      total: results.length,
      files_scanned: files.length,
      remediation_start: REMEDIATION_START,
      results,
    },
    null,
    2,
  ),
);
process.exit(failed.length === 0 ? 0 : 1);
