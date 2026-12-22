/**
 * Verify that the five canonical historical Enquiries migrations reconstruct the archived
 * final production schema. This replaces the consolidated pseudo-baseline test: the
 * deployable migration directory now records the original cumulative history instead of
 * hiding it behind a single net-state file.
 *
 * The evidence file is an archived read-only capture. This test proves consistency with that
 * artifact in a disposable PGlite database; it is not a live Supabase check.
 *
 * Run: npm run test:baseline-fidelity
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { shapedScaffold } from '../backup/lib/shaped-db.mjs';
import { ENQUIRIES_HISTORY_MIGRATIONS } from './base-schema.mjs';

const aclGrants = (acl) =>
  acl
    .replace(/^\{|\}$/g, '')
    .split(',')
    .map((entry) => entry.split('/')[0])
    .sort();

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const EVIDENCE = path.join(
  repoRoot,
  'docs/production-reconciliation-2026-12-12/evidence/production-only-entries-2026-12-12.json',
);
const evidence = JSON.parse(readFileSync(EVIDENCE, 'utf8'));
const results = [];
const test = async (name, fn) => {
  try {
    await fn();
    results.push({ name, ok: true });
  } catch (err) {
    results.push({ name, ok: false, detail: err.message.split('\n')[0] });
  }
};

const historyEntries = evidence.entries;
const db = await shapedScaffold({ includeBaseSchema: false });
try {
  await test('the five canonical files map one-to-one to the archived Enquiries versions', () => {
    assert.equal(ENQUIRIES_HISTORY_MIGRATIONS.length, 5);
    assert.equal(historyEntries.length, 5);
    for (let index = 0; index < historyEntries.length; index += 1) {
      const entry = historyEntries[index];
      const file = path.basename(ENQUIRIES_HISTORY_MIGRATIONS[index]);
      assert.equal(file, `${entry.version}_${entry.name}.sql`);
      const actual = readFileSync(path.join(repoRoot, ENQUIRIES_HISTORY_MIGRATIONS[index]), 'utf8');
      const expected = entry.statements.join('\n').trimEnd() + '\n';
      assert.equal(actual, expected, `${file} differs from archived SQL statements`);
    }
  });

  await test('the historical SQL does not read or modify the migration ledger', () => {
    const sql = historyEntries.flatMap((entry) => entry.statements).join('\n');
    assert.doesNotMatch(sql, /supabase_migrations/i);
  });

  const failures = [];
  for (const relative of ENQUIRIES_HISTORY_MIGRATIONS) {
    try {
      await db.exec(readFileSync(path.join(repoRoot, relative), 'utf8'));
    } catch (err) {
      failures.push(`${path.basename(relative)}: ${err.message.split('\n')[0]}`);
      break;
    }
  }
  await test('all five historical migrations replay in order on a fresh disposable database', () => {
    assert.deepEqual(failures, []);
  });

  const columns = (
    await db.query(
      `select column_name from information_schema.columns
        where table_schema = 'public' and table_name = 'enquiries'
        order by ordinal_position`,
    )
  ).rows.map((row) => row.column_name);
  await test('the replay yields the recorded Enquiries columns, in ordinal order', () => {
    assert.deepEqual(columns, evidence.net_schema_captured_separately.column_names);
  });

  const table = (
    await db.query(
      `select pg_get_userbyid(c.relowner) as owner,
              c.relacl::text as acl,
              c.relrowsecurity as rls_enabled
         from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = 'enquiries'`,
    )
  ).rows[0];
  const constraints = (
    await db.query(
      `select count(*)::int as n from pg_constraint c
        join pg_class t on t.oid = c.conrelid
        join pg_namespace n on n.oid = t.relnamespace
       where n.nspname = 'public' and t.relname = 'enquiries'`,
    )
  ).rows[0].n;
  const indexes = (
    await db.query(
      `select count(*)::int as n from pg_indexes
        where schemaname = 'public' and tablename = 'enquiries'`,
    )
  ).rows[0].n;
  const policies = (
    await db.query(
      `select count(*)::int as n from pg_policies
        where schemaname = 'public' and tablename = 'enquiries'`,
    )
  ).rows[0].n;

  await test('the replay reproduces Enquiries ownership, RLS, constraints, indexes and policies', () => {
    const expected = evidence.net_schema_captured_separately;
    assert.equal(table.owner, expected.owner);
    assert.equal(table.rls_enabled, expected.rls_enabled);
    assert.deepEqual(aclGrants(table.acl), aclGrants(expected.acl));
    assert.equal(constraints, expected.constraints);
    assert.equal(indexes, expected.indexes);
    assert.equal(policies, expected.policy_count);
  });

  const metrics = (
    await db.query(
      `select p.prosecdef as security_definer,
              p.provolatile as volatility,
              p.proconfig::text as config,
              p.proacl::text as acl,
              pg_get_functiondef(p.oid) as definition
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'enquiry_metrics'`,
    )
  ).rows[0];
  await test('the final enquiry_metrics() is the Africa/Lagos SECURITY INVOKER definition', () => {
    assert.ok(metrics);
    assert.equal(metrics.security_definer, false);
    assert.equal(metrics.volatility, 's');
    assert.match(metrics.config, /search_path/);
    assert.match(metrics.definition, /Africa\/Lagos/);
    assert.match(metrics.definition, /'orders'/);
    assert.match(metrics.definition, /'months'/);
    assert.deepEqual(aclGrants(metrics.acl), ['postgres=X', 'service_role=X']);
  });
} finally {
  await db.close();
}

const failed = results.filter((result) => !result.ok);
console.log(
  JSON.stringify(
    {
      ok: failed.length === 0,
      passed: results.length - failed.length,
      total: results.length,
      provenance: 'archived snapshot; PGlite replay only; no live Supabase query',
      results,
    },
    null,
    2,
  ),
);
process.exit(failed.length === 0 ? 0 : 1);
