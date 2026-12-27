#!/usr/bin/env node
/**
 * Guard: every environment variable the code reads must be documented in `.env.example`
 * or on the shared ignore-list below.
 *
 * Aibase's assessment flagged `env_vars_missing_from_example` listing 20+ referenced
 * variables absent from `.env.example` (recommendation 09). It scored a static read-only
 * copy, so it also counted variables that are not configuration at all: `process.env.NODE_ENV`
 * and `process.env.PATH` are set by the runtime, and `process.env.CI` is set by the runner.
 * The real defect is narrower but genuine: a fresh clone that follows `.env.example`
 * cannot run the backup pipeline, because every `BACKUP_*` variable is undocumented.
 *
 * This is a network-free data-invariant check, so it can run on every pull request.
 *
 * Run: npm run test:env-example
 */
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');

/**
 * Variables that are not configuration and must not appear in `.env.example`.
 * Each entry is a reason: an unexamined allow-list is how this check rots.
 */
const notConfiguration = {
  NODE_ENV: 'set by Node and by the Next.js runtime; overriding it in a dotenv file is a footgun',
  CI: 'set by GitHub Actions and other runners; never read from a dotenv file',
  PATH: 'set by the shell; documenting it in .env.example would invite people to clobber it',
  HOME: 'set by the OS',
  PGBIN: 'resolved from the environment or defaulted by the backup scripts',
  PSQL_BIN: 'resolved from the environment or defaulted by the backup scripts',
  PGPORT: 'set by libpq environments; the scripts default it',
  PG_RESTORE_BIN: 'resolved from the environment or defaulted by the backup scripts',
  GITHUB_REPOSITORY: 'injected by GitHub Actions',
  GITHUB_RUN_ID: 'injected by GitHub Actions',
  GITHUB_RUN_ATTEMPT: 'injected by GitHub Actions',
  VERCEL_ENV: 'injected by Vercel',
  VERCEL_GIT_COMMIT_REF: 'injected by Vercel for the Git commit being deployed',
  VERCEL_GIT_COMMIT_SHA: 'injected by Vercel for the commit SHA being deployed',
  BACKUP_WORKFLOW_RUN_ID: 'injected by GitHub Actions for the running backup workflow',
};

const sourceGlobs = ['app', 'lib', 'components', 'scripts'];

const files = execFileSync(
  'git',
  [
    'ls-files',
    ...sourceGlobs.flatMap((g) => [
      `${g}/**/*.ts`,
      `${g}/**/*.tsx`,
      `${g}/**/*.mjs`,
      `${g}/**/*.cjs`,
    ]),
  ],
  { cwd: repoRoot, encoding: 'utf8' },
)
  .trim()
  .split('\n')
  .filter(Boolean);

const referenced = new Map();
for (const file of files) {
  const text = readFileSync(path.join(repoRoot, file), 'utf8');
  for (const match of text.matchAll(/process\.env\.([A-Z_][A-Z0-9_]*)/g)) {
    if (!referenced.has(match[1])) referenced.set(match[1], file);
  }
}

const example = readFileSync(path.join(repoRoot, '.env.example'), 'utf8');
const documented = new Set();
for (const match of example.matchAll(/^\s*#?\s*([A-Z_][A-Z0-9_]*)=/gm)) {
  documented.add(match[1]);
}

const undocumented = [...referenced.entries()]
  .filter(([name]) => !documented.has(name) && !notConfiguration[name])
  .sort(([a], [b]) => a.localeCompare(b));

const staleDocumented = [...documented].filter((name) => !referenced.has(name)).sort();

const problems = [];
const advisories = [];
if (undocumented.length > 0) {
  problems.push(
    `${undocumented.length} referenced variable(s) are not documented in .env.example:\n` +
      undocumented.map(([name, file]) => `  ${name}  (first seen in ${file})`).join('\n'),
  );
}
// Advisory only, never fatal. A variable can be read through a computed key
// (`process.env[name]`), through an env object passed into a helper, or by a runtime that
// this scan does not model -- so a "not referenced" result is a prompt to check, not proof
// of absence. Making it fatal would force deleting a real variable the day the scan
// misses an indirect read."
if (staleDocumented.length > 0) {
  advisories.push(
    `${staleDocumented.length} documented variable(s) were not matched by the direct-read scan; ` +
      `confirm they are still used (indirect reads are possible): ` +
      staleDocumented.join(', '),
  );
}

console.log(
  JSON.stringify(
    {
      ok: problems.length === 0,
      scannedFiles: files.length,
      referenced: referenced.size,
      documented: documented.size,
      unexaminedAllowList: Object.keys(notConfiguration),
      advisories,
      problems,
    },
    null,
    2,
  ),
);
process.exit(problems.length === 0 ? 0 : 1);
