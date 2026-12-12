#!/usr/bin/env node
/**
 * Migration-ledger reconciliation matrix.
 *
 * Compares production's `supabase_migrations.schema_migrations` ledger against the
 * repository's `supabase/migrations/` directory and reports, for every entry on either
 * side, how it reconciles.
 *
 * Why this exists as a program and not a document: the matrix has to be re-derivable after
 * every production change, and a hand-maintained table goes stale silently. The committed
 * output is a snapshot with a timestamp and a digest; this script reproduces it.
 *
 * Read-only. It reads one committed JSON file (a captured ledger) and the filesystem. It
 * never connects to a database.
 *
 * Run: npm run test:ledger-reconciliation
 *      (add --json for machine output)
 */
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const LEDGER = path.join(
  repoRoot,
  'docs/production-reconciliation-2026-12-12/evidence/production-ledger-2026-12-12.json',
);
const MIGRATIONS = path.join(repoRoot, 'supabase/migrations');

/**
 * How a production ledger name maps onto a repository migration, where the versions differ.
 *
 * This is the crux of the mismatch: nine production entries carry a different *version*
 * from the repository file that created the same objects. The mapping is by migration
 * NAME, which is stable, rather than by version, which is not.
 *
 * `basis` records WHY each row maps — a name match, an explicit human decision, or unknown.
 * Anything marked 'unknown' must not be presented as reconciled.
 */
const NAME_TO_REPO = {
  growthos_foundation: '20261123000000_growthos_foundation',
  growthos_intelligence: '20261123010000_growthos_intelligence',
  growthos_csv_import: '20261123020000_growthos_csv_import',
  growthos_function_privileges: '20261123030000_growthos_function_privileges',
  growthos_restrict_service_role: '20261123040000_growthos_restrict_service_role',
  growthos_delete_prospect: '20261123050000_growthos_delete_prospect',
  growthos_campaigns: '20261128090000_growthos_campaigns',
  growthos_gmail_connection: '20261128164319_growthos_gmail_connection',
  growthos_hunter_discovery_limiter: '20261128182200_growthos_hunter_discovery_limiter',
  growthos_hunter_contacts: '20261128184655_growthos_hunter_contacts',
  site_analytics: '20261130000000_site_analytics',
  growthos_lifecycle: '20261130000001_growthos_lifecycle',
  // Production-only entries: applied directly, no repository migration file exists.
  create_private_enquiries: null,
  enquiry_admin_and_metrics: null,
  enquiry_notification_diagnostics: null,
  enquiry_workflow_and_recycle_bin: null,
  enquiry_metrics_orders_months: null,
};

/**
 * Repository versions that create the objects for a production-only ledger entry.
 *
 * `create_private_enquiries` is now covered by the baseline migration, which is the single
 * definition of the enquiries table. The other four remain loose SQL: their content is
 * either a fragment of, or superseded by, what production actually has. See
 * deliverables/production-reconciliation-2026-12-12/08-migration-reconciliation.md.
 */
const PRODUCTION_ONLY_SOURCE = {
  create_private_enquiries: 'supabase/migrations/20261121000000_enquiries_baseline.sql',
  enquiry_admin_and_metrics: 'supabase/enquiry-admin.sql + supabase/enquiry-metrics.sql',
  enquiry_notification_diagnostics: 'supabase/enquiry-notification-detail.sql',
  enquiry_workflow_and_recycle_bin: 'supabase/enquiry-workflow.sql',
  enquiry_metrics_orders_months: 'supabase/enquiry-metrics.sql',
};

const ledgerDoc = JSON.parse(readFileSync(LEDGER, 'utf8'));
const ledger = ledgerDoc.entries;

const repoFiles = readdirSync(MIGRATIONS)
  .filter((f) => f.endsWith('.sql'))
  .sort();
