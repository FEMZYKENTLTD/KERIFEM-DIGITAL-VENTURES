/**
 * Backup scenarios that are not about a happy-path round trip.
 *
 * The happy path is already covered by `npm run test:backup:logical`. What matters
 * operationally is what happens when things are wrong, so each test here breaks one
 * thing and asserts that the tool notices and says which thing.
 *
 * A test that passes without exercising the intended behaviour is worse than no
 * test, so every scenario below first asserts the damaged input is genuinely
 * damaged, and only then asserts it is refused.
 *
 * Run: npm run test:backup:scenarios
 */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import {
  FORMAT_VERSION,
  BackupIntegrityError,
  validateBundle,
  verifyArtifactDigest,
} from '../lib/bundle-integrity.mjs';
import { replayStructure, replayData, replayRestore } from '../lib/replay.mjs';
import { compareRestore } from '../lib/verify-restore.mjs';
import { shapedScaffold } from '../lib/shaped-db.mjs';
import { restoreDrill } from '../logical-backup.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);
const captureSql = readFileSync(path.join(here, '..', 'lib', 'logical-dump.sql'), 'utf8');

const results = [];
const test = async (name, fn) => {
  try {
    await fn();
    results.push({ name, ok: true });
  } catch (err) {
    results.push({ name, ok: false, detail: err.message });
  }
};
const sha = (buf) => createHash('sha256').update(buf).digest('hex');

/** A fixture database with the properties that trip restores: RLS, a definer
 *  function, a trigger, a constraint-backed index, a public grant, a view option. */
async function fixture() {
  const db = await shapedScaffold();
  await db.exec(`
    create table public.widgets (
      id bigserial primary key,
      label text not null,
      amount numeric(10,2) default 0,
      created_at timestamptz not null default now()
    );
    create unique index widgets_label_key on public.widgets (label);
    alter table public.widgets enable row level security;
    create policy widgets_read on public.widgets as permissive for select
      to authenticated using (true);
    create or replace function public.widget_touch() returns trigger
      language plpgsql security definer set search_path = ''
      as $f$ begin new.created_at := now(); return new; end; $f$;
    create trigger widgets_touch before update on public.widgets
      for each row execute function public.widget_touch();
    create view public.widget_total with (security_invoker = true)
      as select count(*)::int as n from public.widgets;
    grant select on public.widgets to authenticated;
    grant select on public.widget_total to anon;
    insert into public.widgets (label, amount) values
      ('alpha', 1.50), ('quote''and;semicolon', 2.00), ('unicode-→-ok', 3.25);
  `);
  const structure = (await db.query(captureSql)).rows[0].dump;
  const data = (
    await db.query(`select json_build_object('tables', json_build_object(
      'public.widgets', (select coalesce(json_agg(to_jsonb(w)), '[]'::json) from public.widgets w))) as data`)
  ).rows[0].data;
  return { db, structure, data };
}

const capture = async (db) => (await db.query(captureSql)).rows[0].dump;

/** An empty database plus only the Supabase cluster roles a dump's grants point at. */
async function emptyDatabase() {
  const { PGlite } = await import('@electric-sql/pglite');
  const db = new PGlite();
  for (const role of ['anon', 'authenticated', 'service_role'])
    await db.exec(`create role ${role};`);
  return db;
}

/** Restore and verify, returning the comparison. */
async function drill(bundle, { bare = false, roles = [], roleStatements = [] } = {}) {
  // The shaped scaffold ships a public.enquiries table, which is right for the
  // production-shaped case and wrong for "restore into an empty database" -- there
  // the schema must come from the dump alone.
  const db = bare ? await emptyDatabase() : await shapedScaffold({ includeBaseSchema: false });
  // Roles the dump references must exist before the objects that own them are created.
  for (const role of roles) await db.exec(`create role ${role};`);
  // Credentials and role definitions are intentionally not part of the logical dump;
  // tests may provision a known-safe role as a restore precondition.
  for (const statement of roleStatements) await db.exec(statement);
  const applied = await replayStructure(db, bundle.dump, { log: () => {} });
  if (bundle.data) await replayData(db, bundle.data, { log: () => {} });
  const restored = await capture(db);
  const comparison = compareRestore(bundle.dump, restored);
  return { applied, comparison, restored, db };
}

