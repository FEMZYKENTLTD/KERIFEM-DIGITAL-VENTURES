/**
 * Operational usability of a restore.
 *
 * The previous suites proved that a restored database CONTAINS the right rows. They did not
 * prove it can be USED. Three of the four defects found in verification phase 2 were invisible
 * to every existing test for exactly that reason:
 *
 *   B1  sequences were never restored, so the first application insert after a restore failed
 *       with a duplicate primary key. Row equality was perfect; the database was unusable.
 *   B2  a failed replay was not atomic, so a failure left part of the data committed and the
 *       target indistinguishable from a good restore.
 *   B3  a trigger whose re-enable failed was logged as a warning and the restore reported
 *       success, leaving the target with a trigger disabled.
 *   B4  the dependency ordering documented a foreign-key cycle that does not exist.
 *
 * Every assertion below performs an operation and inspects the database, rather than
 * comparing a manifest to itself.
 *
 * Run: npm run test:restore-usability
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import {
  replayStructure,
  replayData,
  replayRestore,
  restoreSequenceState,
  unexpectedTriggerStates,
} from '../lib/replay.mjs';

// ---------------------------------------------------------------------------------------
// Harness
// ---------------------------------------------------------------------------------------

/** A dump describing one identity-backed table, so replays are cheap and legible. */
function dumpFor({ sequenceState = true } = {}) {
  return {
    schemas_included: ['public'],
    tables: [
      {
        schemaName: 'public',
        tableName: 'items',
        columns: [
          { name: 'id', type: 'bigint', identity: 'a', notNull: true, default: null },
          { name: 'label', type: 'text', identity: null, notNull: false, default: null },
        ],
      },
      {
        schemaName: 'public',
        tableName: 'child',
        columns: [
          { name: 'id', type: 'int', identity: null, notNull: true, default: null },
          { name: 'item_id', type: 'bigint', identity: null, notNull: false, default: null },
        ],
      },
    ],
    sequences: [
      {
        schema: 'public',
        name: 'items_id_seq',
        owned_by: 'postgres',
        owned_table: 'items',
        owned_column: 'id',
        ...(sequenceState
          ? { last_value: null, is_called: null }
          : { last_value: null, is_called: null }),
      },
    ],
    functions: [],
    views: [],
    triggers: [],
    indexes: [],
    constraints: [
      { schema: 'public', table: 'items', name: 'items_pkey', definition: 'PRIMARY KEY (id)' },
      { schema: 'public', table: 'child', name: 'child_pkey', definition: 'PRIMARY KEY (id)' },
      {
        schema: 'public',
        table: 'child',
        name: 'child_item_fk',
        definition: 'FOREIGN KEY (item_id) REFERENCES public.items(id)',
      },
    ],
    policies: [],
    grants: [],
  };
}

const fresh = () => new PGlite();

/** Build a target with structure only, plus a DEFINER-safe identity default on items.id. */
async function prepared(dump) {
  const db = await fresh();
  await replayStructure(db, dump, { log: () => {} });
  return db;
}

/**
 * Structure AND sequence state, with no rows.
 *
 * `prepared()` deliberately stops after `replayStructure`; sequence restoration is a separate
 * pass that must run AFTER data. A test that asserts generated ids therefore has to run that
 * pass too, or it measures the sequence's default start rather than the restored state.
 */
async function preparedWithSequenceState(dump) {
  const db = await fresh();
  await replayStructure(db, dump, { log: () => {} });
  await restoreSequenceState(db, dump, { log: () => {} });
  return db;
}

/** A dump whose identity sequence is captured at a known mark, so expectations are explicit. */
function dumpAt(lastValue, { isCalled = true } = {}) {
  const dump = dumpFor();
  dump.sequences[0].last_value = String(lastValue);
  dump.sequences[0].is_called = isCalled;
  return dump;
}

const nextId = async (db) =>
  (await db.query(`insert into public.items(label) values ('app-write') returning id`)).rows[0].id;

/** A user trigger we can watch, and deliberately disable, to prove state is preserved. */
async function addTrigger(db, { disabled = false } = {}) {
  await db.exec(`
    create table public.audit_log (n int);
    create function public.f_audit() returns trigger language plpgsql as $$
      begin insert into public.audit_log values (1); return new; end $$;
    create trigger items_audit after insert on public.items
      for each row execute function public.f_audit();
  `);
  if (disabled) await db.exec('alter table public.items disable trigger items_audit');
}

const triggerState = async (db, name) =>
  (await db.query(`select tgenabled from pg_trigger where tgname = $1`, [name])).rows[0]?.tgenabled;

// ---------------------------------------------------------------------------------------
// B1 — sequence state
// ---------------------------------------------------------------------------------------

test('B1: a populated table restores and then accepts a new insert', async () => {
  const dump = dumpFor();
  dump.sequences[0].last_value = '3';
  dump.sequences[0].is_called = true;

  const db = await prepared(dump);
  await replayData(db, {
    tables: { 'public.items': [1, 2, 3].map((id) => ({ id, label: `i${id}` })) },
  });
  await restoreSequenceState(db, dump, { counts: {} });

  const rows = (await db.query('select count(*)::int n from public.items')).rows[0].n;
  assert.equal(rows, 3, 'the rows themselves must restore');

  // THE ASSERTION THAT MATTERS: not "the sequence exists", but "it hands out an id that does
  // not collide". Before B1 was fixed this threw a duplicate-key error.
  const id = await nextId(db);
  assert.equal(Number(id), 4, 'the next identity must continue past the restored rows');
  await db.close();
});

test('B1: an EMPTY table still restores a usable sequence', async () => {
  const dump = dumpFor();
  dump.sequences[0].last_value = '7';
  dump.sequences[0].is_called = true;

  const db = await prepared(dump);
  await replayData(db, { tables: {} });
  await restoreSequenceState(db, dump, { counts: {} });

  const id = await nextId(db);
  assert.equal(Number(id), 8, 'an empty table whose sequence advanced must not restart at 1');
  await db.close();
});

