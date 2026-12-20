/**
 * Can a business-data restore complete when auth.users is excluded from the bundle?
 *
 * The export deliberately EXCLUDES the `auth` schema. Twelve public FKs reference auth.users.
 * replay.mjs's dependency ordering filters to `public` -> `public` edges, so those FKs are
 * invisible to it: it will happily order growth_activity before anything that would satisfy
 * growth_activity_actor_id_fkey, and it has no way to know.
 *
 * The DR drill passes because it only seeds site_analytics_events — no table with an
 * auth.users FK is ever populated. This test populates one, restores normally, and reports.
 *
 * Run: node .c2-authfk.mjs
 */
import { PGlite } from '@electric-sql/pglite';
import { replayStructure, replayData } from './scripts/backup/lib/replay.mjs';

const AUTH_USER = '11111111-1111-1111-1111-111111111111';

const build = async ({ withAuthRow }) => {
  const db = await new PGlite();
  await db.exec(`
    create schema if not exists auth;
    create table auth.users (id uuid primary key, email text);
    create or replace function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  `);
  // Structure only — this is what the bundle carries for public.
  await db.exec(`
    create table public.growth_prospects (id uuid primary key, name text not null);
    create table public.growth_activity (
      id bigint generated always as identity primary key,
      prospect_id uuid references public.growth_prospects(id) on delete cascade,
      actor_id uuid not null references auth.users(id),
      event text not null, detail text not null default '');
  `);
  if (withAuthRow)
    await db.exec(`insert into auth.users(id,email) values ('${AUTH_USER}','o@e.test')`);
  return db;
};

const P = '22222222-2222-2222-2222-222222222222';
const bundle = {
  tables: {
    // Dependency order is derived from public->public edges only, so the replay has no idea
    // that growth_activity also needs an auth.users row.
    'public.growth_prospects': [{ id: P, name: 'Restored Prospect' }],
    'public.growth_activity': [
      { id: 1, prospect_id: P, actor_id: AUTH_USER, event: 'created', detail: 'Prospect added' },
    ],
  },
};

for (const withAuthRow of [false, true]) {
  const db = await build({ withAuthRow });
  let err = null;
  try {
    await replayData(db, bundle, { log: () => {} });
  } catch (e) {
    err = String(e.message || e).split('\n')[0];
  }
  const pros = (await db.query('select count(*)::int n from public.growth_prospects')).rows[0].n;
  const act = (await db.query('select count(*)::int n from public.growth_activity')).rows[0].n;
  console.log(`\nauth.users ${withAuthRow ? 'HAS' : 'has NO'} the referenced user row:`);
  console.log(`  replay: ${err ? 'FAILED — ' + err : 'succeeded'}`);
  console.log(`  rows restored: prospects=${pros} activity=${act}`);
  await db.close();
}

console.log(`
Interpretation: a bundle that excludes auth cannot be restored unless the target already
contains the referenced identity rows. That is a documented precondition ("restore auth
first"), but the replay neither enforces it nor detects it — it fails with a raw FK error
mid-restore, and (see .c2-atomic) leaves the rows it already inserted in place.`);
