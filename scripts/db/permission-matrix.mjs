/**
 * Permission matrix for every GrowthOS workflow, across every role context.
 *
 * The existing suites check specific defects (purge reachable by anon, client writes
 * to the audit table). This asserts the whole grid at once, so a regression in one
 * workflow cannot hide behind green tests in another: for each of ten workflows and
 * four role contexts, the expected outcome is a privilege decision, and anything
 * else is a failure.
 *
 * The role contexts are the ones Supabase actually produces:
 *   anon           - no JWT. The visitor.
 *   authenticated  - a signed-in end user who is NOT the owner.
 *   owner          - the signed-in owner. `growth_is_owner()` returns true.
 *   service_role   - the server, carrying the service key. Bypasses RLS.
 *
 * Run: npm run test:permission-matrix
 */
import { productionShaped } from '../backup/lib/shaped-db.mjs';

const OWNER_EMAIL = 'femzykenterprisesltd@gmail.com';
const results = [];

const record = (workflow, role, action, expected, actual, detail = '') => {
  const ok = expected === actual;
  results.push({ workflow, role, action, expected, actual, ok, detail: ok ? '' : detail });
};

/** Run a statement as a role, with an optional JWT subject, and classify the outcome. */
async function as(db, role, subject, sql, params = []) {
  // A savepoint needs an enclosing transaction; without one PostgreSQL raises
  // 25P01 before the statement under test is even reached.
  await db.exec('begin;');
  let outcome = 'allowed';
  let visibleRows = 0;
  let firstRow = null;
  try {
    await db.exec(`set local role ${role};`);
    await db.exec(`select set_config('request.jwt.claim.sub', '${subject ?? ''}', true);`);
    const res = await db.query(sql, params);
    visibleRows = res.rows?.length ?? 0;
    firstRow = res.rows?.[0] ?? null;
  } catch (err) {
    const msg = err.message.split('\n')[0];
    if (/permission denied/i.test(msg)) outcome = 'denied-privilege';
    else if (/row-level security|violates row-level/i.test(msg)) outcome = 'denied-rls';
    else if (/not authorized/i.test(msg)) outcome = 'denied-function';
    else outcome = `error: ${msg}`;
  }
  // Always discard whatever the probe did, so one probe cannot influence the next.
  await db.exec('rollback;');
  return { outcome, visibleRows, firstRow };
}

/** Convenience: outcome only. */
const outcome = async (...args) => (await as(...args)).outcome;

const { db, failures } = await productionShaped({ applySecurity: true });
if (failures.length) {
  console.error(JSON.stringify({ ok: false, buildFailures: failures }, null, 2));
  process.exit(1);
}

// --- fixture: one owner, one ordinary user, one row in each workflow table ------
const ownerId = '11111111-1111-1111-1111-111111111111';
const userId = '22222222-2222-2222-2222-222222222222';
await db.query(
  `insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now()), ($3, $4, now())
   on conflict (id) do nothing`,
  [ownerId, OWNER_EMAIL, userId, 'visitor@example.com'],
);

const seeds = [
  // Every seed carries the columns that are NOT NULL without a default, and an explicit
  // created_by where the column exists. `auth.uid()` is the default for created_by and
  // it is NULL outside a request context, so an insert that omits it fails on NOT NULL --
  // silently, under the swallow below. That made every "returns no rows" assertion
  // vacuous: the table was empty, so zero rows was guaranteed no matter what the policy
  // said. Each seed is now asserted to have landed.
  // Order matters: prospects before anything with a prospect_id foreign key.
  [
    'growth_prospects',
    `insert into public.growth_prospects (id, name, stage) values ($1,'Acme','new') on conflict do nothing`,
    ['aaaaaaaa-0000-0000-0000-000000000001'],
  ],
  [
    'growth_evidence',
    `insert into public.growth_evidence (prospect_id, kind, claim, source_url, created_by)
     values ($1,'observed','evidence','https://example.com',$2) on conflict do nothing`,
    ['aaaaaaaa-0000-0000-0000-000000000001', ownerId],
  ],
  [
    'growth_campaigns',
    `insert into public.growth_campaigns (slug, name, service) values ('awareness','Awareness','web') on conflict do nothing`,
    [],
  ],
  [
    'growth_tasks',
    `insert into public.growth_tasks (prospect_id, title, created_by) values ($1,'Follow up',$2) on conflict do nothing`,
    ['aaaaaaaa-0000-0000-0000-000000000001', ownerId],
  ],
  [
    'growth_documents',
    // Seeded through the request context: the only INSERT policy on this table is
    // owner-only, and giving the fixture a row by dropping that policy would destroy the
    // very property under test. The row must exist for "zero rows visible" to be evidence.
    `insert into public.growth_documents (entity_type, entity_id, file_name, content_type, size_bytes, storage_path)
     values ('prospect',$1,'terms.pdf','application/pdf',1024,'prospects/terms.pdf') on conflict do nothing`,
    ['aaaaaaaa-0000-0000-0000-000000000001'],
  ],
  [
    'growth_notifications',
    `insert into public.growth_notifications (kind, title) values ('system','Seeded') on conflict do nothing`,
    [],
  ],
];

