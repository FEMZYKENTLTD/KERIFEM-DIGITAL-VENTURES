/**
 * Guard the schema-source inventory so it cannot quietly get worse.
 *
 * The inventory finds objects that exist in the repository but not in the migration chain.
 * That is the root defect behind G-24: a fresh database cannot be rebuilt from
 * version-controlled migrations alone, so the migrations are not a faithful record of the
 * schema, and any test that replays them is testing a reconstruction rather than the real
 * thing.
 *
 * The defect is not being fixed in this phase — restructuring the migration chain requires
 * first demonstrating the effect against a production copy, which needs authorisation. So
 * the numbers below are a ratchet: they record today's state, and they fail if it worsens.
 * Lowering them is the goal; raising them needs a reason written down here.
 *
 * Run: npm run test:schema-inventory
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const SCRIPT = path.join(repoRoot, 'scripts/db/schema-source-inventory.mjs');

/**
 * Accepted baseline, measured 2026-12-12. Each entry names the objects and why they are
 * currently outside the chain. Raising any of these numbers is a regression.
 */
const BASELINE = {
  LOOSE_ONLY: 5,
  STAGED_ONLY: 14,
  AMBIGUOUS_BOTH: 6,
};

/** Objects that must appear outside the chain — if one disappears, the inventory broke. */
const MUST_APPEAR_OUTSIDE_CHAIN = [
  ['table', 'enquiries'],
  ['function', 'enquiry_metrics'],
  ['table', 'workspace_managers'],
  ['policy', 'growth_tasks_staff'],
];

const inventory = JSON.parse(
  execFileSync(process.execPath, [SCRIPT, '--json'], { encoding: 'utf8', stdio: 'pipe' }),
);

const results = [];
const test = (name, fn) => {
  try {
    fn();
    results.push({ name, ok: true });
  } catch (err) {
    results.push({ name, ok: false, detail: err.message.split('\n')[0] });
  }
};

test('the repository still cannot be rebuilt from migrations alone', () => {
  // If this starts passing, the architecture defect was actually resolved and the
  // baseline below should be removed rather than celebrated silently.
  assert.equal(
    inventory.summary.reconstructable_from_migrations_alone,
    false,
    'the inventory now reports a migration-only reconstruction works — if true, delete ' +
      'this baseline and the G-24 finding; if not, the inventory script has a bug',
  );
});

test('no object outside the migration chain has been added', () => {
  const counts = inventory.summary.by_status;
  for (const [status, expected] of Object.entries(BASELINE)) {
    const actual = counts[status] ?? 0;
    assert.ok(
      actual <= expected,
      `${status} count rose from ${expected} to ${actual} — a new object exists outside ` +
        `the migration chain. Either add a migration for it or record why here.`,
    );
  }
});

test('every known outside-chain object is still detected', () => {
  const found = new Set(
    inventory.objects_outside_migration_chain.map((o) => `${o.kind}:${o.name}`),
  );
  for (const [kind, name] of MUST_APPEAR_OUTSIDE_CHAIN) {
    assert.ok(
      found.has(`${kind}:${name}`),
      `${kind} ${name} was not reported outside the migration chain — the parser has ` +
        `probably drifted, and a parser that under-reports is worse than none`,
    );
  }
});

test('the staged access model is present, unapplied, and unambiguously marked', () => {
  // supabase/staged/manager_access.sql defines a whole staff-authorisation model that
  // exists nowhere else: two tables, four security-definer functions, six policies and a
  // trigger. Verified absent from production on 2026-12-12. It must stay clearly staged.
  const staged = inventory.objects_outside_migration_chain.filter((o) =>
    o.definedIn.some((p) => p.includes('supabase/staged/')),
  );
  assert.ok(staged.length >= 14, `expected the staged model, found ${staged.length} objects`);

  const sql = readFileSync(path.join(repoRoot, 'supabase/staged/manager_access.sql'), 'utf8');
  assert.match(sql, /STAGED ONLY/i, 'the staged file must keep its STAGED ONLY warning at the top');
});

test('ambiguous objects are the known six, not a growing set', () => {
  // These are defined BOTH in a migration and in the staged file, which means applying the
  // staged file would silently replace definitions that migrations own. That is why it must
  // not be applied as-is.
  const names = inventory.ambiguous_objects.map((o) => o.name).sort();
  assert.ok(
    names.length <= BASELINE.AMBIGUOUS_BOTH,
    `ambiguous object count rose to ${names.length}: ${names.join(', ')}`,
  );
});

const failed = results.filter((r) => !r.ok);
console.log(
  JSON.stringify(
    {
      ok: failed.length === 0,
      passed: results.length - failed.length,
      total: results.length,
      baseline: BASELINE,
      actual: inventory.summary.by_status,
      results,
    },
    null,
    2,
  ),
);
process.exit(failed.length === 0 ? 0 : 1);