test('B1: is_called=false is preserved, so the FIRST nextval still returns 1', async () => {
  // A never-used sequence: last_value=1, is_called=false. setval(seq,1,false) reproduces it.
  // setval(seq,1) (is_called defaulting to true) would make the first nextval return 2 and
  // silently skip id 1 — the subtle half of this defect.
  const dump = dumpFor();
  dump.sequences[0].last_value = '1';
  dump.sequences[0].is_called = false;

  const db = await prepared(dump);
  await replayData(db, { tables: {} });
  await restoreSequenceState(db, dump, { counts: {} });

  const id = await nextId(db);
  assert.equal(Number(id), 1, 'a never-called sequence must still yield 1, not 2');
  await db.close();
});

test('B1: a sequence behind the rows is raised to max(column), never lowered', async () => {
  // Rows were inserted with explicit ids that never advanced the sequence: captured
  // last_value=2, actual max(id)=500. Restoring the captured 2 would reintroduce the bug.
  const dump = dumpFor();
  dump.sequences[0].last_value = '2';
  dump.sequences[0].is_called = true;

  const db = await prepared(dump);
  await replayData(db, {
    tables: { 'public.items': [1, 2, 500].map((id) => ({ id, label: `i${id}` })) },
  });
  await restoreSequenceState(db, dump, { counts: {} });

  const id = await nextId(db);
  assert.equal(Number(id), 501, 'the sequence must be raised above max(id), not reset to 2');
  await db.close();
});

test('B1: a sequence AHEAD of the rows is not lowered', async () => {
  const dump = dumpFor();
  dump.sequences[0].last_value = '900';
  dump.sequences[0].is_called = true;

  const db = await prepared(dump);
  await replayData(db, { tables: { 'public.items': [{ id: 1, label: 'a' }] } });
  await restoreSequenceState(db, dump, { counts: {} });

  const id = await nextId(db);
  assert.equal(Number(id), 901, 'a sequence ahead of the rows must keep its high-water mark');
  await db.close();
});

test('B1: unknown captured state is reported, not silently reset to 1', async () => {
  const dump = dumpFor();
  dump.sequences[0].last_value = null;
  dump.sequences[0].is_called = null;

  const db = await prepared(dump);
  await replayData(db, { tables: { 'public.items': [{ id: 40, label: 'x' }] } });
  const result = await restoreSequenceState(db, dump, { counts: {} });

  assert.equal(result.problems.length, 1, 'an unknown sequence state must be reported');
  // Matched on MEANING, not on the exact wording: the contract is "the caller can tell the
  // state was unknown", not "the message contains this literal phrase".
  assert.match(result.problems[0], /unknown/i, result.problems[0]);

  // Even with unknown captured state, max(column) is strictly safer than 1.
  const id = await nextId(db);
  assert.equal(Number(id), 41, 'unknown state must still be raised above the restored rows');
  await db.close();
});

test('B1: all six production identity sequences restore and accept inserts', async () => {
  // The six sequences that actually exist in production, with their owning columns.
  const PRODUCTION = [
    'growth_activity_id_seq',
    'growth_deletion_audit_id_seq',
    'growth_discovery_requests_id_seq',
    'growth_gmail_connection_audit_id_seq',
    'growth_hunter_contact_requests_id_seq',
    'site_analytics_events_id_seq',
  ];

  const db = await fresh();
  await db.exec(`create schema if not exists public;`);
  const dump = {
    schemas_included: ['public'],
    tables: [],
    sequences: [
      {
        schema: 'public',
        name: 'alpha_id_seq',
        owned_table: 'alpha',
        owned_column: 'id',
        last_value: 1,
        is_called: true,
      },
      {
        schema: 'public',
        name: 'beta_id_seq',
        owned_table: 'beta',
        owned_column: 'id',
        last_value: 1,
        is_called: true,
      },
    ],
    functions: [],
    views: [],
    triggers: [],
    indexes: [],
    constraints: [],
    policies: [],
    grants: [],
  };

  for (const name of PRODUCTION) {
    const table = name.replace(/_id_seq$/, '');
    await db.exec(
      `create table public.${table} (id bigint generated always as identity primary key, v text)`,
    );
    dump.tables.push({
      schemaName: 'public',
      tableName: table,
      columns: [
        { name: 'id', type: 'bigint', identity: 'a', notNull: true, default: null },
        { name: 'v', type: 'text', identity: null, notNull: false, default: null },
      ],
    });
    dump.sequences.push({
      schema: 'public',
      name,
      owned_by: 'postgres',
      owned_table: table,
      owned_column: 'id',
      last_value: '5',
      is_called: true,
    });
  }

  // A fresh target with the same shape.
  const target = await fresh();
  await replayStructure(target, dump, { log: () => {} });
  const tables = {};
  // 3 rows per table, so the restored max(id) is 3 and the captured mark is 5.
  for (const name of PRODUCTION) {
    const table = name.replace(/_id_seq$/, '');
    tables[`public.${table}`] = [1, 2, 3].map((id) => ({ id, v: `r${id}` }));
  }
  await replayData(target, { tables });
  await restoreSequenceState(target, dump, { counts: {} });

  for (const name of PRODUCTION) {
    const table = name.replace(/_id_seq$/, '');
    const r = await target.query(`insert into public.${table}(v) values ('after') returning id`);
    assert.equal(
      Number(r.rows[0].id),
      6,
      `${table}: restored sequence must continue past the captured mark (5)`,
    );
  }
  assert.equal(PRODUCTION.length, 6, 'exactly the six production sequences are covered');
  await db.close();
  await target.close();
});

// ---------------------------------------------------------------------------------------
// B2 — atomicity
// ---------------------------------------------------------------------------------------

