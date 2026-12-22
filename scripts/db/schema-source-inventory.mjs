#!/usr/bin/env node
/**
 * Inventory every schema object the repository defines, and classify where it comes from.
 *
 * The question this answers: can a fresh database be reconstructed from version-controlled
 * artifacts, without an undocumented manual step?
 *
 * The canonical migration chain now includes the five historical Enquiries migrations, so
 * those production objects are no longer represented only by loose SQL. The full repository
 * inventory still includes staged-only access-model objects that are intentionally outside the
 * canonical chain; the report keeps those visible rather than implying they are installed by
 * migration replay.
 *
 * This script parses every `.sql` file under `supabase/` (excluding `migrations/`), records
 * what each creates, and reports the overlap with the migration chain. Overlap remains
 * important: an object defined in BOTH a loose file and a migration is ambiguous about which
 * source is authoritative unless the file is explicitly documented as provenance.
 *
 * Read-only, filesystem only.
 *
 * Run: npm run test:schema-inventory
 *      node scripts/db/schema-source-inventory.mjs --json
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const SUPABASE = path.join(repoRoot, 'supabase');
const MIGRATIONS = path.join(SUPABASE, 'migrations');

/**
 * Object kinds this scan recognises. Kept explicit rather than a general SQL parser: a
 * regex that over-matches produces noise (an earlier reconciliation pass reported "foo",
 * "record" and "or" as objects) and noise in a security inventory is dangerous.
 */
const KINDS = [
  { kind: 'table', re: /create\s+table\s+(?:if\s+not\s+exists\s+)?([a-z_"][\w."]*)/gi },
  { kind: 'view', re: /create\s+(?:or\s+replace\s+)?view\s+([a-z_"][\w."]*)/gi },
  { kind: 'function', re: /create\s+(?:or\s+replace\s+)?function\s+([a-z_"][\w."]*)\s*\(/gi },
  {
    kind: 'index',
    re: /create\s+(?:unique\s+)?index\s+(?:concurrently\s+)?(?:if\s+not\s+exists\s+)?([a-z_"][\w."]*)/gi,
  },
  { kind: 'policy', re: /create\s+policy\s+([a-z_"][\w."]*)/gi },
  { kind: 'trigger', re: /create\s+(?:or\s+replace\s+)?trigger\s+([a-z_"][\w."]*)/gi },
  { kind: 'type', re: /create\s+type\s+([a-z_"][\w."]*)/gi },
  { kind: 'extension', re: /create\s+extension\s+(?:if\s+not\s+exists\s+)?([a-z_"][\w."]*)/gi },
  { kind: 'schema', re: /create\s+schema\s+(?:if\s+not\s+exists\s+)?([a-z_"][\w."]*)/gi },
];

/** Remove comments and string bodies so prose cannot be parsed as DDL. */
function strip(sql) {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--[^\n]*/g, ' ')
    .replace(/\$\$[\s\S]*?\$\$/g, ' ')
    .replace(/'(?:[^']|'')*'/g, "''");
}

function normalise(name) {
  return name
    .replace(/"/g, '')
    .replace(/^public\./i, '')
    .toLowerCase();
}

/** Objects created by one SQL file. */
function objectsIn(sql) {
  const clean = strip(sql);
  const out = [];
  for (const { kind, re } of KINDS) {
    for (const m of clean.matchAll(re)) {
      out.push({ kind, name: normalise(m[1]) });
    }
  }
  return out;
}

function sqlFiles(dir, { recursive = false } = {}) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      if (recursive) out.push(...sqlFiles(full, { recursive }));
    } else if (entry.endsWith('.sql')) {
      out.push(full);
    }
  }
  return out;
}

// --- Gather ------------------------------------------------------------------
const migrationFiles = readdirSync(MIGRATIONS)
  .filter((f) => f.endsWith('.sql'))
  .sort()
  .map((f) => path.join(MIGRATIONS, f));

const looseFiles = [
  ...readdirSync(SUPABASE)
    .filter((f) => f.endsWith('.sql'))
    .map((f) => path.join(SUPABASE, f)),
  ...sqlFiles(path.join(SUPABASE, 'staged'), { recursive: true }),
].sort();

/** object key -> { kind, definedIn: [paths] } */
const registry = new Map();
function record(file, sql) {
  for (const obj of objectsIn(sql)) {
    const key = `${obj.kind}:${obj.name}`;
    if (!registry.has(key)) registry.set(key, { kind: obj.kind, name: obj.name, definedIn: [] });
    const entry = registry.get(key);
    const rel = path.relative(repoRoot, file);
    if (!entry.definedIn.includes(rel)) entry.definedIn.push(rel);
  }
}