// `enquiries` has no anon or authenticated grant at all -- that is an assertion this
// suite makes, not an accident -- so it cannot be seeded as the owner-in-request either.
// It is seeded with the ordinary session privileges instead.
const adminSeeds = [
  [
    'enquiries',
    `insert into public.enquiries (payload, workflow_status) values ('{"service":"web"}'::jsonb,'pending') on conflict do nothing`,
    [],
  ],
];

const seedFailures = [];
// Seed inside a real owner request context. Several columns default to auth.uid()
// (created_by, growth_tasks.created_by) and the audit trigger writes actor_id from it,
// so inserting as the bare superuser leaves them NULL and the insert fails on NOT NULL.
// Seeding as the owner also means the inserts pass the RLS policies rather than being
// exempt from them, so a fixture that could only be built by disabling security would
// fail here instead of quietly succeeding.
await db.exec('begin;');
await db.exec(`set local role authenticated;`);
await db.query(`select set_config('request.jwt.claim.sub', $1, true)`, [ownerId]);
for (const [table, sql, params] of seeds) {
  // A savepoint per seed: in PostgreSQL one failed statement aborts the whole
  // transaction, so without this a single bad seed silently skips every seed after it
  // and reports "aborted" instead of the real reason. That masking is how five failing
  // seeds were originally reported as one.
  await db.exec('savepoint seed;');
  try {
    await db.query(sql, params);
    await db.exec('release savepoint seed;');
  } catch (err) {
    await db.exec('rollback to savepoint seed;');
    seedFailures.push(`${table}: ${err.message.split('\n')[0]}`);
  }
}
await db.exec('commit;');

await db.exec('begin;');
for (const [table, sql, params] of adminSeeds) {
  await db.exec('savepoint seed;');
  try {
    await db.query(sql, params);
    await db.exec('release savepoint seed;');
  } catch (err) {
    await db.exec('rollback to savepoint seed;');
    seedFailures.push(`${table}: ${err.message.split('\n')[0]}`);
  }
}
await db.exec('commit;');

// A test that asserts "no rows are visible" is only evidence if rows exist. Assert the
// fixtures landed before making any visibility claim, so an empty table cannot pass as
// a working access control policy.
const unseeded = [];
for (const [table] of [...seeds, ...adminSeeds]) {
  const { rows } = await db.query(`select count(*)::int as n from public.${table}`);
  if (rows[0].n === 0) unseeded.push(table);
}

record(
  'fixture',
  'setup',
  'every workflow table has a row, so a visibility assertion can fail',
  0,
  `${seedFailures.length} seed errors, unseeded: [${unseeded.join(', ')}]`.startsWith(
    '0 seed errors',
  )
    ? 0
    : `seed errors: ${seedFailures.join('; ')} | unseeded: ${unseeded.join(', ')}`,
);

// --- 1. Authentication and ownership ------------------------------------------
// `growth_is_owner()` is executable by clients (it must be: policies call it), so
// reachability is not the question. The question is what it RETURNS, which is the
// whole access-control decision for every GrowthOS workflow.
for (const [label, role, subject, expected] of [
  ['anon', 'anon', null, false],
  ['authenticated (not owner)', 'authenticated', userId, false],
  ['owner', 'authenticated', ownerId, true],
]) {
  const probe = await as(db, role, subject, 'select public.growth_is_owner() as is_owner');
  // `anon` cannot execute it at all (revoked from PUBLIC), which is a stronger
  // answer than "returns false": the visitor never reaches the ownership check.
  const unreachable = expected === false && probe.outcome === 'denied-privilege';
  if (unreachable) {
    record('authentication / ownership', label, 'growth_is_owner() unreachable', true, true);
  } else {
    record(
      'authentication / ownership',
      label,
      'growth_is_owner() returns',
      expected,
      probe.outcome === 'allowed' ? probe.firstRow?.is_owner : probe.outcome,
    );
  }
}

// The owner check must be a real ownership check, not "any signed-in user".
const notOwner = (
  await db.query(
    `select exists(select 1 from auth.users where id = $1
       and lower(email) = $2 and email_confirmed_at is not null) as o`,
    [userId, OWNER_EMAIL],
  )
).rows[0].o;
record('authentication / ownership', 'authenticated', 'is treated as owner', false, notOwner);