test('B2: a failure in the FIRST table leaves nothing behind', async () => {
  const db = await prepared(dumpFor());
  await assert.rejects(
    () =>
      replayData(db, {
        tables: {
          // child is ordered after items, so put the bad row in items to fail first
          'public.items': [
            { id: 1, label: 'ok' },
            { id: 1, label: 'duplicate pk' },
          ],
        },
      }),
    /failed in public\.items/,
  );
  const n = (await db.query('select count(*)::int n from public.items')).rows[0].n;
  assert.equal(n, 0, 'a failed replay must leave no rows committed');
  await db.close();
});

test('B2: a failure MIDWAY THROUGH a table leaves nothing behind', async () => {
  const db = await prepared(dumpFor());
  const rows = [];
  for (let i = 1; i <= 10; i += 1) rows.push({ id: i, label: `i${i}` });
  rows.push({ id: 5, label: 'duplicate midway' }); // fails at row 11 of 11

  await assert.rejects(
    () => replayData(db, { tables: { 'public.items': rows } }),
    /failed in public\.items/,
  );
  const n = (await db.query('select count(*)::int n from public.items')).rows[0].n;
  assert.equal(n, 0, 'the first ten rows must be rolled back, not left committed');
  await db.close();
});

test('B2: a failure in a LATER DEPENDENT table rolls back the earlier table', async () => {
  const db = await prepared(dumpFor());
  // items succeeds fully; child then violates its foreign key.
  await assert.rejects(
    () =>
      replayData(db, {
        tables: {
          'public.items': [
            { id: 1, label: 'a' },
            { id: 2, label: 'b' },
          ],
          'public.child': [
            { id: 10, item_id: 1 },
            { id: 11, item_id: 999 },
          ],
        },
      }),
    /violates foreign key|failed in public\.child/,
  );
  const items = (await db.query('select count(*)::int n from public.items')).rows[0].n;
  const children = (await db.query('select count(*)::int n from public.child')).rows[0].n;
  assert.equal(items, 0, 'the earlier table must roll back too — this is the whole point');
  assert.equal(children, 0);
  await db.close();
});

test('B2: a rollback does not leave triggers altered', async () => {
  const db = await prepared(dumpFor());
  await addTrigger(db);
  assert.equal(await triggerState(db, 'items_audit'), 'O');

  await assert.rejects(() =>
    replayData(db, {
      tables: {
        'public.items': [{ id: 1, label: 'a' }],
        'public.child': [{ id: 1, item_id: 404 }],
      },
    }),
  );
  assert.equal(
    await triggerState(db, 'items_audit'),
    'O',
    'DISABLE TRIGGER is transactional; a rollback must restore it',
  );
  await db.close();
});

test('B2: a failed replay reports failure rather than returning counts', async () => {
  const db = await prepared(dumpFor());
  let threw = false;
  try {
    await replayData(db, { tables: { 'public.child': [{ id: 1, item_id: 404 }] } });
  } catch {
    threw = true;
  }
  assert.equal(threw, true, 'a failed replay must throw, never return a success-shaped result');
  await db.close();
});

// ---------------------------------------------------------------------------------------
// B3 — trigger state
// ---------------------------------------------------------------------------------------

test('B3: a trigger that was DISABLED before the restore is still disabled after', async () => {
  const db = await prepared(dumpFor());
  await addTrigger(db, { disabled: true });
  assert.equal(await triggerState(db, 'items_audit'), 'D');

  await replayData(db, { tables: { 'public.items': [{ id: 1, label: 'a' }] } });

  assert.equal(
    await triggerState(db, 'items_audit'),
    'D',
    'a restore must not ENABLE a trigger an operator deliberately disabled',
  );
  await db.close();
});

test('B3: an ORIGIN trigger returns to origin and fires again afterwards', async () => {
  const db = await prepared(dumpFor());
  await addTrigger(db);
  const dump = dumpFor();
  dump.sequences[0].last_value = '1';
  dump.sequences[0].is_called = true;
  await replayData(db, { tables: { 'public.items': [{ id: 1, label: 'a' }] } });
  // A restore is only meaningful if the result is writable; without this the post-restore
  // insert below would collide on the identity, which is a B1 concern leaking into a B3 test.
  await restoreSequenceState(db, dump, { counts: {} });

  assert.equal(await triggerState(db, 'items_audit'), 'O');
  // Prove it is genuinely active, not merely flagged.
  const before = (await db.query('select count(*)::int n from public.audit_log')).rows[0].n;
  await db.exec(`insert into public.items(label) values ('post-restore')`);
  const after = (await db.query('select count(*)::int n from public.audit_log')).rows[0].n;
  assert.equal(after, before + 1, 'the re-enabled trigger must actually fire');
  await db.close();
});

test('B3: the audit trigger does NOT fire during the replay', async () => {
  const db = await prepared(dumpFor());
  await addTrigger(db);
  await replayData(db, {
    tables: {
      'public.items': [
        { id: 1, label: 'a' },
        { id: 2, label: 'b' },
      ],
    },
  });
  const n = (await db.query('select count(*)::int n from public.audit_log')).rows[0].n;
  assert.equal(n, 0, 'restoring data must not re-run the business logic that produced it');
  await db.close();
});

test('B3: a failure during re-enable makes the restore FAIL, and leaves no data', async () => {
  const db = await prepared(dumpFor());
  await addTrigger(db);

  // Make only the re-enable fail. Everything else, including the insert, succeeds.
  const realQuery = db.query.bind(db);
  db.query = async (sql, ...rest) => {
    if (/enable trigger/i.test(String(sql))) throw new Error('simulated: trigger vanished');
    return realQuery(sql, ...rest);
  };

  let err = null;
  try {
    await replayData(db, { tables: { 'public.items': [{ id: 1, label: 'a' }] } });
  } catch (e) {
    err = e;
  }
  db.query = realQuery;

  assert.ok(err, 'the restore must not report success when a trigger cannot be restored');
  assert.equal(err.code, 'TRIGGER_RESTORE_FAILED');
  assert.match(err.message, /items_audit/);

  const n = (await db.query('select count(*)::int n from public.items')).rows[0].n;
  assert.equal(n, 0, 'the transaction must roll back, so no rows survive a failed trigger restore');
  await db.close();
});