for (const f of migrationFiles) record(f, readFileSync(f, 'utf8'));
for (const f of looseFiles) record(f, readFileSync(f, 'utf8'));

// --- Classify ----------------------------------------------------------------
const inMigrations = (e) => e.definedIn.some((p) => p.startsWith('supabase/migrations/'));
const inLoose = (e) => e.definedIn.some((p) => !p.startsWith('supabase/migrations/'));
const inStaged = (e) => e.definedIn.some((p) => p.includes('supabase/staged/'));

const rows = [...registry.values()]
  .map((e) => {
    let status;
    if (inMigrations(e) && (inLoose(e) || inStaged(e))) status = 'AMBIGUOUS_BOTH';
    else if (inMigrations(e)) status = 'MIGRATION_ONLY';
    else if (inStaged(e)) status = 'STAGED_ONLY';
    else status = 'LOOSE_ONLY';
    return { ...e, status };
  })
  .sort(
    (a, b) =>
      a.status.localeCompare(b.status) ||
      a.kind.localeCompare(b.kind) ||
      a.name.localeCompare(b.name),
  );

const byStatus = rows.reduce((acc, r) => {
  acc[r.status] = (acc[r.status] ?? 0) + 1;
  return acc;
}, {});

const fileSummary = [...migrationFiles, ...looseFiles].map((f) => {
  const sql = readFileSync(f, 'utf8');
  const objs = objectsIn(sql);
  const rel = path.relative(repoRoot, f);
  return {
    file: rel,
    category: rel.startsWith('supabase/migrations/')
      ? 'migration'
      : rel.includes('supabase/staged/')
        ? 'staged (not applied by any script)'
        : 'loose (not a migration)',
    sha256: createHash('sha256').update(sql).digest('hex'),
    objects_created: objs.length,
    kinds: [...new Set(objs.map((o) => o.kind))].sort(),
  };
});

const result = {
  summary: {
    migration_files: migrationFiles.length,
    loose_sql_files: looseFiles.filter((f) => !f.includes('staged')).length,
    staged_sql_files: looseFiles.filter((f) => f.includes('staged')).length,
    distinct_objects: rows.length,
    by_status: byStatus,
    reconstructable_from_migrations_alone:
      rows.filter((r) => r.status === 'LOOSE_ONLY' || r.status === 'STAGED_ONLY').length === 0,
  },
  objects_outside_migration_chain: rows.filter(
    (r) => r.status === 'LOOSE_ONLY' || r.status === 'STAGED_ONLY',
  ),
  ambiguous_objects: rows.filter((r) => r.status === 'AMBIGUOUS_BOTH'),
  files: fileSummary,
};

if (process.argv.includes('--json')) {
  console.log(JSON.stringify(result, null, 2));
} else {
  const pad = (s, n) => String(s ?? '').padEnd(n);
  console.log('=== Schema source inventory ===\n');
  console.log(`migration files:      ${result.summary.migration_files}`);
  console.log(`loose SQL files:      ${result.summary.loose_sql_files}`);
  console.log(`staged SQL files:     ${result.summary.staged_sql_files}`);
  console.log(`distinct objects:     ${result.summary.distinct_objects}`);
  console.log(`by status:            ${JSON.stringify(byStatus)}`);
  console.log(
    `\nreconstructable from migrations alone: ${result.summary.reconstructable_from_migrations_alone ? 'YES' : 'NO'}`,
  );

  if (result.objects_outside_migration_chain.length) {
    console.log('\n--- Objects NOT established by the migration chain ---');
    for (const r of result.objects_outside_migration_chain) {
      console.log(
        `  ${pad(r.kind, 10)}${pad(r.name, 40)}${r.status}  <- ${r.definedIn.join(', ')}`,
      );
    }
  }
  if (result.ambiguous_objects.length) {
    console.log('\n--- Objects defined BOTH in a migration and outside it ---');
    for (const r of result.ambiguous_objects) {
      console.log(`  ${pad(r.kind, 10)}${pad(r.name, 40)}${r.definedIn.join(' | ')}`);
    }
  }
  console.log('\n--- Files ---');
  for (const f of result.files) {
    if (f.category !== 'migration') {
      console.log(`  ${pad(f.file, 48)}${pad(f.category, 34)}${f.objects_created} objects`);
    }
  }
}