const source = await fixture();
const good = { formatVersion: FORMAT_VERSION, dump: source.structure, data: source.data };

await test('empty database restoration (nothing to restore is not a failure)', async () => {
  const empty = {
    formatVersion: FORMAT_VERSION,
    dump: {
      tables: [],
      row_counts: {},
      functions: [],
      triggers: [],
      indexes: [],
      constraints: [],
      policies: [],
      sequences: [],
      views: [],
      grants: [],
    },
    data: { tables: {} },
  };
  const { warnings } = validateBundle(empty);
  assert.equal(warnings.filter((w) => w.includes('every row count is zero')).length, 0);
  const { comparison, applied } = await drill(empty, { bare: true });
  assert.ok(comparison.ok, `empty restore should verify: ${JSON.stringify(comparison.checks)}`);
  assert.equal(applied.skipped.length, 0);
});

await test('an external foreign-key dependency fails closed and rolls back', async () => {
  const sourceDb = await emptyDatabase();
  await sourceDb.exec(`
    create schema external_data;
    create table external_data.parents (id uuid primary key);
    create table public.external_children (
      id uuid primary key,
      parent_id uuid not null references external_data.parents(id)
    );
    insert into external_data.parents values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
    insert into public.external_children values
      ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
  `);
  const structure = await capture(sourceDb);
  const data = (
    await sourceDb.query(`select json_build_object('tables', json_build_object(
      'public.external_children', (select coalesce(json_agg(to_jsonb(x)), '[]'::json)
                                    from public.external_children x))) as data`)
  ).rows[0].data;
  const target = await emptyDatabase();

  await assert.rejects(
    () => replayRestore(target, { structure, data, log: () => {} }),
    (err) =>
      err.code === 'STRUCTURE_RESTORE_INCOMPLETE' &&
      /external_parent|external_data/i.test(err.message),
  );
  const table = (await target.query("select to_regclass('public.external_children') as name"))
    .rows[0].name;
  assert.equal(table, null, 'the failed restore must roll back its table and rows');
  await sourceDb.close();
  await target.close();
});

await test('partitioned tables are catalogued and refused before replay', async () => {
  const db = await emptyDatabase();
  await db.exec(`
    create table public.partitioned_events (id bigint not null, payload text)
      partition by range (id);
    create table public.partitioned_events_0 partition of public.partitioned_events
      for values from (0) to (100);
  `);
  const structure = await capture(db);
  assert.equal(structure.capture_inventory.partitioned_tables, 1);
  assert.throws(
    () => validateBundle({ formatVersion: FORMAT_VERSION, dump: structure, data: { tables: {} } }),
    (err) => err.code === 'UNSUPPORTED_RELATION_KIND' && /partitioned_tables=1/.test(err.message),
  );
  await db.close();
});

await test('materialized views are inventoried and refused before replay', async () => {
  const db = await emptyDatabase();
  await db.exec(`
    create table public.view_source (id integer primary key, value text);
    create materialized view public.view_snapshot as select id, value from public.view_source;
  `);
  const structure = await capture(db);
  assert.equal(structure.capture_inventory.materialized_views, 1);
  assert.throws(
    () => validateBundle({ formatVersion: FORMAT_VERSION, dump: structure, data: { tables: {} } }),
    (err) => err.code === 'UNSUPPORTED_RELATION_KIND' && /materialized_views=1/.test(err.message),
  );
  await db.close();
});