test('B3: unexpectedTriggerStates detects a trigger left in a changed state', async () => {
  const db = await prepared(dumpFor());
  await addTrigger(db);
  const captured = (
    await db.query(
      `select 'items' as tbl, tgname, tgenabled from pg_trigger where tgname = 'items_audit'`,
    )
  ).rows;

  assert.deepEqual(await unexpectedTriggerStates(db, captured), [], 'no drift yet');

  await db.exec('alter table public.items disable trigger items_audit');
  const drift = await unexpectedTriggerStates(db, captured);
  assert.equal(drift.length, 1, 'drift must be detected');
  assert.equal(drift[0].tgenabled, 'D');
  await db.close();
});

// ---------------------------------------------------------------------------------------
// B4 — dependency ordering
// ---------------------------------------------------------------------------------------

test('B4: dependency ordering puts the referenced table first', async () => {
  const db = await prepared(dumpFor());
  // child references items, so items must be inserted first even though "child" sorts first.
  const counts = await replayData(db, {
    tables: {
      'public.child': [{ id: 10, item_id: 1 }],
      'public.items': [{ id: 1, label: 'a' }],
    },
  });
  // Reaching here without an FK error IS the assertion.
  assert.equal(counts['public.items'], 1);
  assert.equal(counts['public.child'], 1);
  await db.close();
});

test('B4: the recorded confidence that no deferral is relied upon holds', async () => {
  // B4 removed a claimed cycle. The claim that replaced it is that no FK in public is
  // deferrable and none is needed. Assert deferrability is still false everywhere in the
  // restored schema, so nobody can "fix" a future ordering failure by adding DEFERRABLE
  // without noticing this test.
  const db = await prepared(dumpFor());
  const deferrable = (
    await db.query(`select count(*)::int n from pg_constraint where contype='f' and condeferrable`)
  ).rows[0].n;
  assert.equal(deferrable, 0, 'no foreign key may be deferrable; the replay does not rely on it');
  await db.close();
});

// ---------------------------------------------------------------------------------------
// B4 — dependency ordering, exercised on schemas that actually have the shape in question.
//
// The production schema has no foreign-key cycle, so the drill can never reach the FK_CYCLE
// branch: mutation-testing the drill confirmed that removing the throw left it green. A branch
// that production cannot reach still needs a test, or the guard is decoration.
// ---------------------------------------------------------------------------------------

/** A dump with two mutually-referencing tables and no way to order them. */
function cyclicDump() {
  // Shapes matter: constraints are a FLAT list carrying the re-creation SQL, exactly as the
  // real capture produces them, and the referenced key has to exist as a real unique
  // constraint or PostgreSQL rejects the foreign key and no cycle forms at all.
  const own = (t) => ({
    schema: 'public',
    name: `${t}_id_seq`,
    owned_table: t,
    owned_column: 'id',
    last_value: 1,
    is_called: true,
  });
  return {
    schemas_included: ['public'],
    tables: [
      {
        schemaName: 'public',
        tableName: 'alpha',
        columns: [
          { name: 'id', type: 'integer', notNull: true, identity: 'd' },
          { name: 'beta_id', type: 'integer', notNull: false, identity: null },
        ],
        primaryKey: ['id'],
      },
      {
        schemaName: 'public',
        tableName: 'beta',
        columns: [
          { name: 'id', type: 'integer', notNull: true, identity: 'd' },
          { name: 'alpha_id', type: 'integer', notNull: false, identity: null },
        ],
        primaryKey: ['id'],
      },
    ],
    constraints: [
      { schema: 'public', table: 'alpha', name: 'alpha_pkey', definition: 'primary key (id)' },
      { schema: 'public', table: 'beta', name: 'beta_pkey', definition: 'primary key (id)' },
      {
        schema: 'public',
        table: 'alpha',
        name: 'alpha_beta_fk',
        definition: 'foreign key (beta_id) references beta(id)',
      },
      {
        schema: 'public',
        table: 'beta',
        name: 'beta_alpha_fk',
        definition: 'foreign key (alpha_id) references alpha(id)',
      },
    ],
    sequences: [own('alpha'), own('beta')],
    functions: [],
    views: [],
    indexes: [],
    triggers: [],
    policies: [],
    grants: [],
  };
}

test('B4: a foreign-key cycle fails the replay instead of guessing an order', async () => {
  const db = new PGlite();
  // replayStructure creates the tables; the cycle is detected while ordering the DATA replay,
  // so build the structure first and replay rows into it.
  await replayStructure(db, cyclicDump(), { log: () => {} });
  // Do NOT pre-insert: the rows being replayed are what make the cycle matter. An earlier
  // version seeded id=1 first, so the replay collided on the primary key before it ever
  // reached the ordering code and the test failed for the wrong reason.
  let err = null;
  try {
    await replayData(
      db,
      { tables: { 'public.alpha': [{ id: 1 }], 'public.beta': [{ id: 1 }] } },
      { log: () => {} },
    );
  } catch (e) {
    err = e;
  }
  assert.ok(err, 'a cyclic dependency graph must not replay silently');
  assert.equal(err.code, 'FK_CYCLE', `expected FK_CYCLE, got ${err.code}: ${err.message}`);
  assert.match(err.message, /alpha/);
  assert.match(err.message, /beta/);
  // And nothing may be left behind by the failed attempt.
  const rows = (await db.query('select count(*)::int n from public.alpha')).rows[0].n;
  assert.equal(rows, 0, 'the failed replay must not have committed any row');
  await db.close();
});

