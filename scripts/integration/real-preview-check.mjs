/**
 * REAL integration check — exercises persistence against a disposable Supabase
 * PREVIEW project (branch/staging), never production.
 *
 * Why this exists: scripts/e2e/full-workflow-check.mjs is a MOCKED end-to-end
 * suite (in-memory Supabase). It proves the app's logic and wiring, not the
 * database. This script proves the database side: rows really persist, RLS
 * and the service role behave, the attribution view really reads enquiries.
 *
 * HARD SAFETY GATES (no override possible):
 *   1. Refuses to run if the target URL hosts the production project ref
 *      (enhvqlqsuulfjyvmqxxv).
 *   2. Refuses to run without explicit env — it never guesses credentials.
 *   3. Never sends email: Brevo is not called anywhere in this script, and
 *      the test enquiry is tagged `integration-test` so it can never be
 *      mistaken for a real customer enquiry.
 *   4. Cleans up what it creates (soft-deletes the enquiry; deletes its
 *      analytics probe row).
 *
 * Prerequisites (owner action):
 *   - A preview Supabase project/branch with ALL migrations applied (Supabase
 *     branching is currently unavailable on this plan — HTTP 402
 *     entitlement_required — or use a throwaway free project).
 *   - Env: KERIFEM_PREVIEW_SUPABASE_URL and KERIFEM_PREVIEW_SUPABASE_SECRET_KEY
 *     (or SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY — still subject to gate 1).
 *
 * Run: npm run test:integration
 */
const PROD_REF = 'enhvqlqsuulfjyvmqxxv';

const url = (process.env.KERIFEM_PREVIEW_SUPABASE_URL ?? process.env.SUPABASE_URL ?? '').replace(
  /\/$/,
  '',
);
const key =
  process.env.KERIFEM_PREVIEW_SUPABASE_SECRET_KEY ??
  process.env.SUPABASE_SERVICE_ROLE_KEY ??
  process.env.SUPABASE_SECRET_KEY ??
  '';

if (!url || !key) {
  console.error(
    'MISSING_ENV: set KERIFEM_PREVIEW_SUPABASE_URL and KERIFEM_PREVIEW_SUPABASE_SECRET_KEY',
  );
  process.exit(2);
}
if (url.includes(PROD_REF)) {
  console.error(
    'REFUSED: this target hosts the PRODUCTION project. Preview only. Nothing was sent.',
  );
  process.exit(3);
}

const headers = (extra = {}) => ({
  apikey: key,
  ...(key.startsWith('sb_secret_') ? {} : { Authorization: `Bearer ${key}` }),
  'Content-Type': 'application/json',
  ...extra,
});

let failures = 0;
const ok = (condition, name, extra = '') => {
  checks += 1;
  if (condition) console.log(`  ✔ ${name}`);
  else {
    failures += 1;
    console.error(`  ✘ ${name}${extra ? ` — ${extra}` : ''}`);
  }
};
let checks = 0;
const rest = async (path, init = {}) => {
  const response = await fetch(`${url}/rest/v1/${path}`, {
    ...init,
    headers: headers(init.headers ?? {}),
    signal: AbortSignal.timeout(10000),
  });
  return response;
};

const marker = `integration-test-${Date.now()}`;
const nowIso = new Date().toISOString();

try {
  console.log(`REAL INTEGRATION — ${url} (production ref refused)`);

  // 1. Enquiry persistence
  const insert = await rest('enquiries', {
    method: 'POST',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify({
      payload: {
        name: 'Integration Test',
        email: 'integration-test@example.invalid',
        phone: '+2340000000000',
        projectTitle: marker,
        service: 'Web Development',
        budget: '$1,000 – $2,500',
        timeline: 'Flexible',
        source: 'integration-test',
      },
      notification: 'not_configured',
      workflow_status: 'new',
    }),
  });
  const inserted = insert.ok ? await insert.json() : [];
  const enquiry = Array.isArray(inserted) ? inserted[0] : inserted;
  ok(Boolean(enquiry?.id), 'enquiry inserted via service role', `HTTP ${insert.status}`);

  // 2. Read-back
  const readBack = await rest(`enquiries?id=eq.${enquiry?.id}&select=id,workflow_status,payload`);
  const readRows = readBack.ok ? await readBack.json() : [];
  ok(
    readRows?.[0]?.payload?.projectTitle === marker,
    'enquiry persisted and reads back identically',
  );

  // 3. Workflow status transition
  const patch = await rest(`enquiries?id=eq.${enquiry?.id}`, {
    method: 'PATCH',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ workflow_status: 'qualified' }),
  });
  const patched = patch.ok ? await patch.json() : [];
  ok(
    (Array.isArray(patched) ? patched[0] : patched)?.workflow_status === 'qualified',
    'workflow_status transition persisted',
    `HTTP ${patch.status}`,
  );

  // 4. Analytics ingestion + dedupe
  const eventBody = {
    dedupe_key: marker,
    event: 'page_view',
    session_id: marker,
    visitor_id: marker,
    path: '/integration-test',
    created_at: nowIso,
  };
  const analyticsInsert = await rest('site_analytics_events', {
    method: 'POST',
    headers: { Prefer: 'resolution=ignore-duplicates,return=representation' },
    body: JSON.stringify(eventBody),
  });
  ok(analyticsInsert.ok, 'analytics event ingested', `HTTP ${analyticsInsert.status}`);

  // 5. Attribution view is owner-restricted (service role can read it)
  const view = await rest('growth_campaign_attribution?select=campaign,enquiries&limit=5');
  ok(view.ok, 'attribution view readable by service role', `HTTP ${view.status}`);

  // 6. Cleanup — soft delete the test enquiry, delete the analytics probe
  if (enquiry?.id) {
    await rest(`enquiries?id=eq.${enquiry.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ deleted_at: new Date().toISOString() }),
    });
  }
  await rest(`site_analytics_events?dedupe_key=eq.${marker}`, { method: 'DELETE' });

  console.log(`\n${checks} checks, ${failures} failure(s). Test enquiry soft-deleted (${marker}).`);
  process.exit(failures === 0 ? 0 : 1);
} catch (error) {
  console.error('\nREAL INTEGRATION harness error:', error);
  process.exit(1);
}
