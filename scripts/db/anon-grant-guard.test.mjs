/**
 * Narrow guard: a migration must never GRANT anything to `anon` or to PUBLIC.
 *
 * WHY THIS EXISTS SEPARATELY
 * --------------------------
 * `test:privilege-regression` catches *destructive* grants (TRUNCATE, ALL) to a client role,
 * deliberately. It does not catch `grant select on public.new_table to anon`, which the
 * adversarial review recorded as a surviving mutation (§3.1 of 10-adversarial-review.md).
 *
 * WHY THE RULE CAN BE THIS STRICT
 * -------------------------------
 * The entire migration chain contains ZERO real grants to `anon` or to `PUBLIC`. Every match
 * for `to anon` in the chain is inside a comment explaining what is being revoked. `anon`'s
 * object privileges in production come from *default* privileges, not from explicit grants —
 * which is exactly the defect migrations 09 and 10 address. So "no migration may grant to anon"
 * is not an over-broad heuristic; it is the actual invariant this repository already holds.
 *
 * WHY IT IS NOT BROADER THAN THAT
 * -------------------------------
 * `authenticated` legitimately receives SELECT/INSERT/UPDATE and EXECUTE on many objects —
 * the staff UI depends on it, and gating happens through RLS policies. Flagging those would
 * produce a guard nobody can satisfy, so this does NOT touch `authenticated`. It also ignores
 * `service_role` entirely (server-side, intended to have broad access) and ignores REVOKEs.
 *
 * WHAT IT CANNOT SEE
 * ------------------
 * Grants performed inside dynamic SQL (`execute '...'`) are only matched if the string literal
 * appears on the same line. Migration 10 builds `alter default privileges ... revoke` strings,
 * which is a revoke and out of scope, but a future `execute 'grant ... to anon'` could evade
 * this. That limitation is stated rather than hidden; `test:security-remediation` checks the
 * resulting privilege state behaviourally, which is the backstop.
 *
 * Run: npm run test:anon-grant-guard
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { stripComments } from './sql-normalise.mjs';

const repoRoot = new URL('../../', import.meta.url).pathname;
const MIGDIR = path.join(repoRoot, 'supabase/migrations');

/** Escape hatch, mirroring the convention in test:privilege-regression. */
const ALLOW = 'anon-grant-allow:';

const results = [];
const test = (name, fn) => {
  try {
    fn();
    results.push({ name, ok: true });
  } catch (err) {
    results.push({ name, ok: false, detail: err.message.split('\n')[0] });
  }
};

/**
 * Find `grant ... to anon|public` in a SQL body.
 *
 * Two bugs were found and fixed while building this, both worth recording because each
 * produced a WRONG answer on the real migration chain:
 *
 *  1. Statement splitting on `;` must skip dollar-quoted blocks. Migration 09 wraps its
 *     revokes in `do $$ ... $$`, and treating the block's interior as separate statements
 *     made the scanner read revoke text as if it were a grant.
 *  2. The grantee list is everything after the LAST `to` in the statement, not the first.
 *     The first version used the first `to`, so in a `do` block it swept up every later
 *     `revoke ... from public, anon, authenticated` and reported `anon` as a grantee.
 *
 * Only statements that BEGIN with `grant` are considered. Anything inside dynamic SQL
 * (`execute format('grant ...')`) is deliberately out of scope — see the file header.
 */