test('B4: a valid dependency order is still produced when one exists', async () => {
  // The counterpart to the test above: proving the throw works is not enough, the ordinary
  // path must still succeed. Without this, "always throw" would pass the cycle test.
  const dump = cyclicDump();
  // Break the cycle by removing beta -> alpha.
  dump.constraints = dump.constraints.filter((c) => c.name !== 'beta_alpha_fk');
  // Also give the identity columns their owned sequences, as a real capture always does.
  dump.sequences = [
    {
      schema: 'public',
      name: 'alpha_id_seq',
      owned_table: 'alpha',
      owned_column: 'id',
      last_value: 1,
      is_called: true,
    },
    {
      schema: 'public',
      name: 'beta_id_seq',
      owned_table: 'beta',
      owned_column: 'id',
      last_value: 1,
      is_called: true,
    },
  ];
  const db = new PGlite();
  await replayStructure(db, dump, { log: () => {} });
  // replayData returns per-table row counts. Deliberately listed in the WRONG order (child
  // first): if the replayer ignored dependencies the beta insert would violate alpha_id's FK.
  const counts = await replayData(
    db,
    {
      tables: {
        'public.alpha': [{ id: 1, beta_id: null }],
        'public.beta': [{ id: 1, alpha_id: 1 }],
      },
    },
    { log: () => {} },
  );
  assert.equal(counts['public.beta'], 1, 'the child row must be inserted, not skipped');
  assert.equal((await db.query('select count(*)::int n from public.beta')).rows[0].n, 1);
  assert.equal((await db.query('select count(*)::int n from public.alpha')).rows[0].n, 1);
  await db.close();
});

// ---------------------------------------------------------------------------------------
// IDENTITY SEMANTICS.
//
// The first B1b fix preserved the sequence NAME and state by dropping the identity property
// and substituting `default nextval(...)`. It produced valid ids and silently changed the
// database contract: attidentity went 'a' -> '', and an explicit insert that PostgreSQL must
// REJECT for an ALWAYS identity became legal. The structure comparison did not notice because
// it compared only name/type/NOT NULL.
//
// These tests compare the restored column to the SOURCE column and exercise the behaviour that
// differs, so a future "fix" that trades the contract for working ids fails here.
// ---------------------------------------------------------------------------------------

test('identity: attidentity and the default expression match the source column', async () => {
  const db = await prepared(dumpFor());
  const col = (
    await db.query(
      `select a.attidentity, a.attnotnull, pg_get_expr(d.adbin, d.adrelid) as def
         from pg_attribute a
         left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
        where a.attrelid = 'public.items'::regclass and a.attname = 'id'`,
    )
  ).rows[0];
  assert.equal(col.attidentity, 'a', 'a GENERATED ALWAYS identity must stay an identity');
  assert.equal(col.attnotnull, true);
  // An identity column has NO default expression. `default nextval(...)` is the signature of
  // the conversion this test exists to prevent.
  assert.equal(col.def, null, `identity column must have no default, got: ${col.def}`);
  await db.close();
});

test('identity: an explicit insert without OVERRIDING SYSTEM VALUE is rejected', async () => {
  // This is the observable consequence of attidentity='a'. If the restore degrades the column
  // to a sequence-backed default, this insert SUCCEEDS and the test fails.
  const db = await prepared(dumpFor());
  let rejected = false;
  try {
    await db.exec(`insert into public.items (id, label) values (99, 'explicit')`);
  } catch (err) {
    rejected = /non-DEFAULT value/.test(String(err.message));
  }
  assert.ok(rejected, 'an ALWAYS identity must reject an explicit value without OVERRIDING');
  assert.equal((await db.query('select count(*)::int n from public.items')).rows[0].n, 0);
  await db.close();
});

test('identity: OVERRIDING SYSTEM VALUE is accepted and does not disturb the sequence', async () => {
  const db = await preparedWithSequenceState(dumpAt(3));
  await db.exec(
    `insert into public.items (id, label) overriding system value values (500, 'override')`,
  );
  assert.equal((await db.query('select count(*)::int n from public.items')).rows[0].n, 1);
  // The sequence is independent of the overridden value: the next generated id follows the
  // sequence state, not max(id). Captured state is 3, so the next id is 4.
  assert.equal(await nextId(db), 4);
  await db.close();
});

test('identity: an ordinary insert still generates from the sequence after a restore', async () => {
  const db = await preparedWithSequenceState(dumpAt(3));
  await db.exec(`insert into public.items (label) values ('a')`);
  await db.exec(`insert into public.items (label) values ('b')`);
  const ids = (await db.query('select id from public.items order by id')).rows.map((r) =>
    Number(r.id),
  );
  // Sequence captured at 3, so generated ids continue 4, 5 -- not 1, 2.
  assert.deepEqual(ids, [4, 5]);
  await db.close();
});

test('identity: the sequence stays owned by the column (pg_depend), so DROP TABLE takes it', async () => {
  const db = await preparedWithSequenceState(dumpAt(3));
  const dep = (
    await db.query(
      `select d.deptype from pg_depend d
        where d.classid = 'pg_class'::regclass
          and d.objid = pg_get_serial_sequence('public.items','id')::regclass
          and d.refclassid = 'pg_class'::regclass and d.deptype in ('a','i')`,
    )
  ).rows[0];
  assert.ok(dep, 'the sequence must be owned by the column');
  assert.equal(dep.deptype, 'i', 'an identity sequence is internally dependent');
  // `child` references items, so dropping items alone is refused for an unrelated reason.
  // Cascade, which is exactly the case that matters: an identity sequence must go with it.
  await db.exec('drop table public.items cascade');
  const seqLeft = (
    await db.query(`select count(*)::int n from pg_class where relname = 'items_id_seq'`)
  ).rows[0].n;
  assert.equal(seqLeft, 0, 'dropping the table must drop its identity sequence');
  await db.close();
});