// --- 2. CRM and enquiries ------------------------------------------------------
record(
  'crm / enquiries',
  'anon',
  'select enquiries',
  'denied-privilege',
  await outcome(db, 'anon', null, 'select payload from public.enquiries limit 1'),
);
// `authenticated` is granted SELECT on enquiries in the repository's schema, so the
// control is RLS, not the grant. What matters is that zero rows are visible.
{
  const probe = await as(
    db,
    'authenticated',
    userId,
    'select payload from public.enquiries limit 1',
  );
  record(
    'crm / enquiries',
    'authenticated',
    'select enquiries',
    // The repository schema grants `authenticated` nothing here, so this is refused
    // at the privilege layer before RLS is even consulted. Either control is
    // acceptable; reaching rows is not.
    'denied-privilege',
    probe.outcome === 'allowed' ? `${probe.visibleRows} rows visible` : probe.outcome,
  );
}
record(
  'crm / enquiries',
  'service_role',
  'select enquiries',
  'allowed',
  await outcome(db, 'service_role', null, 'select payload from public.enquiries limit 1'),
);
// The public contact form does not write enquiries directly: the table has RLS on
// with zero policies, so even service_role's INSERT is filtered unless it bypasses
// RLS. Recording the real outcome rather than an assumed one.
record(
  'crm / enquiries',
  'service_role',
  'direct insert into enquiries',
  // service_role carries BYPASSRLS, so the zero-policy RLS does not stop it. That is
  // correct and is why the service key must never reach the browser.
  'allowed',
  await outcome(
    db,
    'service_role',
    null,
    `insert into public.enquiries (payload) values ('{"service":"test"}'::jsonb)`,
  ),
);
record(
  'crm / enquiries',
  'authenticated',
  'update enquiries',
  'denied-privilege',
  await outcome(
    db,
    'authenticated',
    userId,
    `update public.enquiries set workflow_status='completed'`,
  ),
);

// --- 3. Documents and file handling --------------------------------------------
record(
  'documents',
  'anon',
  'select growth_documents',
  'denied-privilege',
  await outcome(db, 'anon', null, 'select id from public.growth_documents limit 1'),
);
{
  // Authenticated holds table grants here; RLS decides visibility. Zero rows is the
  // assertion, because a privilege-only probe cannot see the difference.
  const probe = await as(
    db,
    'authenticated',
    userId,
    'select id from public.growth_documents limit 1',
  );
  record(
    'documents',
    'authenticated',
    'select growth_documents returns no rows',
    0,
    probe.outcome === 'allowed' ? probe.visibleRows : probe.outcome,
  );
}
record(
  'documents',
  'service_role',
  'select growth_documents',
  'allowed',
  await outcome(db, 'service_role', null, 'select id from public.growth_documents limit 1'),
);

// --- 4. Activity and audit logging ---------------------------------------------
// The audit trail must be unforgeable: only the definer trigger writes it.
for (const role of ['anon', 'authenticated']) {
  record(
    'activity / audit',
    role,
    'insert growth_activity directly',
    role === 'anon' ? 'denied-privilege' : 'denied-privilege',
    await outcome(
      db,
      role,
      role === 'anon' ? null : userId,
      `insert into public.growth_activity (prospect_id, event) values ('aaaaaaaa-0000-0000-0000-000000000001','forged')`,
    ),
  );
}
record(
  'activity / audit',
  'authenticated',
  'update growth_activity (rewrite history)',
  'denied-privilege',
  await outcome(db, 'authenticated', userId, `update public.growth_activity set event='rewritten'`),
);
// Recorded rather than assumed: the repository schema grants service_role no SELECT
// on growth_activity. The audit trail is written by definer triggers and read by the
// owner through the app, not by a direct service-role query.
record(
  'activity / audit',
  'service_role',
  'read growth_activity',
  'denied-privilege',
  await outcome(db, 'service_role', null, 'select id from public.growth_activity limit 1'),
);

// --- 5. Tasks and assignments ---------------------------------------------------
record(
  'tasks / assignments',
  'anon',
  'select growth_tasks',
  'denied-privilege',
  await outcome(db, 'anon', null, 'select id from public.growth_tasks limit 1'),
);
{
  // Authenticated holds table grants here; RLS decides visibility. Zero rows is the
  // assertion, because a privilege-only probe cannot see the difference.
  const probe = await as(db, 'authenticated', userId, 'select id from public.growth_tasks limit 1');
  record(
    'tasks / assignments',
    'authenticated',
    'select growth_tasks returns no rows',
    0,
    probe.outcome === 'allowed' ? probe.visibleRows : probe.outcome,
  );
}

