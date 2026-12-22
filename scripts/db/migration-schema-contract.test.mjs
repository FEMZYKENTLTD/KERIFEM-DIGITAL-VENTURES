#!/usr/bin/env node
/**
 * Replay every canonical migration on a fresh Supabase-shaped PGlite database and
 * compare every public table/view and column name to the checked-in schema contract.
 *
 * This catches a migration that stops creating a table or field even when the remaining
 * SQL still executes. It is a repository migration-output check, NOT a production catalog
 * comparison: auth/storage/roles are fixture scaffolding and staged SQL is intentionally
 * not applied.
 *
 * Run: npm run test:migration-schema-contract
 */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { shapedScaffold } from '../backup/lib/shaped-db.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const MIGRATIONS_DIR = path.join(ROOT, 'supabase/migrations');
const CONTRACT_PATH = path.join(ROOT, 'scripts/db/migration-schema-contract.json');
const contract = JSON.parse(readFileSync(CONTRACT_PATH, 'utf8'));
const migrationFiles = readdirSync(MIGRATIONS_DIR)
  .filter((file) => file.endsWith('.sql'))
  .sort();

function sourceFiles(directory, out = []) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) sourceFiles(fullPath, out);
    else if (/\.(?:ts|tsx|js|jsx)$/.test(entry.name)) out.push(fullPath);
  }
  return out;
}

function applicationRelations() {
  const relations = new Set();
  const fromCall = /\b(?:db|client)\s*(?:\r?\n\s*)?\.from\(\s*(['\"])([a-z_][a-z0-9_]*)\1\s*\)/gi;
  for (const directory of ['app', 'lib']) {
    for (const file of sourceFiles(path.join(ROOT, directory))) {
      const source = readFileSync(file, 'utf8');
      for (const match of source.matchAll(fromCall)) relations.add(match[2]);
    }
  }
  return [...relations].sort();
}

assert.equal(
  migrationFiles.length,
  contract.migrationFileCount,
  'canonical migration count changed; review and update the schema contract deliberately',
);

const db = await shapedScaffold({ includeBaseSchema: false });
try {
  for (const file of migrationFiles) {
    await db.exec(readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8'));
  }

  async function publicRelations(relkinds) {
    const placeholders = relkinds.map((_, index) => `$${index + 1}`).join(', ');
    const { rows } = await db.query(
      `select c.relname as relation_name, a.attname as column_name
         from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
         join pg_attribute a on a.attrelid = c.oid
        where n.nspname = 'public'
          and c.relkind in (${placeholders})
          and a.attnum > 0 and not a.attisdropped
        order by c.relname, a.attnum`,
      relkinds,
    );
    const result = {};
    for (const row of rows) {
      (result[row.relation_name] ??= []).push(row.column_name);
    }
    return result;
  }

  const actualTables = await publicRelations(['r', 'p']);
  const actualViews = await publicRelations(['v', 'm']);

  assert.deepEqual(
    actualTables,
    contract.tables,
    'public table or column names differ from the reviewed canonical migration contract',
  );
  assert.deepEqual(
    actualViews,
    contract.views,
    'public view or column names differ from the reviewed canonical migration contract',
  );

  const createdRelations = new Set([...Object.keys(actualTables), ...Object.keys(actualViews)]);
  const applicationRelationNames = applicationRelations();
  const missingApplicationRelations = applicationRelationNames.filter(
    (relation) => !createdRelations.has(relation),
  );
  assert.deepEqual(
    missingApplicationRelations,
    [],
    'an app/lib Supabase table reference does not exist in the full migration replay',
  );

  const tableColumnCount = Object.values(actualTables).reduce(
    (sum, columns) => sum + columns.length,
    0,
  );
  const viewColumnCount = Object.values(actualViews).reduce(
    (sum, columns) => sum + columns.length,
    0,
  );
  assert.equal(Object.keys(actualTables).length, contract.tableCount);
  assert.equal(tableColumnCount, contract.tableColumnCount);
  assert.equal(Object.keys(actualViews).length, contract.viewCount);
  assert.equal(viewColumnCount, contract.viewColumnCount);

  console.log(
    `PASS ${migrationFiles.length} canonical migrations replayed; ` +
      `${Object.keys(actualTables).length} public tables with ${tableColumnCount} columns, ` +
      `${Object.keys(actualViews).length} view(s) with ${viewColumnCount} columns match the schema contract; ` +
      `${applicationRelationNames.length} app/lib relation references resolve.`,
  );
  console.log(
    'SCOPE: repository-only PGlite replay; this does not inspect or change live Supabase. ' +
      'Staged-only manager tables and Supabase-managed auth/storage objects are outside this contract.',
  );
} finally {
  await db.close();
}