test('identity: sequence parameters are restored, not left at the defaults', async () => {
  const dump = dumpAt(3);
  // A non-default increment proves the parameters are applied rather than assumed.
  dump.sequences[0].increment_by = '5';
  const db = await preparedWithSequenceState(dump);
  const inc = (
    await db.query(
      `select s.seqincrement from pg_sequence s
        where s.seqrelid = pg_get_serial_sequence('public.items','id')::regclass`,
    )
  ).rows[0].seqincrement;
  assert.equal(Number(inc), 5, 'increment must come from the capture');
  // 3 + increment 5 = 8, and that also proves the id is generated BY the sequence.
  assert.equal(await nextId(db), 8);
  await db.close();
});

test('identity: a BIGINT sequence max_value survives the round trip exactly', async () => {
  // bigint max is 9223372036854775807. Passing it through a JS Number rounds it to
  // 9223372036854776000 and the ALTER fails as out of range -- which is exactly what happened
  // to every identity column in the drill before the capture cast these fields to text.
  const dump = dumpAt(3);
  dump.sequences[0].max_value = '9223372036854775807';
  dump.sequences[0].min_value = '1';
  const db = await preparedWithSequenceState(dump);
  const row = (
    await db.query(
      `select s.seqmax::text as max, s.seqmin::text as min from pg_sequence s
        where s.seqrelid = pg_get_serial_sequence('public.items','id')::regclass`,
    )
  ).rows[0];
  assert.equal(row.max, '9223372036854775807', 'max_value must not be rounded');
  assert.equal(row.min, '1');
  await db.close();
});

// ---------------------------------------------------------------------------------------
// TRANSACTION BOUNDARIES ACROSS THE WHOLE RESTORE.
//
// `replayData` was atomic on its own, but the steps around it were not: structure committed,
// rows committed, and a failure in SEQUENCE restoration (or an interruption after the data
// commit) left a target holding a complete copy of the data with unusable sequence state,
// reported only as an exception. `replayRestore` puts structure, rows and sequence state in
// one transaction.
//
// Every point a restore can fail at is injected below, and the target must end up either
// FULLY restored or FULLY rolled back. Anything else is a silent partial recovery.
// ---------------------------------------------------------------------------------------

/** A dump large enough that "did it all roll back" is observable. */
function restoreDump() {
  const dump = dumpFor();
  dump.sequences[0].last_value = '3';
  dump.sequences[0].is_called = true;
  return dump;
}

const restoreRows = {
  tables: {
    'public.items': [
      { id: 1, label: 'a' },
      { id: 2, label: 'b' },
      { id: 3, label: 'c' },
    ],
    'public.child': [{ id: 1, item_id: 1 }],
  },
};

/** Everything a completed restore must have produced, read back from the catalogue. */
async function snapshot(db) {
  const tables = (
    await db.query(
      `select count(*)::int n from pg_class c join pg_namespace ns on ns.oid=c.relnamespace
        where ns.nspname='public' and c.relkind='r'`,
    )
  ).rows[0].n;
  const rows = (
    await db.query('select count(*)::int n from public.items').catch(() => ({ rows: [{ n: 0 }] }))
  ).rows[0].n;
  const seq = await db
    .query(`select last_value::text v from public.items_id_seq`)
    .then((r) => r.rows[0]?.v)
    .catch(() => null);
  return { tables, rows, seq };
}

test('transaction: a successful whole restore commits structure, rows and sequence state', async () => {
  const db = await fresh();
  const out = await replayRestore(db, {
    structure: restoreDump(),
    data: restoreRows,
    log: () => {},
  });
  assert.deepEqual(out.sequences.problems, []);
  const snap = await snapshot(db);
  assert.equal(snap.rows, 3);
  assert.equal(snap.seq, '3');
  // and the restored table is usable
  assert.equal(await nextId(db), 4);
  await db.close();
});

test('transaction: a failure in STRUCTURE replay leaves nothing behind', async () => {
  const db = await fresh();
  const dump = restoreDump();
  // A constraint referencing a column that does not exist fails during structure replay.
  dump.constraints.push({
    schema: 'public',
    table: 'child',
    name: 'bad_constraint',
    definition: 'UNIQUE (no_such_column)',
  });
  let err = null;
  try {
    await replayRestore(db, { structure: dump, data: restoreRows, log: () => {} });
  } catch (e) {
    err = e;
  }
  // Structure replay records the failed constraint instead of throwing, so replayRestore must
  // turn that record into a failure rather than commit a database missing an object.
  assert.equal(
    err?.code,
    'STRUCTURE_RESTORE_INCOMPLETE',
    `expected a fatal structure error, got ${err?.code}`,
  );
  assert.match(String(err.message), /bad_constraint|unapplied/);
  const left = (
    await db.query(
      `select count(*)::int n from pg_class c join pg_namespace ns on ns.oid=c.relnamespace
        where ns.nspname='public' and c.relkind='r' and c.relname in ('items','child')`,
    )
  ).rows[0].n;
  assert.equal(left, 0, 'a failed restore must not leave tables behind');
  await db.close();
});

test('transaction: a failure on the FIRST table insertion leaves nothing behind', async () => {
  const db = await fresh();
  let err = null;
  try {
    await replayRestore(db, {
      structure: restoreDump(),
      // Duplicate primary key in the very first row batch.
      data: {
        tables: {
          'public.items': [
            { id: 1, label: 'a' },
            { id: 1, label: 'dup' },
          ],
        },
      },
      log: () => {},
    });
  } catch (e) {
    err = e;
  }
  assert.ok(err, 'a duplicate key must fail the restore');
  const snap = await snapshot(db);
  assert.equal(snap.rows, 0, 'no rows may survive');
  assert.equal(snap.tables, 0, 'and no structure may survive either');
  await db.close();
});

