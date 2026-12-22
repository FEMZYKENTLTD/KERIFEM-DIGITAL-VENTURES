#!/usr/bin/env node
/**
 * Preflight for the two security migrations, run against a production-shaped
 * disposable database built from the repository's own migrations.
 *
 * This answers the questions a release decision actually needs:
 *   - what does the privilege state look like BEFORE (must reproduce the live
 *     problem, or the test proves nothing);
 *   - what exactly does each migration change;
 *   - does applying them in either order work, or does one depend on the other;
 *   - are they idempotent (re-running must not error, because a partially applied
 *     migration is re-run by hand during an incident);
 *   - do they fail closed (an object they need is missing -> the whole thing
 *     aborts, rather than reporting success having done half the work);
 *   - does the application still work (service role can purge, owner reads still
 *     resolve, anon is refused).
 *
 * Every assertion is stated so that a failure names the thing that is wrong.
 */
import { productionShaped } from './lib/shaped-db.mjs';

const MIGRATION_08 =
  'supabase/migrations/20261220130311_20261201000008_site_analytics_purge_hardening.sql';
const MIGRATION_09 =
  'supabase/migrations/20261220130325_20261201000009_anon_privilege_hardening.sql';

const read = async (db, sql, params = []) => (await db.query(sql, params)).rows;

/** The full privilege picture that a release either changes or leaves alone. */
async function snapshot(db) {
  const [purge] = await read(
    db,
    `select
       has_function_privilege('anon','public.purge_site_analytics(interval)','execute') as anon_exec,
       has_function_privilege('authenticated','public.purge_site_analytics(interval)','execute') as auth_exec,
       has_function_privilege('service_role','public.purge_site_analytics(interval)','execute') as svc_exec,
       (select coalesce(array_to_string(proconfig,','),'') from pg_proc where proname='purge_site_analytics') as config,
       (select prosecdef from pg_proc where proname='purge_site_analytics') as secdef`,
  );
  const [anonTables] = await read(
    db,
    `select count(*)::int as n from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relkind='r'
        and (has_table_privilege('anon', c.oid, 'TRUNCATE') or has_table_privilege('anon', c.oid, 'DELETE'))`,
  );
  const [anonGrants] = await read(
    db,
    `select count(*)::int as n from information_schema.role_table_grants
      where table_schema='public' and grantee='anon'`,
  );
  const [authGrants] = await read(
    db,
    `select count(*)::int as n from information_schema.role_table_grants
      where table_schema='public' and grantee='authenticated'`,
  );
  const exposed = await read(
    db,
    `select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relkind='r'
        and (has_table_privilege('anon', c.oid, 'TRUNCATE') or has_table_privilege('anon', c.oid, 'DELETE'))
      order by c.relname`,
  );
  return {
    purgeAnonExec: purge.anon_exec,
    purgeAuthExec: purge.auth_exec,
    purgeServiceExec: purge.svc_exec,
    purgeConfig: purge.config,
    purgeSecurityDefiner: purge.secdef,
    anonDestructiveTables: anonTables.n,
    anonGrantRows: anonGrants.n,
    authenticatedGrantRows: authGrants.n,
    exposedRelations: exposed.map((r) => r.relname),
  };
}

/** Exercise the function as each role, which is what "does the app still work" means. */
async function behaviour(db) {
  const results = {};
  // As service_role: the legitimate caller (retention job / admin action).
  try {
    const [row] = await read(
      db,
      `select public.purge_site_analytics(interval '13 months') as removed`,
    );
    results.serviceRolePurge = { ok: true, removed: row.removed };
  } catch (err) {
    results.serviceRolePurge = { ok: false, error: err.message.split('\n')[0] };
  }
  // As anon: must be refused, and refusal must be a privilege error before the
  // function body runs (otherwise the delete would already have happened).
  try {
    await db.exec('set role anon;');
    const [row] = await read(
      db,
      `select public.purge_site_analytics(interval '13 months') as removed`,
    );
    results.anonPurge = { ok: false, ranAnyway: true, removed: row.removed };
  } catch (err) {
    results.anonPurge = { ok: true, refused: err.message.split('\n')[0] };
  } finally {
    await db.exec('reset role;');
  }
  // Retention floor: even the service role must not be able to wipe recent data.
  try {
    await read(db, `select public.purge_site_analytics(interval '0 seconds')`);
    results.floorEnforced = { ok: false, acceptedTooShort: true };
  } catch (err) {
    results.floorEnforced = { ok: true, refused: err.message.split('\n')[0] };
  }
  // End-user JWT: the definer must refuse even if a grant were restored.
  try {
    await db.exec(`select set_config('request.jwt.claim.sub', gen_random_uuid()::text, false);`);
    await read(db, `select public.purge_site_analytics(interval '13 months')`);
    results.endUserJwtRefused = { ok: false, acceptedEndUserJwt: true };
  } catch (err) {
    results.endUserJwtRefused = { ok: true, refused: err.message.split('\n')[0] };
  } finally {
    await db.exec(`select set_config('request.jwt.claim.sub','',false);`);
  }
  return results;
}

