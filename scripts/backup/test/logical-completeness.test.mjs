/**
 * The logical backup must be COMPLETE, and the check must be able to say so.
 *
 * This suite exists because the previous export silently covered 1 of 28 tables, and the
 * verifier could not see it: it compared the restore against a manifest derived from the same
 * export. Here the manifest is built from `pg_catalog` of the source database — the
 * authoritative schema — and compared against the bundle. The two are never derived from
 * one another.
 *
 * Mutations exercised (all must be CAUGHT):
 *   - a table missing from the export
 *   - a table present but with rows missing
 *   - an object renamed between source and export
 *   - a corrupted / truncated export
 *   - an incomplete restore (rows lost during replay)
 *   - a table that gained a column
 *
 * Run: npm run test:logical-completeness
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { productionBase } from '../../db/production-fidelity.test.mjs';
import { replayStructure, replayData } from '../lib/replay.mjs';
import { compareRestore } from '../lib/verify-restore.mjs';
import { buildManifest, compareManifest } from '../lib/data-manifest.mjs';
import { runDataExport } from '../lib/export-runner.mjs';

const repoRoot = new URL('../../../', import.meta.url).pathname;
const LIB = path.join(repoRoot, 'scripts/backup/lib');
const generatorSql = readFileSync(path.join(LIB, 'data-export.sql'), 'utf8');
const captureSql = readFileSync(path.join(LIB, 'logical-dump.sql'), 'utf8');

const results = [];
const test = async (name, fn) => {
  try {
    await fn();
    results.push({ name, ok: true });
  } catch (err) {
    results.push({ name, ok: false, detail: err.message.split('\n')[0] });
  }
};

// ---------------------------------------------------------------------------------------
// Build a source database at production's shape AND data volume.
// ---------------------------------------------------------------------------------------

const { db: source } = await productionBase();

// Production volume, read-only on 2026-12-12: 4 enquiries, 318 analytics events.
await source.exec(`
  insert into public.enquiries (payload, notification)
  select jsonb_build_object('service','drill','budget','b'||g), 'pending'
  from generate_series(1,4) g;
  insert into public.site_analytics_events (created_at, event, session_id, path, dedupe_key)
  select now() - (g||' minutes')::interval, 'evt', 'sess'||g, '/p/'||(g%5), 'dk'||g
  from generate_series(1,318) g;
`);

// An identity-bearing table with rows, to exercise the OVERRIDING SYSTEM VALUE path on a
// table other than the one the drill happened to widen to.
// growth_activity requires prospect_id + actor_id (both uuid, no default) and event.
// Its id is `generated always as identity`, which is what exercises the replay hazard.
// growth_activity.prospect_id is a real foreign key, so the rows need a real prospect.
//
// Seeding a prospect DIRECTLY fails: growth_prospect_audit fires and writes auth.uid()
// (NULL here, as it is for any service-role connection) into growth_activity.actor_id,
// which is NOT NULL. That is the production defect this suite documents, so the seed has to
// suspend user triggers — the same thing a restore must do, and the reason replayData now
// does it automatically.
// growth_activity.actor_id also has a real FK to auth.users, so the seed needs an actor.
await source.exec(`
  insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000aa', 'drill@example.test')
  on conflict (id) do nothing;
  alter table public.growth_prospects disable trigger growth_prospect_audit;
  alter table public.growth_prospects disable trigger growth_prospect_touch;
  with p as (
    insert into public.growth_prospects (name) values ('drill prospect') returning id
  )
  insert into public.growth_activity (prospect_id, actor_id, event, detail)
  select p.id, '00000000-0000-0000-0000-0000000000aa'::uuid, 'created', jsonb_build_object('n', s.g)
  from p cross join generate_series(1,3) as s(g);
  alter table public.growth_prospects enable trigger growth_prospect_audit;
  alter table public.growth_prospects enable trigger growth_prospect_touch;
`);

const manifest = await buildManifest(source);
const structure = (await source.query(captureSql)).rows[0].dump;
const exported = await runDataExport(source, generatorSql);

// ---------------------------------------------------------------------------------------
// The export itself.
// ---------------------------------------------------------------------------------------

await test('the export covers every table the catalog declares', async () => {
  if (exported.table_count !== manifest.tables.length) {
    throw new Error(
      `exported ${exported.table_count} tables, the catalog has ${manifest.tables.length}. ` +
        `Missing: ${manifest.tables
          .map((t) => t.name)
          .filter((n) => !(n in exported.tables))
          .join(', ')}`,
    );
  }
});

await test('the independent catalog inventory catches a narrowed structure array', async () => {
  if (!structure.capture_inventory) throw new Error('capture has no independent catalog inventory');
  if (structure.triggers.length < 1) throw new Error('fixture has no trigger to remove');
  const narrowed = structuredClone(structure);
  narrowed.triggers.pop();
  const comparison = compareRestore(narrowed, structure);
  const failed = comparison.checks.find(
    (check) => check.name === 'capture inventory source: triggers',
  );
  if (!failed || failed.ok)
    throw new Error('missing trigger was not caught by the independent inventory');
});

await test('the independent manifest agrees with the bundle, table by table', async () => {
  const comparison = compareManifest(manifest, exported);
  const failed = comparison.checks.filter((c) => !c.ok);
  if (!comparison.ok) {
    throw new Error(failed.map((c) => `${c.name}: ${c.detail}`).join(' | '));
  }
});

await test('an identity column is among the exported tables (the replay hazard is live)', async () => {
  // If no exported table has an identity column, the OVERRIDING SYSTEM VALUE change is
  // untested and this suite would pass on a schema that cannot exercise it.
  const withIdentity = manifest.tables.filter((t) => t.has_identity);
  if (withIdentity.length === 0) {
    throw new Error('no table in the fixture has a generated identity column');
  }
  const withRows = withIdentity.filter((t) => t.rows > 0);
  if (withRows.length === 0) {
    throw new Error(
      `identity tables exist (${withIdentity.map((t) => t.name).join(', ')}) but none has rows, so ` +
        `the replay never touches an explicit identity value`,
    );
  }
});

// ---------------------------------------------------------------------------------------
// Restore into a fresh target and verify against the manifest, not the bundle.
// ---------------------------------------------------------------------------------------

const { db: target } = await productionBase();
// Wipe the target's data so the restore must actually supply it.
const wipe = manifest.tables.map((t) => `delete from ${t.name};`).join('\n');
await target.exec(wipe);
const emptied = await buildManifest(target);
if (emptied.total_rows !== 0) {
  throw new Error(
    `target was not emptied (${emptied.total_rows} rows remain); the test would be vacuous`,
  );
}

// Rebuild structure and data from the bundle.
//
// ORDERING FINDING: 25 foreign keys in `public` reference tables in `public`, and four
// reference `auth.users`. The export deliberately excludes `auth` (credentials are a standing
// owner exclusion), so a restore of business rows CANNOT complete until the referenced
// identity rows exist in the target. The real DR sequence is therefore: restore `auth`
// first, then `public`. This models that by re-establishing the identity rows the fixture
// uses, which is what any real restore target would already have.
await target.exec(wipe);
await replayStructure(target, structure, { log: () => {} });
await target.exec(`
  insert into auth.users (id, email)
  select id, email from (values
    ('00000000-0000-0000-0000-0000000000aa'::uuid, 'drill@example.test')
  ) as v(id, email) on conflict (id) do nothing;
`);
await replayData(target, exported, { log: () => {} });

await test('every table exists in the restored database', async () => {
  const after = await buildManifest(target);
  const restored = new Set(after.tables.map((t) => t.name));
  const missing = manifest.tables.map((t) => t.name).filter((n) => !restored.has(n));
  if (missing.length) throw new Error(`tables missing after restore: ${missing.join(', ')}`);
});

await test('every row survives the round trip, table by table', async () => {
  const after = await buildManifest(target);
  const byName = new Map(after.tables.map((t) => [t.name, t.rows]));
  const mismatches = [];
  for (const t of manifest.tables) {
    const got = byName.get(t.name);
    if (got !== t.rows) mismatches.push(`${t.name}: expected ${t.rows}, restored ${got}`);
  }
  if (mismatches.length) {
    throw new Error(
      `row counts differ after restore — ${mismatches.join('; ')}. The manifest was derived ` +
        `from the catalog, not from the bundle, so this is a real data loss.`,
    );
  }
});

await test('explicit identity values are preserved, not renumbered', async () => {
  // A restore that lets the sequence assign new ids silently rewires every foreign key.
  const orig = await source.query('select id from public.growth_activity order by id');
  const rest = await target.query('select id from public.growth_activity order by id');
  const a = orig.rows.map((r) => Number(r.id)).join(',');
  const b = rest.rows.map((r) => Number(r.id)).join(',');
  if (!a || a !== b) throw new Error(`identity ids changed across restore: ${a} -> ${b}`);
});

await test('object names are independently verified against the source catalog', async () => {
  const src = await source.query(
    `select string_agg(c.relname, ',' order by c.relname) names
       from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relkind='r'`,
  );
  const dst = await target.query(
    `select string_agg(c.relname, ',' order by c.relname) names
       from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relkind='r'`,
  );
  if (src.rows[0].names !== dst.rows[0].names) {
    throw new Error('the restored table set does not match the source table set by name');
  }
});

// ---------------------------------------------------------------------------------------
// MUTATION TESTS. Each must be caught by compareManifest.
// ---------------------------------------------------------------------------------------

const clone = (o) => JSON.parse(JSON.stringify(o));

await test('MUTATION caught: a table removed from the export', async () => {
  const mutated = clone(exported);
  const victim = manifest.tables.find((t) => t.rows > 0).name;
  delete mutated.tables[victim];
  const c = compareManifest(manifest, mutated);
  if (c.ok) throw new Error(`removing ${victim} was NOT detected`);
});

await test('MUTATION caught: rows removed from a table', async () => {
  const mutated = clone(exported);
  const victim = manifest.tables.find((t) => t.rows > 1);
  mutated.tables[victim.name] = mutated.tables[victim.name].slice(0, 1);
  const c = compareManifest(manifest, mutated);
  if (c.ok) throw new Error(`dropping rows from ${victim.name} was NOT detected`);
});

await test('MUTATION caught: an object renamed between source and export', async () => {
  const mutated = clone(exported);
  const victim = Object.keys(mutated.tables)[0];
  mutated.tables[`public.${victim.split('.')[1]}_renamed`] = mutated.tables[victim];
  delete mutated.tables[victim];
  const c = compareManifest(manifest, mutated);
  if (c.ok) throw new Error('a renamed table key was NOT detected');
});

await test('MUTATION caught: a corrupted / truncated export', async () => {
  const c1 = compareManifest(manifest, { tables: {} });
  if (c1.ok) throw new Error('an empty export was NOT detected');
  const c2 = compareManifest(manifest, null);
  if (c2.ok) throw new Error('a null export was NOT detected');
  const mutated = clone(exported);
  mutated.tables['public.enquiries'] = 'not an array';
  const c3 = compareManifest(manifest, mutated);
  if (c3.ok) throw new Error('a non-array table body was NOT detected');
});

await test('MUTATION caught: a column missing from the exported rows', async () => {
  const mutated = clone(exported);
  const victim = manifest.tables.find((t) => t.rows > 0);
  const row = mutated.tables[victim.name][0];
  const col = Object.keys(row)[0];
  const narrowed = JSON.parse(JSON.stringify(row));
  delete narrowed[col];
  mutated.tables[victim.name] = mutated.tables[victim.name].map(() => narrowed);
  const c = compareManifest(manifest, mutated);
  const colCheck = c.checks.find((x) => /column is present/i.test(x.name));
  if (colCheck.ok) throw new Error(`dropping column ${col} from ${victim.name} was NOT detected`);
});

await test('MUTATION caught: an INCOMPLETE RESTORE (rows lost during replay)', async () => {
  // The manifest is the source of truth; delete rows from the restored target and confirm the
  // same comparison that passed above now fails.
  await target.exec(
    `delete from public.site_analytics_events where id in (select id from public.site_analytics_events limit 50);`,
  );
  const after = await buildManifest(target);
  const byName = new Map(after.tables.map((t) => [t.name, t.rows]));
  const mismatches = manifest.tables.filter((t) => byName.get(t.name) !== t.rows);
  if (mismatches.length === 0) {
    throw new Error('deleting 50 rows from the restored database was NOT detected');
  }
  // Restore the target so later assertions are unaffected.
  await target.exec(wipe);
  await replayStructure(target, structure, { log: () => {} });
  await replayData(target, exported, { log: () => {} });
});

await test('restoring a trigger-bearing table works, and does not re-fire its audit trigger', async () => {
  // The defect that made every previous restore of real business data impossible:
  // growth_prospect_audit writes auth.uid() into growth_activity.actor_id, which is NOT NULL
  // and NULL for a service-role restore. Replaying one prospect row aborted the whole restore.
  const before = (await target.query('select count(*)::int n from public.growth_activity')).rows[0]
    .n;
  // Use rows the target does not already have: the point of the test is that the TRIGGER does
  // not fire, not that a duplicate key is tolerated.
  const existing = (await source.query('select * from public.growth_prospects order by id')).rows;
  if (existing.length === 0) throw new Error('fixture has no prospects to restore');
  const prospects = existing.map((r, i) => ({
    ...r,
    id: `aaaaaaaa-0000-0000-0000-0000000000${String(i).padStart(2, '0')}`,
    name: `${r.name} (restored)`,
  }));
  const counts = await replayData(
    target,
    { tables: { 'public.growth_prospects': prospects } },
    { log: () => {} },
  );
  if (counts['public.growth_prospects'] !== prospects.length) {
    throw new Error('the prospect rows were not replayed');
  }
  const after = (await target.query('select count(*)::int n from public.growth_activity')).rows[0]
    .n;
  const srcActivity = (await source.query('select count(*)::int n from public.growth_activity'))
    .rows[0].n;
  if (after !== before) {
    throw new Error(
      `replaying ${prospects.length} prospects created ${after - before} phantom growth_activity ` +
        `rows. The audit trigger re-fired; a real restore would duplicate the audit trail.`,
    );
  }
  if (srcActivity === 0) throw new Error('the source has no activity rows; the check is vacuous');
});

await test('foreign-key triggers stay ENABLED: an orphan row is still rejected', async () => {
  // Disabling internal triggers would make the restore accept orphans. Prove it does not.
  const orphan = {
    tables: {
      'public.growth_activity': [
        {
          id: 999999,
          prospect_id: 'bbbbbbbb-0000-0000-0000-00000000ffff',
          actor_id: 'bbbbbbbb-0000-0000-0000-000000000001',
          event: 'created',
          detail: 'orphan',
          created_at: '2026-01-01T00:00:00Z',
        },
      ],
    },
  };
  let rejected = false;
  try {
    await replayData(target, orphan, { log: () => {} });
  } catch {
    rejected = true;
  }
  if (!rejected) throw new Error('an orphan row was accepted — FK triggers were disabled');
  const left = (
    await target.query(
      `select count(*)::int n from pg_trigger where tgisinternal and tgenabled='D'`,
    )
  ).rows[0].n;
  if (left !== 0) throw new Error(`${left} internal triggers left disabled after the replay`);
});

await test('user triggers are re-enabled after the replay', async () => {
  const disabled = (
    await target.query(
      `select count(*)::int n from pg_trigger trg join pg_class c on c.oid=trg.tgrelid
        join pg_namespace n on n.oid=c.relnamespace
       where n.nspname='public' and not trg.tgisinternal and trg.tgenabled='D'`,
    )
  ).rows[0].n;
  if (disabled !== 0) throw new Error(`${disabled} user triggers were left disabled`);
});

await test('the pg_dump path is untouched by this change', async () => {
  // Requirement: keep the production backup path intact. backup.mjs must still exist and must
  // still not depend on the logical export.
  const backupSrc = readFileSync(path.join(repoRoot, 'scripts/backup/backup.mjs'), 'utf8');
  if (/data-export\.sql|runDataExport|data-manifest/.test(backupSrc)) {
    throw new Error('backup.mjs now depends on the logical export — the pg_dump path was altered');
  }
});

await source.close?.();
await target.close?.();

const failed = results.filter((r) => !r.ok);
console.log(
  JSON.stringify(
    {
      ok: failed.length === 0,
      passed: results.length - failed.length,
      total: results.length,
      manifest: { tables: manifest.tables.length, total_rows: manifest.total_rows },
      exported: { tables: exported.table_count, truncated: exported.truncated },
      results,
    },
    null,
    2,
  ),
);
process.exit(failed.length === 0 ? 0 : 1);
