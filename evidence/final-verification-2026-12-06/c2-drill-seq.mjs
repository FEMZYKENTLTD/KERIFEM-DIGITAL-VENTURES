/**
 * Does the DRILL's own restore leave usable identity sequences?
 *
 * .c2-seq.mjs showed the mechanism on a synthetic table. This runs the question against the
 * real drill fixture: restore production-shaped rows through the real export/replay path, then
 * insert a row the way the application does and see what id the sequence hands out.
 *
 * Run: node .c2-drill-seq.mjs
 */
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { replayStructure, replayData } from './scripts/backup/lib/replay.mjs';
import { runDataExport } from './scripts/backup/lib/export-runner.mjs';

const captureSql = readFileSync('scripts/backup/lib/logical-dump.sql', 'utf8');
const dataSql = readFileSync('scripts/backup/lib/data-export.sql', 'utf8');

// A source database shaped like production for the two tables that matter here.
const source = new PGlite();
await source.exec(`
  create schema if not exists auth;
  create table auth.users (id uuid primary key);
  create or replace function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create table public.site_analytics_events (
    id bigint generated always as identity primary key,
    path text not null default '');
`);
await source.exec(
  `insert into public.site_analytics_events(path) select '/p' || g from generate_series(1,50) g`,
);
const maxId = (await source.query('select max(id)::int m from public.site_analytics_events'))
  .rows[0].m;
console.log('source: 50 rows, max id =', maxId);

const dump = (await source.query(captureSql)).rows[0].dump;
const data = await runDataExport(source, dataSql);
console.log(
  'sequences captured in dump:',
  (dump.sequences ?? []).map((s) => s.name).join(', ') || '(none)',
);
console.log(
  'sequence entries carry last_value?',
  (dump.sequences ?? []).every((s) => 'last_value' in s) ? 'yes' : 'NO — name/owner only',
);

// Target, built from the dump and then replayed.
const target = new PGlite();
await target.exec(`
  create schema if not exists auth;
  create table auth.users (id uuid primary key);
  create or replace function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
`);
await replayStructure(target, dump, { log: () => {} });
const counts = await replayData(target, data, { log: () => {} });
console.log('restored rows:', JSON.stringify(counts));

const r = await target.query(
  `insert into public.site_analytics_events(path) values ('/app-write') returning id`,
);
console.log(`\napplication insert after restore produced id = ${r.rows[0].id}`);
console.log(
  `rows occupy ids 1..${maxId}; collision with an existing id? ${Number(r.rows[0].id) <= maxId}`,
);
if (Number(r.rows[0].id) <= maxId)
  console.log(
    '*** the restored table cannot accept new rows: identity collides with restored data',
  );
await source.close();
await target.close();