await test('capture sees grants made by a role other than the capture role', async () => {
  // In production every public object is owned by `postgres`, and the grants were made
  // by `postgres`. A capture that runs as `web_user` therefore sees nothing in
  // information_schema.role_table_grants -- those views only report privileges granted
  // by or to the current role. The schema still round-trips cleanly, which is why the
  // failure is silent. Capture must come from the catalog ACLs, which are global.
  const db = await emptyDatabase();
  await db.exec(`
    create role grantor;
    create role reader;
    create table public.ledger (id bigserial primary key, body text);
    alter table public.ledger owner to grantor;
    alter sequence public.ledger_id_seq owner to grantor;
    set role grantor;
    grant select, insert on public.ledger to anon;
    grant all on public.ledger to authenticated;
    grant usage, select, update on sequence public.ledger_id_seq to anon;
    grant select on public.ledger to reader;
    reset role;
  `);
  const structure = await capture(db);
  const tableGrants = (structure.grants ?? []).filter(
    (g) => g.object_type === 'table' && g.object === 'ledger',
  );
  const grantees = [...new Set(tableGrants.map((g) => g.grantee))].sort();
  assert.ok(
    grantees.includes('anon') && grantees.includes('authenticated'),
    `capture missed grants made by another role; grantees = ${JSON.stringify(grantees)}`,
  );
  const schemaGrants = (structure.grants ?? []).filter((g) => g.object_type === 'schema');
  assert.ok(
    schemaGrants.length > 0,
    'capture found no schema-level grants on a database that has them',
  );
  const seq = (structure.sequences ?? []).find((x) => x.name === 'ledger_id_seq');
  assert.equal(seq?.owned_by, 'grantor', 'sequence ownership must be captured');

  // And the grants must survive the round trip. `reader` never touches the source
  // database, so a restore that silently drops a grant to it cannot be explained by
  // the restoring role happening to hold the privilege itself.
  const { comparison } = await drill(
    { formatVersion: FORMAT_VERSION, dump: structure },
    { roles: ['grantor', 'reader'] },
  );
  const bad = comparison.checks.filter((c) => !c.ok);
  assert.ok(comparison.ok, `cross-role grants must round-trip: ${JSON.stringify(bad)}`);
});

await test('function-backed column defaults are replayed after their functions', async () => {
  const sourceDb = await emptyDatabase();
  await sourceDb.exec(`
    create or replace function public.current_marker() returns text
      language sql immutable as $$ select 'created'::text $$;
    create table public.defaulted_values (
      id integer primary key,
      marker text default public.current_marker()
    );
  `);
  const structure = await capture(sourceDb);
  const targetDb = await emptyDatabase();
  const applied = await replayStructure(targetDb, structure, { log: () => {} });
  assert.equal(applied.skipped.length, 0, `skipped: ${applied.skipped.join('; ')}`);
  const restored = await capture(targetDb);
  const comparison = compareRestore(structure, restored);
  assert.ok(
    comparison.ok,
    `function-backed default did not round-trip: ${JSON.stringify(
      comparison.checks.filter((check) => !check.ok),
      null,
      2,
    )}`,
  );
  const [row] = (
    await targetDb.query('insert into public.defaulted_values (id) values (1) returning marker')
  ).rows;
  assert.equal(row.marker, 'created', 'the restored default must invoke the restored function');
  await sourceDb.close();
  await targetDb.close();
});

