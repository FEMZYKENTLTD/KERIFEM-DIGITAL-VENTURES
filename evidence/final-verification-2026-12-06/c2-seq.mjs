/**
 * Does the restore preserve identity/sequence high-water marks?
 *
 * The capture records sequences by NAME only: 'schema','name','owned_by'. It does not record
 * last_value. If the replay never restores the counter, a restored database reuses identity
 * values that already exist in the restored rows.
 *
 * Run: node .c2-seq.mjs
 */
import { PGlite } from '@electric-sql/pglite';
import { replayStructure, replayData } from './scripts/backup/lib/replay.mjs';
import { readFileSync } from 'node:fs';

const db = await new PGlite();
const dump = {
  schemas_included: ['public'],
  tables: [
    {
      schemaName: 'public',
      tableName: 't',
      columns: [
        { name: 'id', type: 'bigint', identity: 'a', notNull: true, default: null },
        // identity columns in the dump carry identity:'a'; replayStructure declares them
        { name: 'v', type: 'text', notNull: false, default: null },
      ],
    },
  ],
  sequences: [{ schema: 'public', name: 't_id_seq', owned_by: 'postgres' }],
  functions: [],
  views: [],
  triggers: [],
  indexes: [],
  constraints: [],
  policies: [],
  grants: [],
};
await replayStructure(db, dump);

// Source had rows up to id 424242 (as the drill proved identity values are preserved).
const rows = [1, 2, 500, 424242].map((id) => ({ id, v: `row${id}` }));
const counts = {};
await replayData(db, { tables: { 'public.t': rows } }, { log: () => {} });

const restored = await db.query('select id from public.t order by id');
console.log('restored ids:', restored.rows.map((r) => r.id).join(','));

// Now insert WITHOUT specifying id — exactly what the application does.
let nextId;
try {
  const r = await db.query(`insert into public.t(v) values ('new') returning id`);
  nextId = r.rows[0].id;
  console.log('application insert (no explicit id) produced id =', nextId);
} catch (err) {
  console.log('application insert FAILED:', String(err.message).split('\n')[0]);
}

if (nextId !== undefined && restored.rows.some((r) => String(r.id) === String(nextId))) {
  console.log('\n*** COLLISION: the sequence reused an id that the restored rows already occupy.');
  console.log('*** A restored database is not safe to write to.');
} else if (nextId === undefined) {
  console.log('\n*** RESTORED DATABASE CANNOT ACCEPT NEW ROWS AT ALL.');
} else {
  console.log('\nno collision');
}
await db.close();