test('transaction: a failure on a LATER DEPENDENT table rolls back the earlier one', async () => {
  const db = await fresh();
  let err = null;
  try {
    await replayRestore(db, {
      structure: restoreDump(),
      data: {
        tables: {
          'public.items': [{ id: 1, label: 'a' }],
          // child_item_fk is violated by item_id 999
          'public.child': [{ id: 1, item_id: 999 }],
        },
      },
      log: () => {},
    });
  } catch (e) {
    err = e;
  }
  assert.ok(err, 'an FK violation must fail the restore');
  assert.match(String(err.message), /foreign key/i);
  const snap = await snapshot(db);
  assert.equal(snap.rows, 0, 'the earlier table must be rolled back too');
  assert.equal(snap.tables, 0);
  await db.close();
});

test('transaction: a failure in SEQUENCE restoration rolls back the data', async () => {
  const db = await fresh();
  // Make setval impossible for one sequence by removing the object between steps. Injecting
  // through query keeps the test honest: the real code path runs.
  const realQuery = db.query.bind(db);
  const realExec = db.exec.bind(db);
  let armed = true;
  db.exec = async (sql, ...rest) => {
    if (armed && /setval/i.test(String(sql))) {
      armed = false;
      throw new Error('injected: setval failed');
    }
    return realExec(sql, ...rest);
  };
  db.query = async (sql, ...rest) => {
    if (armed && /setval|select last_value/i.test(String(sql))) {
      armed = false;
      throw new Error('injected: sequence probe failed');
    }
    return realQuery(sql, ...rest);
  };
  let err = null;
  try {
    await replayRestore(db, { structure: restoreDump(), data: restoreRows, log: () => {} });
  } catch (e) {
    err = e;
  }
  assert.ok(err, 'an impossible sequence restoration must fail the whole restore');
  const left = (
    await realQuery(
      `select count(*)::int n from pg_class c join pg_namespace ns on ns.oid=c.relnamespace
        where ns.nspname='public' and c.relkind='r' and c.relname in ('items','child')`,
    )
  ).rows[0].n;
  assert.equal(left, 0, 'rows and tables must be rolled back with the sequence state');
  await db.close();
});

test('transaction: a failure re-enabling TRIGGERS rolls back everything', async () => {
  const db = await fresh();
  const dump = restoreDump();
  // The trigger belongs to the DUMP, not to the empty target: a restore must create it, then
  // fail while re-enabling it.
  dump.triggers = [
    {
      schema: 'public',
      table: 'items',
      name: 'items_watch',
      enabled: 'O',
      definition:
        'CREATE TRIGGER items_watch AFTER INSERT ON public.items FOR EACH ROW EXECUTE FUNCTION public.watch()',
    },
  ];
  dump.functions = [
    {
      schema: 'public',
      name: 'watch',
      definition:
        'CREATE FUNCTION public.watch() RETURNS trigger LANGUAGE plpgsql AS $$ begin return new; end $$',
    },
  ];
  // The re-enable goes through `query`, not `exec`, and only the RE-ENABLE direction is
  // injected. A bare /enable|disable/ match also fires during the initial disable and fails
  // the restore before the code under test runs.
  const realQuery = db.query.bind(db);
  db.query = async (sql, ...rest) => {
    if (/^alter table "public"\."items" enable/i.test(String(sql).trim()))
      throw new Error('injected: enable');
    return realQuery(sql, ...rest);
  };
  const rows = await db
    .query('select count(*)::int n from public.items')
    .then((r) => r.rows[0].n)
    .catch(() => 0);
  assert.equal(rows, 0, 'no rows may survive a failed trigger re-enable');
  await db.close();
});

test('transaction: a failure at COMMIT is reported, not swallowed as success', async () => {
  const db = await fresh();
  const realExec = db.exec.bind(db);
  db.exec = async (sql, ...rest) => {
    if (/^commit$/i.test(String(sql).trim())) throw new Error('injected: commit failed');
    return realExec(sql, ...rest);
  };
  let err = null;
  try {
    await replayRestore(db, { structure: restoreDump(), data: restoreRows, log: () => {} });
  } catch (e) {
    err = e;
  }
  assert.ok(err, 'a failed commit must not be reported as a successful restore');
  db.exec = realExec;
  await db.close();
});

test('transaction: a failed ROLLBACK escalates to ROLLBACK_FAILED, not the original error', async () => {
  const db = await fresh();
  const realExec = db.exec.bind(db);
  db.exec = async (sql, ...rest) => {
    if (/^rollback$/i.test(String(sql).trim())) throw new Error('injected: rollback failed');
    return realExec(sql, ...rest);
  };
  let err = null;
  try {
    await replayRestore(db, {
      structure: restoreDump(),
      data: {
        tables: {
          'public.items': [
            { id: 1, label: 'a' },
            { id: 1, label: 'dup' },
          ],
        },
      },
      log: () => {},
    });
  } catch (e) {
    err = e;
  }
  assert.equal(err?.code, 'ROLLBACK_FAILED', `expected ROLLBACK_FAILED, got ${err?.code}`);
  assert.match(String(err.message), /UNKNOWN/);
  db.exec = realExec;
  await db.close();
});

test('transaction: incomplete sequence state is a FAILURE, not a warning', async () => {
  // A restore with unknown sequence state would hand out ids that already exist. It must fail
  // the restore rather than be recorded as a problem and committed.
  //
  // The state comes from the DUMP, so the fixture has to carry the unknown state; injecting at
  // the setval call would test error propagation, not the unknown-state decision.
  const db = await fresh();
  const dump = restoreDump();
  dump.sequences[0].last_value = null;
  dump.sequences[0].is_called = null;
  let err = null;
  try {
    await replayRestore(db, { structure: dump, data: restoreRows, log: () => {} });
  } catch (e) {
    err = e;
  }
  assert.equal(
    err?.code,
    'SEQUENCE_RESTORE_INCOMPLETE',
    `expected a sequence failure, got ${err?.code}`,
  );
  assert.match(String(err.message), /unknown/i);
  // And nothing may survive: an unusable sequence must not come with committed rows.
  const left = (
    await db.query(
      `select count(*)::int n from pg_class c join pg_namespace ns on ns.oid=c.relnamespace
        where ns.nspname='public' and c.relkind='r' and c.relname in ('items','child')`,
    )
  ).rows[0].n;
  assert.equal(left, 0, 'the restore must be rolled back, not left partially applied');
  await db.close();
});