// --- 6. Analytics ---------------------------------------------------------------
// The events table is written by the server only, and purged by service_role only.
for (const role of ['anon', 'authenticated']) {
  record(
    'analytics',
    role,
    'insert site_analytics_events',
    'denied-privilege',
    await outcome(
      db,
      role,
      role === 'anon' ? null : userId,
      `insert into public.site_analytics_events (created_at) values (now())`,
    ),
  );
  record(
    'analytics',
    role,
    'purge_site_analytics()',
    'denied-privilege',
    await outcome(
      db,
      role,
      role === 'anon' ? null : userId,
      `select public.purge_site_analytics(interval '13 months')`,
    ),
  );
}
record(
  'analytics',
  'service_role',
  'purge_site_analytics()',
  'allowed',
  await outcome(
    db,
    'service_role',
    null,
    `select public.purge_site_analytics(interval '13 months')`,
  ),
);

// --- 7. Attribution --------------------------------------------------------------
// The view is security_invoker, so anon reading it is evaluated against anon's own
// privileges on enquiries (none). It must fail closed, not return rows.
record(
  'attribution',
  'anon',
  'select growth_campaign_attribution',
  'denied-privilege',
  await outcome(db, 'anon', null, 'select * from public.growth_campaign_attribution limit 1'),
);

// --- 8. Notifications -------------------------------------------------------------
record(
  'notifications',
  'anon',
  'select growth_notifications',
  'denied-privilege',
  await outcome(db, 'anon', null, 'select id from public.growth_notifications limit 1'),
);
{
  // Authenticated holds table grants here; RLS decides visibility. Zero rows is the
  // assertion, because a privilege-only probe cannot see the difference.
  const probe = await as(
    db,
    'authenticated',
    userId,
    'select id from public.growth_notifications limit 1',
  );
  record(
    'notifications',
    'authenticated',
    'select growth_notifications returns no rows',
    0,
    probe.outcome === 'allowed' ? probe.visibleRows : probe.outcome,
  );
}

// --- 9. Storage ---------------------------------------------------------------------
{
  // Supabase ships storage RLS policies that deny the browser roles; the shaped
  // database has the grants but not those policies, so a privilege-layer probe would
  // report "allowed" and say nothing about production. The question that matters is
  // whether a visitor can create an object, and with storage RLS on the answer is no.
  const probe = await as(
    db,
    'anon',
    null,
    `insert into storage.objects (bucket_id, name) values ('x','y')`,
  );
  record(
    'storage',
    'anon',
    'insert storage.objects (RLS)',
    'denied-rls',
    probe.outcome === 'allowed' ? 'allowed - no storage RLS in shaped db' : probe.outcome,
  );
}
record(
  'storage',
  'service_role',
  'insert storage.objects',
  'allowed',
  await outcome(
    db,
    'service_role',
    null,
    `insert into storage.objects (bucket_id, name) values ('x','y')`,
  ),
);

// --- 10. Administrative operations ---------------------------------------------------
record(
  'admin',
  'anon',
  'growth_import_prospects()',
  // Revoked from PUBLIC at the privilege layer, so anon never reaches the function
  // body's own `not authorized` guard. Both are failures; this one is cheaper.
  'denied-privilege',
  await outcome(db, 'anon', null, `select public.growth_import_prospects('[{"name":"x"}]'::jsonb)`),
);
record(
  'admin',
  'authenticated',
  'growth_delete_prospect()',
  'denied-function',
  await outcome(
    db,
    'authenticated',
    userId,
    `select public.growth_delete_prospect('aaaaaaaa-0000-0000-0000-000000000001')`,
  ),
);

// --- TRUNCATE, the privilege RLS does not filter --------------------------------------
for (const role of ['anon', 'authenticated']) {
  record(
    'destructive DDL',
    role,
    'truncate growth_prospects',
    'denied-privilege',
    await outcome(db, role, role === 'anon' ? null : userId, 'truncate public.growth_prospects'),
  );
}

const failed = results.filter((r) => !r.ok);
const byWorkflow = {};
for (const r of results) {
  byWorkflow[r.workflow] = byWorkflow[r.workflow] ?? { checks: 0, failed: 0 };
  byWorkflow[r.workflow].checks += 1;
  if (!r.ok) byWorkflow[r.workflow].failed += 1;
}

console.log(
  JSON.stringify(
    {
      ok: failed.length === 0,
      total: results.length,
      passed: results.length - failed.length,
      byWorkflow,
      failures: failed,
    },
    null,
    2,
  ),
);
process.exit(failed.length === 0 ? 0 : 1);