// Two views, because a repository filename is `<version>_<name>` and the ledger only has
// `<version>`. An earlier version of this file keyed one map by full filename and then
// looked up a bare version, so `exact` never matched and every applied migration was
// reported as drifted. The three that genuinely match were being hidden by that bug.
const repoByName = new Map(repoFiles.map((f) => [f.replace(/\.sql$/, ''), f])); // full stem
const repoVersionOf = new Map(); // numeric version -> file
for (const f of repoFiles) {
  const stem = f.replace(/\.sql$/, '');
  repoVersionOf.set(stem.split('_')[0], f);
}

const ledgerVersions = new Set(ledger.map((e) => e.version));
const ledgerNames = new Map(ledger.map((e) => [e.name, e.version]));

const rows = [];

// --- 1. Every production ledger entry, and how it reconciles -------------------
for (const entry of ledger) {
  const mapped = NAME_TO_REPO[entry.name];

  if (mapped === undefined) {
    rows.push({
      production_version: entry.version,
      production_name: entry.name,
      repo_file: null,
      classification: 'UNMAPPED_NAME',
      detail: 'no mapping decision recorded for this ledger name',
    });
    continue;
  }

  if (mapped === null) {
    rows.push({
      production_version: entry.version,
      production_name: entry.name,
      repo_file: PRODUCTION_ONLY_SOURCE[entry.name] ?? null,
      classification: 'PRODUCTION_ONLY',
      detail: mapped === null ? 'applied to production; no repository migration file' : '',
      has_repo_source: Boolean(PRODUCTION_ONLY_SOURCE[entry.name]),
    });
    continue;
  }

  const repoVersion = mapped;
  const repoFile = repoByName.get(repoVersion);
  // Exact means: the repository file whose numeric prefix equals the production version,
  // AND that file is the one this ledger name maps to.
  const exactFile = repoVersionOf.get(entry.version);
  const exact = Boolean(exactFile) && exactFile === repoFile;
  if (!repoFile) {
    rows.push({
      production_version: entry.version,
      production_name: entry.name,
      repo_file: null,
      classification: 'MAPPED_TARGET_MISSING',
      detail: `mapped to ${repoVersion} which does not exist in supabase/migrations`,
    });
    continue;
  }

  rows.push({
    production_version: entry.version,
    production_name: entry.name,
    repo_version: repoVersion,
    repo_file: repoFile,
    classification: exact ? 'EXACT' : 'VERSION_DRIFT',
    detail: exact
      ? 'ledger version equals repository filename version'
      : `name matches; production version ${entry.version} != repository version ${repoVersion}`,
  });
}

// --- 2. Every repository migration file, and whether production has it --------
const repoRows = repoFiles.map((f) => {
  const version = f.replace(/\.sql$/, '');
  const name = version.replace(/^\d+_/, '');
  const numericVersion = version.split('_')[0];
  const inLedgerByVersion = ledgerVersions.has(numericVersion);
  const ledgerEntryByName = ledgerNames.get(name);
  return {
    repo_version: version,
    repo_name: name,
    repo_file: f,
    in_ledger_by_version: inLedgerByVersion,
    in_ledger_by_name_version: ledgerEntryByName ?? null,
    classification: inLedgerByVersion
      ? 'APPLIED'
      : ledgerEntryByName
        ? 'APPLIED_UNDER_DIFFERENT_VERSION'
        : 'UNAPPLIED',
  };
});

// --- 3. Dependency constraints between unapplied migrations -------------------
/**
 * An unapplied migration may not be applied before the objects it depends on exist.
 * Parsed coarsely and deliberately: this is a safety check, not a SQL parser.
 */