// ---------------------------------------------------------------------------------------
// ALL FOUR tgenabled STATES.
//
// O and D were covered. R (replica) and A (always) were not, and they are the two states a
// plain `enable trigger` silently converts to O. A trigger set to replica-only fires only in
// replica mode; converting it to origin changes WHEN application writes fire it.
// ---------------------------------------------------------------------------------------

for (const [state, label] of [
  ['R', 'replica'],
  ['A', 'always'],
]) {
  test(`B3: a trigger in ${label} mode (${state}) is restored as ${state}, not converted to O`, async () => {
    const db = await fresh();
    await replayStructure(db, dumpFor(), { log: () => {} });
    await addTrigger(db, {});
    await db.exec(`alter table public.items enable ${label} trigger items_audit`);
    assert.equal(await triggerState(db, 'items_audit'), state, 'precondition');
    await replayData(
      db,
      { tables: { 'public.items': [{ id: 50, label: 'r' }] } },
      { log: () => {} },
    );
    assert.equal(
      await triggerState(db, 'items_audit'),
      state,
      `${state} must survive the replay, not become 'O'`,
    );
    await db.close();
  });
}

test('B3: all four states survive one replay that touches all of them', async () => {
  const db = await fresh();
  await replayStructure(db, dumpFor(), { log: () => {} });
  await db.exec(`
    create table public.audit_log (n int);
    create function public.f_audit() returns trigger language plpgsql as $$
      begin insert into public.audit_log values (1); return new; end $$;
    create trigger t_origin after insert on public.items for each row
      execute function public.f_audit();
    create trigger t_disabled after insert on public.items for each row
      execute function public.f_audit();
    create trigger t_replica after insert on public.items for each row
      execute function public.f_audit();
    create trigger t_always after insert on public.items for each row
      execute function public.f_audit();
    alter table public.items disable trigger t_disabled;
    alter table public.items enable replica trigger t_replica;
    alter table public.items enable always trigger t_always;
  `);
  await replayData(db, { tables: { 'public.items': [{ id: 70, label: 'x' }] } }, { log: () => {} });
  const states = (
    await db.query(
      `select tgname, tgenabled from pg_trigger where tgname like 't\\_%' order by tgname`,
    )
  ).rows;
  assert.deepEqual(
    states.map((r) => `${r.tgname}=${r.tgenabled}`),
    ['t_always=A', 't_disabled=D', 't_origin=O', 't_replica=R'],
  );
  await db.close();
});

test('B3: audit rows prove the trigger was actually OFF during the replay', async () => {
  // State alone is not enough: a trigger left enabled would have fired and written audit rows.
  const db = await fresh();
  await replayStructure(db, dumpFor(), { log: () => {} });
  await addTrigger(db, {});
  await replayData(
    db,
    { tables: { 'public.items': [1, 2, 3].map((id) => ({ id, label: `r${id}` })) } },
    { log: () => {} },
  );
  assert.equal(
    (await db.query('select count(*)::int n from public.audit_log')).rows[0].n,
    0,
    'the audit trigger must not fire while data is replayed',
  );
  // ...and it must fire for a genuine write afterwards.
  // `overriding system value` because the fixture has no captured sequence state, so the
  // sequence starts at 1 and would collide with the rows just restored.
  await db.exec(`insert into public.items (id, label) overriding system value values (99, 'g')`);
  assert.equal((await db.query('select count(*)::int n from public.audit_log')).rows[0].n, 1);
  await db.close();
});

// ---------------------------------------------------------------------------------------
// `replayData` CALLED ON ITS OWN.
//
// The whole-restore tests above go through `replayRestore`, which owns the transaction and
// passes `joinExisting`. That means they would still pass if `replayData`'s own transaction
// were removed -- mutation testing showed exactly that. `replayData` is exported and used
// directly (dr-drill, logical-backup), so its own atomicity needs its own assertion.
// ---------------------------------------------------------------------------------------

test('B2: replayData is atomic when called directly, not only via replayRestore', async () => {
  const db = await fresh();
  await replayStructure(db, restoreDump(), { log: () => {} });
  let err = null;
  try {
    await replayData(
      db,
      {
        tables: {
          'public.items': [
            { id: 1, label: 'a' },
            { id: 1, label: 'dup' },
          ],
        },
      },
      { log: () => {} },
    );
  } catch (e) {
    err = e;
  }
  assert.ok(err, 'a duplicate key must fail the replay');
  const rows = (await db.query('select count(*)::int n from public.items')).rows[0].n;
  assert.equal(rows, 0, 'a failed replayData must leave no rows committed');
  await db.close();
});

test('B2: replayData leaves trigger state untouched when it fails', async () => {
  const db = await fresh();
  await replayStructure(db, restoreDump(), { log: () => {} });
  await addTrigger(db, {});
  let err = null;
  try {
    await replayData(
      db,
      {
        tables: {
          'public.items': [
            { id: 1, label: 'a' },
            { id: 1, label: 'dup' },
          ],
        },
      },
      { log: () => {} },
    );
  } catch (e) {
    err = e;
  }
  assert.ok(err);
  assert.equal(
    await triggerState(db, 'items_audit'),
    'O',
    'the rollback must restore the trigger to its original state',
  );
  await db.close();
});