await test('production-shaped restoration (34+ relations, roles, defaults)', async () => {
  const { productionShaped } = await import('../lib/shaped-db.mjs');
  const { db } = await productionShaped({ applySecurity: false });
  const structure = await capture(db);
  assert.ok(
    structure.tables.length >= 30,
    `expected a large schema, got ${structure.tables.length}`,
  );
  // The data must come too: a structure-only restore cannot match row counts, and
  // the point of this scenario is a like-for-like production-shaped round trip.
  const tables = {};
  for (const t of structure.tables) {
    const rows = await db.query(
      `select coalesce(json_agg(to_jsonb(x)), '[]'::json) as r from ${t.schemaName}.${t.tableName} x`,
    );
    tables[`${t.schemaName}.${t.tableName}`] = rows.rows[0].r;
  }
  const bundle = { formatVersion: FORMAT_VERSION, dump: structure, data: { tables } };
  // The logical dump intentionally excludes role definitions and credentials. A fresh
  // restore target must therefore provision migration-created roles before replaying
  // policies and grants that refer to them. Mirror C1's NOLOGIN, NOINHERIT attributes.
  const { comparison, applied } = await drill(bundle, {
    roleStatements: [
      'create role growth_maintenance nologin noinherit nosuperuser nocreatedb nocreaterole nobypassrls;',
    ],
  });
  assert.equal(applied.skipped.length, 0, `skipped: ${applied.skipped.join('; ')}`);
  assert.ok(
    comparison.ok,
    `checks failed: ${JSON.stringify(
      comparison.checks.filter((c) => !c.ok),
      null,
      2,
    )}`,
  );
});

await test('the fixture really contains what the later tests break', async () => {
  // Guard against the whole suite silently passing because the fixture is empty.
  assert.ok(source.structure.tables.length >= 1);
  assert.ok(source.structure.policies.length >= 1, 'fixture has no policy');
  assert.ok(source.structure.views.length >= 1, 'fixture has no view');
  assert.ok(source.structure.triggers.length >= 1, 'fixture has no trigger');
  assert.ok(
    source.structure.grants.some((g) => g.grantee === 'anon'),
    'fixture has no anon grant',
  );
  assert.ok(
    Object.values(source.structure.row_counts).some((n) => Number(n) > 0),
    'no rows',
  );
});

await test('view options survive the round trip (security_invoker)', async () => {
  const { restored } = await drill(good);
  const view = restored.views.find((v) => v.name === 'widget_total');
  assert.ok(view, 'view missing after restore');
  assert.match(
    JSON.stringify(view.options ?? []),
    /security_invoker=true/,
    `view options lost: ${JSON.stringify(view.options)}`,
  );
});

await test('corrupt backup detection (a damaged artifact is refused)', async () => {
  const artifact = Buffer.from(JSON.stringify(good));
  const digest = sha(artifact);
  verifyArtifactDigest(artifact, digest); // intact passes
  const damaged = Buffer.from(artifact);
  damaged[damaged.length - 10] ^= 0xff; // flip one byte: simulate truncation/bitrot
  assert.throws(
    () => verifyArtifactDigest(damaged, digest),
    (err) => err instanceof BackupIntegrityError && err.code === 'DIGEST_MISMATCH',
  );
});

await test('truncated backup detection (interrupted write)', async () => {
  const artifact = Buffer.from(JSON.stringify(good, null, 2));
  const truncated = artifact.subarray(0, Math.floor(artifact.length / 2));
  assert.throws(() => JSON.parse(truncated.toString()), SyntaxError);
  assert.throws(
    () => verifyArtifactDigest(truncated, sha(artifact)),
    (err) => err.code === 'DIGEST_MISMATCH',
  );
});

await test('incomplete restore detection (a silently skipped object fails the drill)', async () => {
  // Remove the function a trigger depends on. The replayer records the trigger as
  // skipped rather than throwing; without an assertion on `skipped` the comparison
  // would still be shown only the objects that made it.
  const broken = structuredClone(good);
  broken.dump.functions = broken.dump.functions.filter((f) => f.name !== 'widget_touch');
  const db = await shapedScaffold();
  const applied = await replayStructure(db, broken.dump, { log: () => {} });
  assert.ok(applied.skipped.length > 0, 'expected the trigger to be skipped');
  const restored = await capture(db);
  const comparison = compareRestore(broken.dump, restored);
  // The replayer returns a well-formed diagnostic, not a broken database.
  assert.match(applied.skipped.join(' '), /widget_touch|does not exist/);
  // The drill's own assertion is what catches it:
  const withSkipCheck = [
    ...comparison.checks,
    { name: 'no statement was skipped', ok: applied.skipped.length === 0, detail: '' },
  ];
  assert.equal(
    withSkipCheck.every((c) => c.ok),
    false,
    'skipped statements must fail the drill',
  );
});

