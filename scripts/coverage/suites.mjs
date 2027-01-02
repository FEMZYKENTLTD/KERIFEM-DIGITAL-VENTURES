/**
 * The suite list the coverage run executes, and the reason each entry is in it.
 *
 * Coverage is only meaningful if the tests that produce it are real. Every entry here
 * runs actual source code from `lib/`, not a mock of it. Suites that need an external
 * service (a live Supabase project, a Postgres binary, a running server, a browser) are
 * listed in `excluded` with the reason, so nothing is silently dropped: the report says
 * what was not measured and why.
 *
 * Run through `npm run test:coverage`, which wraps this in c8.
 */
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');

/**
 * Suites measured. All of these are self-contained: in-process PGlite for database
 * work, no network, no external accounts.
 */
export const measured = [
  ['test:assistant', 'guide intent, follow-up, language and search modules'],
  ['test:dedupe', 'lead de-duplication'],
  ['test:qualify', 'qualification and proposal building'],
  ['test:analytics', 'analytics collection and reporting'],
  ['test:admin-permissions', 'admin permission matrix (application layer)'],
  ['test:free-analysis', 'free analysis pipeline'],
  ['test:intelligence', 'growth-os intelligence'],
  ['test:hunter', 'hunter adapter (mocked transport, real adapter)'],
  ['test:website-research', 'website research extraction'],
  ['test:osm-import', 'openstreetmap import'],
  ['test:gmail-oauth', 'gmail oauth crypto'],
  ['test:zod-resolver', 'contact form zod resolver'],
  ['test:guide', 'public guide search'],
  ['test:growthos', 'growth-os database behaviour (PGlite)'],
  ['test:manager-db', 'manager RLS and rate limiting (PGlite)'],
  ['test:hunter-contacts-db', 'hunter contacts persistence (PGlite)'],
  ['test:fixture-parity', 'fixture vs schema parity'],
  ['test:inventory-digest', 'inventory digest'],
  ['test:permission-matrix', 'grant matrix'],
  ['test:migrations', 'migration sequence replay'],
  ['test:migration-atomicity', 'migration atomicity and drift'],
  ['test:security-remediation', 'security remediation state'],
  ['verify:package', 'package documents still match re-derived reality'],
  ['test:coverage-gate', 'coverage gate rejects forged summaries'],
  ['test:base-schema-single-source', 'exactly one definition of enquiries, anywhere'],
  ['test:privilege-regression', 'no migration can reintroduce the anon exposure or an unpinned definer'],
  ['test:baseline-fidelity', 'the five-file Enquiries history matches archived catalog evidence, by column NAME'],
  ['test:loose-sql-provenance', 'loose SQL stays provenance, never becomes authoritative'],
  ['test:threat-model-facts', 'latent-vs-active severity claims still hold in the schema'],
  ['test:purge-hardening', 'purge_site_analytics: exploit, fix, and legitimate behaviour preserved'],
  ['test:anon-grant-guard', 'no migration may grant to anon or PUBLIC (closes the §3.1 gap)'],
  ['test:logical-completeness', 'the logical export covers every table, verified against the catalog'],
  ['test:dr-drill', 'restore drill: completeness plus row fidelity, against an independent manifest'],
  ['test:restore-usability', 'a restore is USABLE: sequences, atomicity, trigger state, FK ordering'],
  ['test:mutation-b1-b4', 'every B1-B4 fix has a suite that FAILS when the fix is reverted'],
  ['test:fixture-parity-mutation', 'closing the red parity suite did not hollow out its check'],
  ['test:production-fidelity', 'replays the archived production snapshot; proves pending-migration ordering'],
  ['test:default-privilege-owners', 'migration 10 halves the default-privilege hole; residual proven'],
  ['test:schema-inventory', 'objects outside the migration chain, ratcheted'],
  ['test:ledger-integrity', 'archived ledger evidence plus retained 28-file manifest alongside pending migrations'],
  ['test:backup', 'backup crypto, retention, manifest, storage, provenance'],
  ['test:e2e', 'full workflow (in-process)'],
  ['test:e2e-isolation', 'harness isolation: ports, timeouts, retry, cleanup'],
  ['test:portfolio-links', 'portfolio data invariants'],
  ['test:supabase-config', 'configuration selection (fail-closed)'],
  ['test:new-year', 'New Year 2027 chapter data and progression reducer'],
];

/** Suites that produce no coverage, and why. Kept explicit so the gap is auditable. */
export const excluded = [
  ['test:backup:scenarios', 'spawns child processes whose coverage is not merged here'],
  ['test:backup:logical', 'spawns child processes whose coverage is not merged here'],
  ['test:mutation-guards', 'runs mutants inside a disposable copy; coverage of a copy is noise'],
  // Both run against a real disposable cluster when PGBIN is set, which CI does and a
  // local pgserver venv can. Without it they exit 42 as a documented environment skip --
  // a skip, not a pass. Verified green with PGBIN on 2026-12-12: encrypted backup,
  // restore into a second empty database, row counts, tricky values, RLS as anon and
  // as authenticated.
  ['test:backup:pg', 'real cluster: needs PGBIN (initdb/pg_dump); exit 42 without it'],
  ['test:backup:full', 'real cluster: needs PGBIN; exit 42 without it, not a pass'],
  [
    'test:restore-real-pg',
    'real PostgreSQL: needs PG_BIN (initdb/postgres) and a pg driver; exit 42 without them. Run explicitly in a CI job that provisions them.',
  ],
  ['test:integration', 'needs a deployed preview environment and credentials'],
  ['test:smoke', 'needs a running production server'],
  ['test:site', 'needs a running production server and drives HTTP, not modules'],
  ['test:a11y', 'needs a browser engine'],
  ['test:partial-failure', 'long-running analysis, not a pass/fail suite'],
  // Reports the source-faithful unwrapped Enquiries history as a known exception and fails
  // if any additional non-atomic migration appears. Runner-level atomicity remains unverified.
  ['test:rerun-audit', 'per-migration re-run audit; known Enquiries exception is explicit'],
  ['test:migration-preflight', 'covered indirectly by test:mutation-guards'],
  ['test:admin-authorization', 'exercised by test:e2e'],
  [
    'test:c1:applied-migration',
    'disposable Supabase-shaped PostgreSQL 17 integration evidence; needs PGBIN, and child-process coverage is not merged',
  ],
];

const run = (script) =>
  execFileSync('npm', ['run', '-s', script], {
    cwd: repoRoot,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 900_000,
  });

const failures = [];
let passed = 0;

for (const [script] of measured) {
  const started = Date.now();
  try {
    run(script);
    passed += 1;
    process.stderr.write(`  PASS ${script} (${Date.now() - started}ms)\n`);
  } catch (err) {
    failures.push(script);
    const detail = `${err.stdout ?? ''}${err.stderr ?? ''}`.trim().split('\n').slice(-3).join(' | ');
    process.stderr.write(`  FAIL ${script}: ${detail}\n`);
  }
}

process.stderr.write(
  `\ncoverage suites: ${passed}/${measured.length} passed, ${failures.length} failed, ` +
    `${excluded.length} excluded (documented above)\n`,
);

if (failures.length > 0) {
  process.stderr.write(`failing: ${failures.join(', ')}\n`);
  process.exit(1);
}
