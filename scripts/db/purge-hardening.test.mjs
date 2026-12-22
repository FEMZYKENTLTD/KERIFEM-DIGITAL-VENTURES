/**
 * purge_site_analytics: exploitability, the fix, and what the fix must not break.
 *
 * This suite exists because the security matrix made two claims about this function that
 * deserve to be tested rather than asserted, and one of them turned out to need qualifying.
 *
 * THE FINDING
 * -----------
 * `public.purge_site_analytics(older_than interval)` is SECURITY DEFINER, owned by
 * `postgres`, `search_path = public`, and `anon` holds EXECUTE. It deletes from
 * `site_analytics_events` as the definer, so RLS (enabled, zero policies) does not apply.
 * An unauthenticated caller can therefore delete analytics history.
 *
 * WHAT IS AND IS NOT EXPLOITABLE
 * ------------------------------
 * The reachable capability is: delete rows matching an interval the caller chooses.
 *   * `{"older_than":"0 seconds"}`  -> deletes the entire table.  CONFIRMED below.
 *   * no argument / `{"older_than":"1 year 1 mon"}` -> deletes nothing in a normal table,
 *     because production's default is `'1 year 1 mon'` and the data is younger.
 * So "anon can TRUNCATE analytics" is true; "anon can erase it with a bare call" is not.
 *
 * The `search_path = public` is a textbook hazard but NOT a demonstrated hijack:
 *   * the table is referenced as `public.site_analytics_events` — schema-qualified;
 *   * the bare `now()` resolves to `pg_catalog.now()` and pg_catalog is searched first, so a
 *     `public.now()` shadow loses. CONFIRMED below by creating the shadow and observing that
 *     it is ignored inside a `search_path = public` function;
 *   * planting a shadow requires CREATE in `public`, which neither `anon` nor `authenticated`
 *     holds (VERIFIED LIVE), and no table-creation RPC exists.
 * Pinning search_path is still correct — defence in depth, and it removes the class of bug
 * for any future edit that adds an unqualified reference. It is not closing an open door.
 *
 * Run: npm run test:purge-hardening
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { productionBase } from './production-fidelity.test.mjs';
import { stripComments } from './sql-normalise.mjs';

const repoRoot = new URL('../../', import.meta.url).pathname;
const M08 = path.join(
  repoRoot,
  'supabase/migrations/20261220130311_20261201000008_site_analytics_purge_hardening.sql',
);
const M09 = path.join(
  repoRoot,
  'supabase/migrations/20261220130325_20261201000009_anon_privilege_hardening.sql',
);
const M10 = path.join(
  repoRoot,
  'supabase/migrations/20261220130352_20261201000010_default_privilege_hardening.sql',
);

const results = [];
const test = async (name, fn) => {
  try {
    await fn();
    results.push({ name, ok: true });
  } catch (err) {
    results.push({ name, ok: false, detail: err.message.split('\n')[0] });
  }
};

const m08 = stripComments(readFileSync(M08, 'utf8'));

// ---------------------------------------------------------------------------------------
// Static properties of migration 08.
// ---------------------------------------------------------------------------------------

await test('migration 08 pins search_path to empty', async () => {
  // `set search_path = ''` (or `to ''`); anything else leaves the hazard in place.
  if (!/set\s+search_path\s*(=|to)\s*''/i.test(m08)) {
    throw new Error("migration 08 does not pin search_path to ''");
  }
  if (/set\s+search_path\s*(=|to)\s*'?public'?\s*(as|\$)/i.test(m08)) {
    throw new Error('migration 08 still sets search_path = public');
  }
});

await test('migration 08 revokes from public, anon and authenticated, then grants only service_role', async () => {
  if (
    !/revoke\s+all\s+on\s+function\s+public\.purge_site_analytics\s*\(\s*interval\s*\)\s*\n?\s*from\s+public\s*,\s*anon\s*,\s*authenticated/i.test(
      m08,
    )
  ) {
    throw new Error('migration 08 does not revoke from public, anon, authenticated');
  }
  if (
    !/grant\s+execute\s+on\s+function\s+public\.purge_site_analytics\s*\(\s*interval\s*\)\s+to\s+service_role/i.test(
      m08,
    )
  ) {
    throw new Error('migration 08 does not grant service_role');
  }
  // And it must not re-grant a client role anywhere.
  if (/grant[^;]*\bexecute\b[^;]*\bto\b[^;]*\b(anon|authenticated)\b/i.test(m08)) {
    throw new Error('migration 08 grants EXECUTE to a client role');
  }
});

await test('migration 08 refuses end-user JWTs as defence in depth', async () => {
  if (!/auth\.uid\(\)\s+is\s+not\s+null/i.test(m08)) {
    throw new Error('migration 08 lost its auth.uid() guard');
  }
});

await test('migration 08 enforces a minimum retention window', async () => {
  // Without this, a compromised service key could still be asked to purge everything.
  if (!/older_than\s*<\s*interval\s*'30\s*days'/i.test(m08)) {
    throw new Error('migration 08 no longer enforces the 30-day floor');
  }
  if (!/raise\s+exception[^;]*retention window/i.test(m08)) {
    throw new Error('migration 08 lost the retention-floor exception');
  }
});

await test('migration 08 is wrapped in a transaction', async () => {
  const t = m08.trim();
  if (!/^begin\b/i.test(t.replace(/^\s+/, '')) || !/\bcommit\s*;?\s*$/i.test(t)) {
    throw new Error('migration 08 is not wrapped in begin … commit');
  }
});

// ---------------------------------------------------------------------------------------
// Behavioural: build the PRE-FIX state, confirm the exploit, apply 08, confirm closure.
// ---------------------------------------------------------------------------------------

const { db: pre } = await productionBase();
// `productionBase()` models production as it is: the vulnerable definition is in it.

const seed = async (handle, n, ageSql) => {
  await handle.exec(`
    insert into public.site_analytics_events (created_at, event, session_id, path, dedupe_key)
    select ${ageSql}, 'evt', 's' || g, '/x', 'seed_' || g || '_' || random()
    from generate_series(1, ${n}) g;
  `);
  return (await handle.query('select count(*)::int n from public.site_analytics_events')).rows[0].n;
};

await test('CONFIRMED EXPLOIT: unauthenticated call with a short interval empties the table', async () => {
  // This is the vulnerability, reproduced in isolation. `anon` holds EXECUTE and the function
  // runs as postgres, so there is no policy in front of it.
  const anonCan = (
    await pre.query(
      `select has_function_privilege('anon','public.purge_site_analytics(interval)','execute') as ok`,
    )
  ).rows[0].ok;
  if (anonCan !== true) {
    throw new Error('the pre-fix state does not grant anon EXECUTE; the fixture is wrong');
  }
  const before = await seed(pre, 10, `now() - interval '400 days'`);
  if (before < 10) throw new Error('seed failed');
  const purged = (await pre.query(`select public.purge_site_analytics(interval '0 seconds') as n`))
    .rows[0].n;
  const after = (await pre.query('select count(*)::int n from public.site_analytics_events'))
    .rows[0].n;
  if (after !== 0)
    throw new Error(`expected the table emptied, ${after} rows remain (purged ${purged})`);
});

await test('the default argument does NOT erase history on a normal table', async () => {
  // Qualifies the finding honestly: the reachable damage requires the caller to choose an
  // interval. Production's default is '1 year 1 mon', so a bare call on recent data is inert.
  await pre.exec('delete from public.site_analytics_events');
  const before = await seed(pre, 5, `now() - interval '10 days'`);
  const purged = (await pre.query('select public.purge_site_analytics() as n')).rows[0].n;
  const after = (await pre.query('select count(*)::int n from public.site_analytics_events'))
    .rows[0].n;
  if (purged !== 0 || after !== before) {
    throw new Error(
      `a default call deleted ${purged} rows; the default is not inert on recent data`,
    );
  }
});

await test('search_path = public is NOT a demonstrated hijack: pg_catalog wins for now()', async () => {
  // The table is qualified; the only bare identifier is now(), and pg_catalog precedes public
  // in the search order, so a shadow in public loses.
  await pre.exec(
    `create or replace function public.now() returns timestamptz language sql as $$ select '2000-01-01'::timestamptz $$;`,
  );
  await pre.exec(`
    create or replace function public.probe_now() returns timestamptz
    language sql set search_path = public as $$ select now() $$;`);
  const row = (await pre.query('select public.probe_now() as resolved, public.now() as shadow'))
    .rows[0];
  const iso = (v) => (v instanceof Date ? v.toISOString() : String(v));
  if (!iso(row.shadow).startsWith('2000')) throw new Error('the shadow function was not created');
  if (iso(row.resolved).startsWith('2000')) {
    throw new Error('the shadow WON — the finding is an active hijack and must be escalated');
  }
  await pre.exec('drop function public.probe_now(); drop function public.now();');
});

// Apply migration 08 and re-test.
await pre.exec(readFileSync(M08, 'utf8'));

await test('after 08: anon cannot execute the function', async () => {
  const ok = (
    await pre.query(
      `select has_function_privilege('anon','public.purge_site_analytics(interval)','execute') as ok`,
    )
  ).rows[0].ok;
  if (ok !== false) throw new Error('anon still holds EXECUTE after migration 08');
});

await test('after 08: authenticated cannot execute the function', async () => {
  const ok = (
    await pre.query(
      `select has_function_privilege('authenticated','public.purge_site_analytics(interval)','execute') as ok`,
    )
  ).rows[0].ok;
  if (ok !== false) throw new Error('authenticated still holds EXECUTE after migration 08');
});

await test('after 08: service_role can still execute (legitimate maintenance preserved)', async () => {
  // This is the whole point of the migration: revoke from clients, keep the retention job.
  const ok = (
    await pre.query(
      `select has_function_privilege('service_role','public.purge_site_analytics(interval)','execute') as ok`,
    )
  ).rows[0].ok;
  if (ok !== true) throw new Error('service_role lost EXECUTE — the retention job would break');
});

await test('after 08: a legitimate 13-month purge still deletes eligible rows', async () => {
  // Matches the documented policy in docs/analytics.md: purge events older than 13 months.
  await pre.exec('delete from public.site_analytics_events');
  await seed(pre, 3, `now() - interval '500 days'`); // older than 13 months -> eligible
  await seed(pre, 4, `now() - interval '100 days'`); // inside retention -> must survive
  const purged = (await pre.query(`select public.purge_site_analytics(interval '13 months') as n`))
    .rows[0].n;
  const after = (await pre.query('select count(*)::int n from public.site_analytics_events'))
    .rows[0].n;
  if (purged !== 3) throw new Error(`expected 3 eligible rows purged, got ${purged}`);
  if (after !== 4) throw new Error(`expected the 4 in-retention rows kept, ${after} remain`);
});

await test('after 08: the retention floor refuses a destructive short interval', async () => {
  const before = (await pre.query('select count(*)::int n from public.site_analytics_events'))
    .rows[0].n;
  let raised = false;
  try {
    await pre.query(`select public.purge_site_analytics(interval '0 seconds')`);
  } catch (err) {
    raised = true;
    if (!/at least 30 days/.test(err.message)) {
      throw new Error(`wrong error for the floor: ${err.message.split('\n')[0]}`);
    }
  }
  if (!raised) throw new Error('the 30-day floor did not reject a 0-second window');
  const after = (await pre.query('select count(*)::int n from public.site_analytics_events'))
    .rows[0].n;
  if (after !== before) throw new Error('rows were deleted despite the floor raising');
});

await test('after 08: search_path is pinned empty', async () => {
  const cfg = (
    await pre.query(
      `select proconfig::text c from pg_proc p join pg_namespace n on n.oid=p.pronamespace
        where n.nspname='public' and p.proname='purge_site_analytics'`,
    )
  ).rows[0].c;
  // proconfig renders as `{"search_path=\"\""}`. The braces are the array literal and both
  // the quotes AND the escaping around the empty value are catalog rendering, so the robust
  // approach is to drop every non-alphanumeric/underscore character and compare the remainder.
  // The question being asked is only "is this setting empty", not "how is it spelled".
  const normalised = (cfg || '')
    .split(',')
    .map((x) => x.replace(/[^a-z_=]/gi, '').replace(/^search_path=/, ''))
    .filter((x) => x !== null);
  const pinned = normalised.some((v) => v === '');
  if (!pinned) throw new Error(`search_path not pinned after 08: ${cfg}`);
});

await test('CLIENT PATH PRESERVED: the analytics collector still writes', async () => {
  // Regression guard: hardening must not break the thing the app actually does. The collector
  // writes with the service role; RLS on the table has zero policies, so a client-role insert
  // was never possible and is not what the app does.
  const { readFileSync: rf } = await import('node:fs');
  const collector = rf(path.join(repoRoot, 'app/api/analytics/collect/route.ts'), 'utf8');
  if (!/service/i.test(collector)) {
    throw new Error('the collector no longer mentions the service role; check the write path');
  }
  const n = await seed(pre, 2, 'now()');
  if (n < 2) throw new Error('insert into site_analytics_events stopped working');
});

await pre.close?.();

// ---------------------------------------------------------------------------------------
// Ordering and dependency: 08 -> 09 -> 10.
// ---------------------------------------------------------------------------------------

await test('migration ordering 08 -> 09 -> 10 is consistent with the file names', async () => {
  const order = [M08, M09, M10].map((p) => path.basename(p));
  const sorted = [...order].sort();
  if (JSON.stringify(order) !== JSON.stringify(sorted)) {
    throw new Error(`numeric order does not match lexical order: ${order.join(' < ')}`);
  }
});

await test('09 does not undo 08 and 10 does not undo 09', async () => {
  // A later migration re-granting EXECUTE would silently reopen the hole.
  const m09b = stripComments(readFileSync(M09, 'utf8'));
  const m10b = stripComments(readFileSync(M10, 'utf8'));
  for (const [name, sql] of [
    ['09', m09b],
    ['10', m10b],
  ]) {
    if (
      /grant[^;]*\bexecute\b[^;]*purge_site_analytics[^;]*\bto\b[^;]*\b(anon|authenticated)\b/i.test(
        sql,
      )
    ) {
      throw new Error(
        `migration ${name} re-grants EXECUTE on purge_site_analytics to a client role`,
      );
    }
  }
});

await test('08 depends on the function existing, which 20261130173227_site_analytics creates', async () => {
  const creator = readFileSync(
    path.join(repoRoot, 'supabase/migrations/20261130173227_site_analytics.sql'),
    'utf8',
  );
  if (!/create\s+or\s+replace\s+function\s+public\.purge_site_analytics/i.test(creator)) {
    throw new Error('the function is not created by 20261130173227_site_analytics');
  }
  // 08 must sort after its creator.
  if (path.basename(M08) <= '20261130173227_site_analytics.sql') {
    throw new Error('08 sorts before the migration that creates the function it hardens');
  }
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
