/**
 * Guard: every `create extension` in the migration chain must name a schema.
 *
 * Why this exists.
 *
 * `supabase_admin`'s default privileges cannot be changed from a project role — Supabase
 * documents this as by design. Those defaults apply only to objects `supabase_admin` creates
 * in `public`, and in practice that happens when an extension is created in `public`.
 *
 * Production currently has zero such objects and every extension in `extensions`
 * (VERIFIED LIVE 2026-12-12), so the residue cannot be triggered today. That is a fact about
 * today, not a property of the schema — and the schema is what this repository controls.
 *
 * `create extension if not exists pg_trgm;` with no `schema` clause lands in `public` and
 * silently creates the trigger condition. A bare keyword is all that separates a safe
 * migration from one that reopens a finding that no amount of SQL can then close.
 *
 * This is a lint, not a proof: it reads text. It cannot see a `create extension` assembled by
 * dynamic SQL. That limitation is stated rather than hidden.
 *
 * Run: npm run verify:extension-schema
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { stripComments } from './sql-normalise.mjs';

const repoRoot = new URL('../../', import.meta.url).pathname;
const MIGDIR = path.join(repoRoot, 'supabase/migrations');
const LOOSE_DIR = path.join(repoRoot, 'supabase');

const results = [];
const test = (name, fn) => {
  try {
    fn();
    results.push({ name, ok: true });
  } catch (err) {
    results.push({ name, ok: false, detail: err.message.split('\n')[0] });
  }
};

/** Every `create extension` statement in a SQL file, comment-stripped. */
function extensionStatements(sql) {
  const clean = stripComments(sql);
  return [
    ...clean.matchAll(/create\s+extension\s+(?:if\s+not\s+exists\s+)?([\w"-]+)([^;]*)/gi),
  ].map((m) => ({
    name: m[1],
    rest: m[2].replace(/\s+/g, ' ').trim(),
    raw: m[0].replace(/\s+/g, ' ').trim(),
  }));
}

const migrationFiles = readdirSync(MIGDIR).filter((f) => f.endsWith('.sql'));

test('every create extension in the migration chain names a schema', () => {
  const offenders = [];
  for (const file of migrationFiles) {
    const sql = readFileSync(path.join(MIGDIR, file), 'utf8');
    for (const st of extensionStatements(sql)) {
      // `with schema X` or `schema X` both place it explicitly.
      if (!/\bschema\s+[\w"]+/i.test(st.rest)) {
        offenders.push(`${file}: ${st.raw}`);
      }
    }
  }
  if (offenders.length) {
    throw new Error(
      `create extension without an explicit schema (lands in public, reopening the ` +
        `supabase_admin residual): ${offenders.join(' | ')}`,
    );
  }
});

test('no extension is created in the public schema anywhere in the repo', () => {
  // The clause that would be equally wrong, spelled out.
  const offenders = [];
  const scan = (dir, files) => {
    for (const f of files) {
      const sql = readFileSync(path.join(dir, f), 'utf8');
      for (const st of extensionStatements(sql)) {
        if (/\bschema\s+public\b/i.test(st.rest)) offenders.push(`${f}: ${st.raw}`);
      }
    }
  };
  scan(MIGDIR, migrationFiles);
  const loose = readdirSync(LOOSE_DIR, { withFileTypes: true })
    .filter((d) => d.isFile() && d.name.endsWith('.sql'))
    .map((d) => d.name);
  scan(LOOSE_DIR, loose);
  if (offenders.length) {
    throw new Error(`create extension pointing at public: ${offenders.join(' | ')}`);
  }
});

test('the guard actually detects an unqualified create extension', () => {
  // Negative control. Without this, the two tests above could pass because the regex never
  // matches anything — a guard that cannot fail is not a guard.
  const bad = 'create extension if not exists pg_trgm;';
  const found = extensionStatements(bad);
  if (found.length !== 1) throw new Error('guard failed to match a plain create extension');
  if (/\bschema\s+/i.test(found[0].rest)) throw new Error('guard thinks a schema was named');
  const good = 'create extension if not exists pg_trgm with schema extensions;';
  const g = extensionStatements(good);
  if (!/\bschema\s+[\w"]+/i.test(g[0].rest)) throw new Error('guard missed a valid schema clause');
});

test('the guard ignores commented-out create extension', () => {
  // A commented example must not fail the build; equally, it must not count as a real one.
  const commented = '-- create extension if not exists pg_trgm;\nselect 1;';
  if (extensionStatements(commented).length !== 0) {
    throw new Error('comment stripping failed — a commented statement was counted as real');
  }
});

const failed = results.filter((r) => !r.ok);
console.log(
  JSON.stringify(
    {
      ok: failed.length === 0,
      passed: results.length - failed.length,
      total: results.length,
      files_scanned: migrationFiles.length,
      results,
    },
    null,
    2,
  ),
);
process.exit(failed.length === 0 ? 0 : 1);