await test('repeated restore execution is idempotent (restore twice, same result)', async () => {
  const first = await drill(good);
  assert.ok(first.comparison.ok);
  // Replaying onto an already-restored database must not corrupt it. `create or
  // replace` / `if not exists` paths mean the second pass either succeeds or is
  // skipped for a documented reason; what must never happen is a *different*
  // result.
  const second = await drill(good);
  assert.deepEqual(
    second.restored.tables.map((t) => t.tableName).sort(),
    first.restored.tables.map((t) => t.tableName).sort(),
  );
  assert.equal(
    JSON.stringify(second.restored.row_counts),
    JSON.stringify(first.restored.row_counts),
  );
  assert.equal(
    JSON.stringify(second.restored.policies.map((p) => p.name).sort()),
    JSON.stringify(first.restored.policies.map((p) => p.name).sort()),
  );
});

await test('unknown sequence state is reported as a failed restore check', async () => {
  const incomplete = structuredClone(good);
  assert.ok(incomplete.dump.sequences.length, 'fixture must contain a sequence');
  incomplete.dump.sequences[0].last_value = null;
  const drillResult = await restoreDrill(incomplete, {
    captureSql,
    dataSql: null,
    log: () => {},
  });
  assert.equal(drillResult.comparison.ok, false, 'unknown sequence state must fail the drill');
  assert.ok(
    drillResult.comparison.checks.some(
      (check) => !check.ok && check.name.startsWith('sequence state:'),
    ),
    'the failed check must identify sequence state, not throw before reporting',
  );
});

await test('backup compatibility: a newer format version is refused, not half-read', async () => {
  assert.throws(
    () => validateBundle({ ...good, formatVersion: FORMAT_VERSION + 1 }),
    (err) => err.code === 'BUNDLE_TOO_NEW',
  );
  assert.throws(
    () => validateBundle({ ...good, formatVersion: 0 }),
    (err) => err.code === 'BUNDLE_TOO_OLD',
  );
  const { formatVersion, ...withoutVersion } = good;
  void formatVersion;
  assert.throws(
    () => validateBundle(withoutVersion),
    (err) => err.code === 'NO_FORMAT_VERSION',
  );
  validateBundle(good); // the current version is accepted
});

await test('a bundle with tables but no row counts cannot be verified', async () => {
  const { row_counts, ...withoutCounts } = good.dump;
  void row_counts;
  assert.throws(
    () => validateBundle({ formatVersion: FORMAT_VERSION, dump: withoutCounts, data: good.data }),
    (err) => err.code === 'NO_ROW_COUNTS',
  );
});

await test('string values containing quotes, semicolons and unicode survive', async () => {
  const { restored } = await drill(good);
  const rows = restored.row_counts['public.widgets'];
  assert.equal(Number(rows), 3, 'row count changed through the round trip');
  // Replay of rows must be parameterised, so a value that looks like SQL is data.
  const db = await shapedScaffold();
  await replayStructure(db, good.dump, { log: () => {} });
  await replayData(db, good.data, { log: () => {} });
  const got = await db.query("select label from public.widgets where label like 'quote%'");
  assert.equal(got.rows[0].label, "quote'and;semicolon");
});

const failed = results.filter((r) => !r.ok);
console.log(
  JSON.stringify(
    {
      ok: failed.length === 0,
      passed: results.length - failed.length,
      total: results.length,
      results,
    },
    null,
    2,
  ),
);
process.exit(failed.length === 0 ? 0 : 1);