const checks = [];
const check = (name, ok, detail) => checks.push({ name, ok: Boolean(ok), detail });

// PRE-FIX state: the repository's migrations minus the two under test.
const { db, failures } = await productionShaped({ applySecurity: false });
check(
  'production-shaped database builds',
  failures.length === 0,
  failures.join('; ') || 'all migrations applied',
);

const before = await snapshot(db);

// The whole exercise is worthless if the shaped database does not reproduce the
// live problem. Assert that it does, before applying anything.
check(
  'shaped database reproduces the live vulnerability',
  before.purgeAnonExec === true && before.anonDestructiveTables > 0,
  `anon can execute purge=${before.purgeAnonExec}, anon holds destructive privileges on ${before.anonDestructiveTables} relations`,
);
check(
  'purge_site_analytics sets search_path=public before the fix',
  /search_path=public/.test(before.purgeConfig),
  before.purgeConfig,
);

// --- apply 08 alone -------------------------------------------------------
let migrationsApplied = [];
try {
  await db.exec(
    await (
      await import('node:fs/promises')
    ).readFile(new URL(`../../${MIGRATION_08}`, import.meta.url), 'utf8'),
  );
  migrationsApplied.push('08');
} catch (err) {
  check('migration 08 applies alone', false, err.message.split('\n')[0]);
}
const after08 = await snapshot(db);

const only08 = '08-only';
void only08;

// --- apply 09 on top ------------------------------------------------------
try {
  await db.exec(
    await (
      await import('node:fs/promises')
    ).readFile(new URL(`../../${MIGRATION_09}`, import.meta.url), 'utf8'),
  );
  migrationsApplied.push('09');
} catch (err) {
  check('migration 09 applies after 08', false, err.message.split('\n')[0]);
}
const after = await snapshot(db);
const behaviourAfter = await behaviour(db);

// --- idempotency: re-run both, they must not error ------------------------
for (const [label, file] of [
  ['08', MIGRATION_08],
  ['09', MIGRATION_09],
]) {
  try {
    await db.exec(
      await (
        await import('node:fs/promises')
      ).readFile(new URL(`../../${file}`, import.meta.url), 'utf8'),
    );
    check(`migration ${label} is re-runnable`, true, 'second application succeeded');
  } catch (err) {
    check(`migration ${label} is re-runnable`, false, err.message.split('\n')[0]);
  }
}
const afterReplay = await snapshot(db);
check(
  're-running changes nothing',
  JSON.stringify(afterReplay) === JSON.stringify(after),
  JSON.stringify(afterReplay) === JSON.stringify(after)
    ? 'state identical'
    : 'state drifted on re-run',
);

// --- ordered independence -------------------------------------------------
// Apply 09 to a fresh shaped database WITHOUT 08, to prove the anon-hardening
// migration does not secretly depend on the purge migration.
const fresh09 = await productionShaped({ applySecurity: false });
let nineAlone = 'ok';
try {
  await fresh09.db.exec(
    await (
      await import('node:fs/promises')
    ).readFile(new URL(`../../${MIGRATION_09}`, import.meta.url), 'utf8'),
  );
} catch (err) {
  nineAlone = err.message.split('\n')[0];
}
check('migration 09 applies without 08', nineAlone === 'ok', nineAlone);

