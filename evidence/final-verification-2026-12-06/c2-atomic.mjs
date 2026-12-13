/**
 * Is a partially-failed replay atomic, and does it leave triggers as it found them?
 *
 * replay.mjs states: "...runs the whole replay in a single transaction, which is also what
 * makes a failed restore leave nothing behind." No BEGIN is issued anywhere in replay.mjs.
 * This test injects a failure partway through a multi-table replay and then inspects:
 *   (a) whether earlier tables' rows survived the failure  -> atomicity
 *   (b) whether the disabled triggers came back            -> restoration on the error path
 *
 * Run: node .c2-atomic.mjs
 */
import { PGlite } from '@electric-sql/pglite';
import { replayStructure, replayData } from './scripts/backup/lib/replay.mjs';

const mk = async () => {
  const db = await new PGlite();
  const dump = {
    schemas_included: ['public'],
    tables: [
      {
        schemaName: 'public',
        tableName: 'parent',
        columns: [
          { name: 'id', type: 'int', identity: null, notNull: true, default: null },
          { name: 'v', type: 'text', identity: null, notNull: false, default: null },
        ],
      },
      {
        schemaName: 'public',
        tableName: 'child',
        columns: [
          { name: 'id', type: 'int', identity: null, notNull: true, default: null },
          { name: 'parent_id', type: 'int', identity: null, notNull: false, default: null },
        ],
      },
    ],
    sequences: [],
    functions: [],
    views: [],
    triggers: [],
    indexes: [],
    constraints: [
      { schema: 'public', table: 'parent', name: 'parent_pkey', definition: 'PRIMARY KEY (id)' },
      { schema: 'public', table: 'child', name: 'child_pkey', definition: 'PRIMARY KEY (id)' },
      {
        schema: 'public',
        table: 'child',
        name: 'child_parent_fk',
        definition: 'FOREIGN KEY (parent_id) REFERENCES public.parent(id)',
      },
    ],
    policies: [],
    grants: [],
  };
  await replayStructure(db, dump);
  // A user trigger, so we can observe enable/disable restoration.
  await db.exec(`
    create table public.audit (n int);
    create function public.t_audit() returns trigger language plpgsql as $$ begin insert into public.audit values (1); return new; end $$;
    create trigger parent_audit after insert on public.parent for each row execute function public.t_audit();
  `);
  return db;
};

const triggerState = async (db) =>
  (await db.query(`select tgname, tgenabled from pg_trigger where tgname='parent_audit'`)).rows[0];

const db = await mk();
console.log('trigger before replay:', JSON.stringify(await triggerState(db)));

// parent rows are valid; the child row violates the FK, so the failure lands AFTER parent
// has been fully replayed. That is what makes the atomicity question observable.
const data = {
  tables: {
    'public.parent': [
      { id: 1, v: 'a' },
      { id: 2, v: 'b' },
    ],
    'public.child': [
      { id: 10, parent_id: 1 },
      { id: 11, parent_id: 999 },
    ],
  },
};

let threw = null;
try {
  await replayData(db, data, { log: () => {} });
} catch (err) {
  threw = String(err.message || err).split('\n')[0];
}
console.log('replay threw:', threw);

const parents = await db.query('select count(*)::int as n from public.parent');
const children = await db.query('select count(*)::int as n from public.child');
const audits = await db.query('select count(*)::int as n from public.audit');

console.log(
  `\nparent rows surviving the failure: ${parents.rows[0].n}  (2 = NOT atomic, 0 = atomic)`,
);
console.log(`child rows surviving the failure:  ${children.rows[0].n}`);
console.log(`audit rows written by trigger:     ${audits.rows[0].n}  (0 = trigger was suspended)`);
const after = await triggerState(db);
console.log('trigger after failed replay:', JSON.stringify(after));
console.log(`trigger restored to 'O'? ${after?.tgenabled === 'O'}`);

console.log(
  parents.rows[0].n > 0
    ? '\n*** NOT ATOMIC: a failed replay leaves a partially restored database behind.\n' +
        '*** A caller that only checks "did it throw" is fine; a caller that inspects the target\n' +
        '*** afterwards sees a half-restored database and no marker distinguishing it.'
    : '\natomic: the failure left no rows behind.',
);
await db.close();