function anonOrPublicGrants(body) {
  const hits = [];

  // Split into top-level statements, skipping dollar-quoted bodies.
  const statements = [];
  let buf = '';
  let inDollar = false;
  for (let i = 0; i < body.length; i += 1) {
    if (body.startsWith('$$', i)) {
      inDollar = !inDollar;
      buf += '$$';
      i += 1;
      continue;
    }
    if (body[i] === ';' && !inDollar) {
      statements.push(buf);
      buf = '';
      continue;
    }
    buf += body[i];
  }
  if (buf.trim()) statements.push(buf);

  for (const raw of statements) {
    const stmt = raw.trim();
    // Must be a grant at statement level. `do $$ ... $$` blocks, revokes and everything
    // else are out of scope by construction.
    if (!/^grant\b/i.test(stmt)) continue;
    if (stmt.includes(ALLOW)) continue;

    // Grantees follow the LAST top-level `to`. Using the first would over-capture whenever
    // the privilege list itself contains the word "to" or the statement is malformed.
    const matches = [...stmt.matchAll(/\bto\b/gi)];
    if (matches.length === 0) continue;
    const last = matches[matches.length - 1];
    const grantees = stmt
      .slice(last.index + last[0].length)
      .split(',')
      .map((g) =>
        g
          .replace(/[;\s"'`\])]+$/g, '')
          .replace(/^[\s"'`\[(]+/g, '')
          .trim()
          .toLowerCase(),
      )
      .filter(Boolean);

    for (const g of grantees) {
      // `public` as a grantee is GRANT's PUBLIC pseudo-role: every role, including anon.
      if (g === 'anon' || g === 'public') {
        hits.push({ statement: stmt.replace(/\s+/g, ' ').slice(0, 160), grantee: g });
      }
    }
  }
  return hits;
}

const files = readdirSync(MIGDIR)
  .filter((f) => f.endsWith('.sql'))
  .sort();

// ---------------------------------------------------------------------------------------

test('no migration grants anything to anon or PUBLIC', () => {
  const offenders = [];
  for (const f of files) {
    const body = stripComments(readFileSync(path.join(MIGDIR, f), 'utf8'));
    for (const hit of anonOrPublicGrants(body)) {
      offenders.push(`${f}: [${hit.grantee}] ${hit.statement}`);
    }
  }
  if (offenders.length) {
    throw new Error(
      `${offenders.length} grant(s) to anon/PUBLIC found. anon is the unauthenticated role; ` +
        `objects reachable by it must be gated explicitly and deliberately, not granted by a ` +
        `migration: ${offenders.join(' || ')}`,
    );
  }
});

test('the chain is not empty (an empty scan would pass vacuously)', () => {
  if (files.length < 20) {
    throw new Error(`expected the full migration chain, found ${files.length} files`);
  }
  const total = files.reduce((n, f) => n + readFileSync(path.join(MIGDIR, f), 'utf8').length, 0);
  if (total < 50_000) {
    throw new Error(`the chain is unexpectedly small (${total} chars); the scan may be wrong`);
  }
});

test('the rule is not vacuous: the chain DOES grant to authenticated and service_role', () => {
  // If a refactor made the scanner blind to all grants, this would fail.
  const withGrants = files.filter((f) =>
    /\bgrant\b[\s\S]*\bto\b[\s\S]*\b(authenticated|service_role)\b/i.test(
      stripComments(readFileSync(path.join(MIGDIR, f), 'utf8')),
    ),
  );
  if (withGrants.length < 5) {
    throw new Error(
      `expected several migrations granting to authenticated/service_role, found ` +
        `${withGrants.length}. The scanner is probably broken, not the migrations.`,
    );
  }
});

// ---------------------------------------------------------------------------------------
// Negative controls.
// ---------------------------------------------------------------------------------------

test('NEGATIVE CONTROL: detects grant select on a new table to anon', () => {
  // The exact surviving mutation. Must be caught.
  const hits = anonOrPublicGrants('grant select on public.new_table to anon;');
  if (hits.length !== 1) throw new Error('failed to catch a plain SELECT grant to anon');
});

test('NEGATIVE CONTROL: detects grant to anon as one of several grantees', () => {
  const hits = anonOrPublicGrants('grant select, insert on public.t to authenticated, anon;');
  if (hits.length !== 1) throw new Error('failed to catch anon in a multi-grantee list');
});

test('NEGATIVE CONTROL: detects grant to PUBLIC pseudo-role', () => {
  const hits = anonOrPublicGrants('grant select on public.t to public;');
  if (hits.length !== 1) throw new Error('failed to catch GRANT ... TO PUBLIC');
});

test('NEGATIVE CONTROL: detects a multi-line grant statement', () => {
  const hits = anonOrPublicGrants('grant select,\n       insert\n  on public.t\n  to anon;');
  if (hits.length !== 1) throw new Error('failed to catch a grant split across lines');
});

test('NEGATIVE CONTROL: does NOT flag legitimate authenticated grants', () => {
  const cases = [
    'grant select, insert, update on public.growth_tasks to authenticated;',
    'grant execute on function public.growth_is_owner() to authenticated;',
    'grant select on public.growth_agent_runs to service_role;',
    'grant execute on function public.purge_site_analytics(interval) to service_role;',
  ];
  for (const sql of cases) {
    const hits = anonOrPublicGrants(sql);
    if (hits.length !== 0) throw new Error(`wrongly flagged a legitimate grant: ${sql}`);
  }
});

test('NEGATIVE CONTROL: does NOT flag a revoke', () => {
  const hits = anonOrPublicGrants('revoke all on public.t from anon, authenticated;');
  if (hits.length !== 0) throw new Error('wrongly flagged a revoke');
});

test('NEGATIVE CONTROL: does NOT flag a grant inside a comment', () => {
  const body = stripComments('-- grant all on public.t to anon;\nselect 1;');
  const hits = anonOrPublicGrants(body);
  if (hits.length !== 0) throw new Error('a commented-out grant was treated as code');
});

test('NEGATIVE CONTROL: does NOT confuse schema public with grantee PUBLIC', () => {
  // `on public.t to authenticated` must not match, because `public` is the SCHEMA there.
  const hits = anonOrPublicGrants('grant select on public.t to authenticated;');
  if (hits.length !== 0) throw new Error('confused the public schema with the PUBLIC role');
});

const failed = results.filter((r) => !r.ok);
console.log(
  JSON.stringify(
    {
      ok: failed.length === 0,
      passed: results.length - failed.length,
      total: results.length,
      files_scanned: files.length,
      results,
    },
    null,
    2,
  ),
);
process.exit(failed.length === 0 ? 0 : 1);