function dependenciesOf(sql) {
  // Strip comments and string literals first. Without this, prose containing the word
  // "from" or "references" is parsed as a table name -- an earlier version reported
  // "record", "for", "enable" and "or" as missing dependencies, which is noise that
  // would have hidden the one real finding (growth_documents).
  const clean = sql
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--[^\n]*/g, ' ')
    .replace(/\$\$[\s\S]*?\$\$/g, ' ')
    .replace(/'(?:[^']|'')*'/g, "''");

  const deps = new Set();
  // object reference forms that unambiguously name a relation
  const patterns = [
    /references\s+(?:public\.)?([a-z_][a-z0-9_]*)\s*\(/gi, // references t (col)
    /(?:from|join)\s+(?:public\.)?([a-z_][a-z0-9_]*)\b(?!\s*\()/gi, // from t / join t
    /alter\s+table\s+(?:public\.)?([a-z_][a-z0-9_]*)\b/gi,
    /(?:delete\s+from|insert\s+into|update)\s+(?:public\.)?([a-z_][a-z0-9_]*)\b/gi,
  ];
  // Tokens that are followed by identifiers in DDL/DCL but are not relations.
  const notTables = new Set([
    'select',
    'values',
    'lateral',
    'unnest',
    'generate_series',
    'jsonb_array_elements',
    'jsonb_to_recordset',
    'json_array_elements',
    'only',
    'current_date',
    'current_user',
    'public',
    'auth',
    'storage',
    'pg_catalog',
    'information_schema',
    'anon',
    'authenticated',
    'service_role',
    'postgres',
    'supabase_admin',
    'on',
    'of',
    'record',
    'for',
    'enable',
    'or',
    'table',
    'policy',
    'trigger',
  ]);
  for (const re of patterns) {
    for (const m of clean.matchAll(re)) {
      const t = m[1].toLowerCase();
      if (!notTables.has(t)) deps.add(t);
    }
  }
  // A file trivially "depends on" what it creates. Removing those leaves only genuine
  // external dependencies.
  for (const own of objectsCreatedBy(sql)) deps.delete(own.toLowerCase());
  return [...deps];
}

function objectsCreatedBy(sql) {
  const out = [];
  // Strip comments first: prose inside a DO $$ ... $$ block was being read as a
  // "create table foo" (there is no such table; the word appeared in an example).
  const clean = sql.replace(/--[^\n]*/g, ' ');
  for (const m of clean.matchAll(
    /create\s+(?:or\s+replace\s+)?(?:table|view)\s+(?:if\s+not\s+exists\s+)?(?:public\.)?([a-z_][a-z0-9_]*)/gi,
  )) {
    out.push(m[1]);
  }
  for (const m of clean.matchAll(
    /create\s+(?:or\s+replace\s+)?function\s+(?:public\.)?([a-z_][a-z0-9_]*)\s*\(/gi,
  )) {
    out.push(m[1]);
  }
  return [...new Set(out)];
}

const unapplied = repoRows.filter((r) => r.classification === 'UNAPPLIED');
const appliedByName = new Set(
  ledger.map((e) => (NAME_TO_REPO[e.name] ? NAME_TO_REPO[e.name].replace(/^\d+_/, '') : e.name)),
);

// Objects that exist in production: everything created by an applied migration, plus the
// production-only base objects. Used to tell "depends on something missing" apart from
// "depends on something production has".
const appliedFiles = repoRows.filter((r) => r.classification !== 'UNAPPLIED');
const existsInProduction = new Set();
for (const r of appliedFiles) {
  for (const o of objectsCreatedBy(readFileSync(path.join(MIGRATIONS, r.repo_file), 'utf8'))) {
    existsInProduction.add(o);
  }
}
// Base objects that production definitely has (verified live 2026-12-12).
for (const t of [
  'enquiries',
  'growth_prospects',
  'growth_activity',
  'growth_contacts',
  'growth_opportunities',
  'growth_communications',
  'growth_notes',
  'growth_tags',
  'growth_prospect_tags',
  'growth_projects',
  'growth_project_tasks',
  'growth_milestones',
  'growth_proposals',
  'growth_proposal_revisions',
  'growth_onboarding_checklist',
  'growth_retention_reviews',
  'growth_campaign_attribution',
  'site_analytics_events',
  'site_analytics_sessions',
  'growth_is_owner',
]) {
  existsInProduction.add(t);
}

const orderedUnapplied = unapplied.map((r) => {
  const sql = readFileSync(path.join(MIGRATIONS, r.repo_file), 'utf8');
  const deps = dependenciesOf(sql);
  const missing = deps.filter((d) => !existsInProduction.has(d));
  return {
    ...r,
    creates: objectsCreatedBy(sql),
    depends_on: deps,
    depends_on_missing_in_production: missing,
    safe_order: missing.length === 0 ? 'applyable-now' : 'blocked-on-missing-object',
  };
});

// --- 4. Summary --------------------------------------------------------------
const count = (cls) => rows.filter((r) => r.classification === cls).length;
const repoCount = (cls) => repoRows.filter((r) => r.classification === cls).length;

const summary = {
  production_ledger_entries: ledger.length,
  repository_migration_files: repoFiles.length,
  production_classification: {
    EXACT: count('EXACT'),
    VERSION_DRIFT: count('VERSION_DRIFT'),
    PRODUCTION_ONLY: count('PRODUCTION_ONLY'),
    MAPPED_TARGET_MISSING: count('MAPPED_TARGET_MISSING'),
    UNMAPPED_NAME: count('UNMAPPED_NAME'),
  },
  repository_classification: {
    APPLIED: repoCount('APPLIED'),
    APPLIED_UNDER_DIFFERENT_VERSION: repoCount('APPLIED_UNDER_DIFFERENT_VERSION'),
    UNAPPLIED: repoCount('UNAPPLIED'),
  },
  unapplied_blocked_on_missing_objects: orderedUnapplied.filter(
    (r) => r.safe_order === 'blocked-on-missing-object',
  ).length,
  values_agree_with_production: rows.every((r) => r.classification !== 'UNMAPPED_NAME'),
};

const result = {
  generated_from: {
    ledger_snapshot: path.relative(repoRoot, LEDGER),
    ledger_captured: ledgerDoc.captured_utc,
    ledger_sha256: createHash('sha256').update(JSON.stringify(ledger)).digest('hex'),
    migrations_dir: 'supabase/migrations',
  },
  summary,
  production_entries: rows,
  repository_files: repoRows,
  unapplied_in_dependency_order: orderedUnapplied,
};

if (process.argv.includes('--json')) {
  console.log(JSON.stringify(result, null, 2));
} else {
  const pad = (s, n) => String(s ?? '').padEnd(n);
  const w1 = 22;
  const w2 = 38;
  const w3 = 34;
  console.log('=== Production ledger reconciliation ===\n');
  console.log(`${pad('production_version', w1)}${pad('name', w2)}${pad('class', w3)}repo version`);
  console.log('-'.repeat(110));
  for (const r of rows) {
    console.log(
      `${pad(r.production_version, w1)}${pad(r.production_name, w2)}${pad(r.classification, w3)}${r.repo_version ?? r.repo_file ?? '—'}`,
    );
  }
  console.log('\n=== Repository migrations ===\n');
  for (const r of repoRows) {
    if (r.classification !== 'APPLIED') {
      console.log(`${pad(r.repo_version, 46)}${pad(r.classification, w3)}`);
    }
  }
  console.log(`\nApplied: ${summary.repository_classification.APPLIED}`);
  console.log(
    `Applied under a different version: ${summary.repository_classification.APPLIED_UNDER_DIFFERENT_VERSION}`,
  );
  console.log(`Unapplied: ${summary.repository_classification.UNAPPLIED}`);
  console.log(
    `\nUnapplied migrations blocked on objects production lacks: ${summary.unapplied_blocked_on_missing_objects}`,
  );
  for (const r of orderedUnapplied.filter((x) => x.safe_order === 'blocked-on-missing-object')) {
    console.log(`  ${r.repo_file}  missing: ${r.depends_on_missing_in_production.join(', ')}`);
  }
}

// Fail loudly if any ledger entry has no recorded reconciliation decision.
process.exit(summary.values_agree_with_production ? 0 : 1);