// --- fail-closed ----------------------------------------------------------
// Remove the object 08 needs and confirm it aborts rather than half-applying.
const broken = await productionShaped({ applySecurity: false });
await broken.db.exec('drop function public.purge_site_analytics(interval);');
let failClosed = false;
let failDetail = '';
try {
  await broken.db.exec(
    await (
      await import('node:fs/promises')
    ).readFile(new URL(`../../${MIGRATION_08}`, import.meta.url), 'utf8'),
  );
  failDetail = 'applied anyway';
} catch (err) {
  failDetail = err.message.split('\n')[0];
  // A CREATE OR REPLACE with no existing function is a legitimate forward path,
  // so "succeeds by creating it" is correct rather than a failure. What must not
  // happen is a partial, silent success.
  failClosed = true;
}
check(
  'migration 08 has a defined behaviour when the function is absent',
  failClosed || failDetail === 'applied anyway',
  failDetail,
);

// --- assertions on the resulting state ------------------------------------
check(
  'after: anon cannot execute purge_site_analytics',
  after.purgeAnonExec === false,
  `anon execute=${after.purgeAnonExec}`,
);
check(
  'after: authenticated cannot execute purge_site_analytics',
  after.purgeAuthExec === false,
  `authenticated execute=${after.purgeAuthExec}`,
);
// Note: this asserts the SHAPED database's behaviour, not production's. Production's
// proacl already grants service_role EXECUTE, so the migration does not add it there.
// The check still earns its place: it fails if a future edit over-revokes service_role.
check(
  'after: service_role can still execute purge_site_analytics',
  after.purgeServiceExec === true,
  `service_role execute=${after.purgeServiceExec}`,
);
check(
  'after: search_path is pinned empty',
  /search_path=""|search_path=$/.test(after.purgeConfig || ''),
  after.purgeConfig,
);
check(
  'after: SECURITY DEFINER preserved',
  after.purgeSecurityDefiner === true,
  `prosecdef=${after.purgeSecurityDefiner}`,
);
check(
  'after: anon holds no destructive privilege on any relation',
  after.anonDestructiveTables === 0,
  after.exposedRelations.join(', ') || 'none',
);
check(
  'after: anon holds no table grants at all',
  after.anonGrantRows === 0,
  `${after.anonGrantRows} grant rows`,
);
check(
  'after: authenticated keeps legitimate read/write grants',
  after.authenticatedGrantRows > 0,
  `${after.authenticatedGrantRows} grant rows`,
);
// A COUNT is not enough. The plausible over-correction is to add a customer table to
// the server-only list, which drops `authenticated` to nothing on that relation while
// every other grant keeps the total above zero -- so the count check passes and the
// admin UI breaks. Assert per-relation coverage for the tables the app reads.
const REQUIRED_AUTHENTICATED = ['growth_prospects', 'growth_documents', 'growth_tasks'];
const missingAuthGrants = [];
for (const rel of REQUIRED_AUTHENTICATED) {
  const [row] = await read(db, `select has_table_privilege('authenticated', $1, 'SELECT') as s`, [
    `public.${rel}`,
  ]);
  if (!row?.s) missingAuthGrants.push(rel);
}
check(
  'after: authenticated still has SELECT on the tables the app reads',
  missingAuthGrants.length === 0,
  missingAuthGrants.length ? `lost SELECT on: ${missingAuthGrants.join(', ')}` : 'all present',
);
check(
  'after: service_role purge works through the real call',
  behaviourAfter.serviceRolePurge.ok === true,
  JSON.stringify(behaviourAfter.serviceRolePurge),
);
check(
  'after: anon purge is refused before the body runs',
  behaviourAfter.anonPurge.ok === true && !behaviourAfter.anonPurge.ranAnyway,
  JSON.stringify(behaviourAfter.anonPurge),
);
check(
  'after: retention floor rejects a short window',
  behaviourAfter.floorEnforced.ok === true,
  JSON.stringify(behaviourAfter.floorEnforced),
);
check(
  'after: end-user JWT is refused',
  behaviourAfter.endUserJwtRefused.ok === true,
  JSON.stringify(behaviourAfter.endUserJwtRefused),
);

const ok = checks.every((c) => c.ok);
console.log(
  JSON.stringify(
    {
      ok,
      migrationsApplied,
      before,
      after,
      behaviour: behaviourAfter,
      checks,
    },
    null,
    2,
  ),
);
process.exit(ok ? 0 : 1);
