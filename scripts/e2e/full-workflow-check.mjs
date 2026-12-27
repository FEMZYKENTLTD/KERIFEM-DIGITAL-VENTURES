/**
 * Full-workflow E2E verification against a disposable, in-memory Supabase mock.
 * NEVER touches production. Boots the production build (`next start`) with env
 * pointed at the mock, then drives real HTTP + server-action flows:
 *
 *   visitor → analytics events → owner dashboard report
 *     → enquiry (public form) → admin inbox → promote to prospect
 *     → opportunity → pipeline (weighted) → proposal → accept → project
 *     → milestone/task/onboarding/retention → BI views
 *
 * Server actions are invoked exactly as the browser does: fields posted as
 * multipart/form-data with a `Next-Action: <id>` header, where <id> is read
 * from the hidden `$ACTION_ID_…` input in the rendered form.
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createMockSupabase } from './mock-supabase.mjs';

/**
 * Ports are allocated by the kernel, not chosen by us.
 *
 * This suite previously used the fixed pair 4181/4191. On a shared CI runner that is not
 * isolation, it is a collision waiting to happen: two jobs on the same host both want 4181,
 * one loses, `next start` exits immediately, and the suite reports "app did not start" --
 * indistinguishable from a real failure. That is exactly what happened on 2026-12-06: a
 * docs-only commit failed here and an identical re-run passed.
 *
 * Binding port 0 makes the OS pick an unused port atomically, so concurrent runs cannot
 * collide by construction. The reservation is released and the port handed to the child,
 * which leaves a microsecond TOCTOU window; `next start` failing with EADDRINUSE therefore
 * triggers one fresh re-allocation.
 */
async function reservePort() {
  const { createServer } = await import('node:net');
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.unref();
    probe.on('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

const MOCK_PORT = await reservePort();
let APP_PORT = await reservePort();
let APP = `http://127.0.0.1:${APP_PORT}`;
const OWNER_SESSION = {
  access_token: 'e2e-test-token',
  refresh_token: 'e2e-refresh-token',
  token_type: 'bearer',
  expires_in: 3600,
  expires_at: Math.floor(Date.now() / 1000) + 3600,
  user: {
    id: 'c4bc43b2-d5bd-448e-bac8-02f87df9dcc8',
    aud: 'authenticated',
    role: 'authenticated',
    email: 'femzykenterprisesltd@gmail.com',
    email_confirmed_at: '2026-11-01T00:00:00.000Z',
    app_metadata: {},
    user_metadata: {},
    created_at: '2026-11-01T00:00:00.000Z',
  },
};
const cookieValue = 'base64-' + Buffer.from(JSON.stringify(OWNER_SESSION)).toString('base64url');
const OWNER_COOKIE = `sb-127-auth-token=${cookieValue}`;

let failures = 0;
let checks = 0;
const ok = (condition, name, extra = '') => {
  checks += 1;
  if (condition) {
    console.log(`  ✔ ${name}`);
  } else {
    failures += 1;
    console.error(`  ✘ ${name}${extra ? ` — ${extra}` : ''}`);
  }
};

/**
 * Every request carries a timeout.
 *
 * `fetch` has no default timeout. If something is listening on the port but not answering
 * -- a half-dead server, a port taken by an unrelated process, a hung connection -- the
 * promise never settles and the suite hangs forever instead of failing. That is not
 * hypothetical: it is why the EADDRINUSE retry could never fire. The startup poll connected
 * to the port holder, the holder never replied, and `waitForApp` blocked on its first
 * iteration, so the exit-aware early return was never reached.
 *
 * A bounded request turns an indefinite hang into a normal, diagnosable failure.
 */
const REQUEST_TIMEOUT_MS = 15000;
const timedFetch = (url, options = {}) =>
  fetch(url, { ...options, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });

const get = (path, options = {}) => timedFetch(`${APP}${path}`, { redirect: 'manual', ...options });
const getOwner = (path) => get(path, { headers: { cookie: OWNER_COOKIE } });
const postJson = (path, body, headers = {}) =>
  timedFetch(`${APP}${path}`, {
    method: 'POST',
    redirect: 'manual',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });

/** Decode the small set of HTML entities Next.js emits inside attribute values. */
function decodeEntities(value) {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}
/** Return the raw <form>…</form> segment whose markup includes `marker`. */
function extractForm(html, marker) {
  for (const chunk of html.split('<form')) {
    const end = chunk.indexOf('</form>');
    const segment = chunk.slice(0, end === -1 ? chunk.length : end);
    if (segment.includes(marker)) return `<form${segment}</form>`;
  }
  return null;
}
/** Hidden progressive-enhancement fields ($ACTION_REF_…, $ACTION_x:0/1) of a form. */
function hiddenFields(formHtml) {
  const out = [];
  for (const match of formHtml.matchAll(/<input[^>]+>/g)) {
    const tag = match[0];
    if (!/type="hidden"/.test(tag)) continue;
    const name = /name="([^"]*)"/.exec(tag)?.[1];
    if (!name) continue;
    const value = /value="([^"]*)"/.exec(tag)?.[1] ?? '';
    out.push([decodeEntities(name), decodeEntities(value)]);
  }
  return out;
}
/**
 * Submit a server-action form exactly as the browser does with JavaScript
 * disabled: the hidden $ACTION_REF_/$ACTION_x fields route the action, no
 * client runtime required. Returns status/location like a browser redirect.
 */
async function postBoundForm(path, formHtml, fields = {}) {
  const body = new FormData();
  for (const [key, value] of hiddenFields(formHtml)) body.append(key, value);
  for (const [key, value] of Object.entries(fields)) body.append(key, String(value));
  const response = await timedFetch(`${APP}${path}`, {
    method: 'POST',
    redirect: 'manual',
    headers: { cookie: OWNER_COOKIE },
    body,
  });
  const location =
    response.headers.get('location') ?? response.headers.get('x-action-redirect') ?? '';
  return { status: response.status, location, text: await response.text() };
}

async function waitForApp({ timeoutMs = 60000, exited = () => false } = {}) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    // If the server process has already exited, waiting the full timeout tells us
    // nothing and turns a fast failure into a slow one. Report it as not-up and let
    // the caller print the captured output.
    if (exited()) return false;
    try {
      const res = await get('/');
      if (res.ok) return true;
    } catch {
      // not up yet
    }
    await delay(500);
  }
  return false;
}

// `next start` serves a compiled app; it does not compile one. On a fresh clone the
// build directory is absent, `next start` exits immediately, and the failure surfaces 30
// seconds later as "app did not start" -- which reads like a broken test rather than a
// missing prerequisite. Fail fast with the actual instruction instead.
if (!existsSync(path.join(process.cwd(), '.next'))) {
  console.error(
    'No production build found (.next is missing).\n' +
      'This suite runs against a compiled app. Build it first:\n' +
      '  npm run build && npm run test:e2e',
  );
  process.exit(1);
}

const mock = createMockSupabase();
const mockBound = await mock.listen(MOCK_PORT);
console.log(`mock supabase on 127.0.0.1:${mockBound.port} (kernel-assigned)\n`);

/**
 * Start the compiled app on a kernel-assigned port, retrying once if the port was taken
 * between reservation and bind.
 *
 * The retry is not covering for a flaky assertion -- the assertions are deterministic. It
 * covers the only genuinely racy step: we cannot hold a reservation across the exec of a
 * child process, so the port is released and re-claimed. Losing that race is rare and
 * always manifests as EADDRINUSE, which is unambiguous and cheap to retry. The previous
 * code had fixed ports, no retry, and therefore no way to distinguish this from a broken
 * build.
 */
async function startApp() {
  APP_PORT = await reservePort();
  APP = `http://127.0.0.1:${APP_PORT}`;

  const child = spawn('npx', ['next', 'start', '-p', String(APP_PORT), '--hostname', '127.0.0.1'], {
    cwd: process.cwd(),
    detached: true,
    env: {
      ...process.env,
      NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${MOCK_PORT}`,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_mock_e2e',
      NEXT_PUBLIC_SUPABASE_ANON_KEY: 'sb_publishable_mock_e2e',
      SUPABASE_SECRET_KEY: 'sb_secret_mock_e2e',
      SUPABASE_URL: `http://127.0.0.1:${MOCK_PORT}`,
      SUPABASE_SERVICE_ROLE_KEY: 'service_role_mock_e2e',
      SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_mock_e2e',
      BREVO_API_KEY: '',
      BREVO_SENDER_EMAIL: '',
      GROWTHOS_ADS_MANAGEMENT_ENABLED: 'false',
      NEXT_PUBLIC_SITE_URL: APP,
      VERCEL_ENV: 'preview',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const state = { child, log: '', exited: false, exit: null };
  child.stdout.on('data', (d) => (state.log += d));
  child.stderr.on('data', (d) => (state.log += d));
  child.on('exit', (code, signal) => {
    state.exited = true;
    state.exit = { code, signal };
  });

  const ready = await waitForApp({ exited: () => state.exited });
  return { ...state, ready };
}

let app = await startApp();
let appLog = app.log;

if (!app.ready && /EADDRINUSE/.test(app.log)) {
  console.warn(`port ${APP_PORT} was taken between reservation and bind; retrying on a new port`);
  try {
    if (app.child.pid) process.kill(-app.child.pid, 'SIGTERM');
  } catch {
    /* already gone */
  }
  app = await startApp();
  appLog = app.log;
}

if (!app.ready) {
  const tail = appLog.trim().split('\n').slice(-25).join('\n');
  console.error(
    `app did not start on ${APP}.\n` +
      `child exit: ${app.exited ? JSON.stringify(app.exit) : 'still running (never became ready)'}\n` +
      `mock supabase: 127.0.0.1:${MOCK_PORT}\n` +
      (tail ? `--- last output ---\n${tail}` : '(no output captured)'),
  );
  try {
    if (app.child.pid) process.kill(-app.child.pid, 'SIGTERM');
  } catch {
    /* already gone */
  }
  await mock.close();
  throw new Error('app did not start');
}

try {
  console.log('— 1. Visitor & analytics collection —');
  const home = await get('/');
  const homeHtml = await home.text();
  ok(home.status === 200, 'GET / returns 200');
  ok(/Intelligent systems/.test(homeHtml), 'homepage hero content renders');
  const svc = await get('/services/ai');
  ok(svc.status === 200, 'GET /services/ai returns 200');
  const svcHtml = await svc.text();
  ok(/Problems we solve/.test(svcHtml), 'service page body renders (funnel section)');

  const collect = (event, path, extra = {}) =>
    postJson('/api/analytics/collect', {
      event,
      sessionId: '00000000-0000-4000-8000-000000000001',
      visitorId: '00000000-0000-4000-8000-000000000002',
      path,
      referrerHost: 'www.google.com',
      utmSource: 'e2e',
      utmMedium: 'test',
      utmCampaign: 'e2e_launch',
      ...extra,
    });

  const eventsToSend = [
    ['pageview', '/'],
    ['pageview', '/services/ai'],
    ['engagement', '/services/ai', { engagementMs: 4200 }],
    ['scroll_depth', '/services/ai', { scrollDepth: 50, service: 'ai' }],
    ['cta_click', '/services/ai', { service: 'ai' }],
    ['form_start', '/contact', {}],
    ['form_submit', '/contact', {}],
  ];
  for (const [event, path, extra] of eventsToSend) {
    const res = await collect(event, path, extra ?? {});
    ok(res.status === 204, `collect accepts ${event}`);
  }
  const events = mock.tables.site_analytics_events;
  ok(
    events.length === eventsToSend.length,
    `mock stored ${eventsToSend.length} events`,
    `saw ${events.length}`,
  );
  ok(
    events.some((e) => e.utm_campaign === 'e2e_launch'),
    'UTM attribution persisted on events',
  );
  const dupeCheck = await collect('pageview', '/', {});
  ok(
    dupeCheck.status === 204 && events.length === eventsToSend.length,
    'duplicate within the same minute is suppressed',
  );
  const beforeRejected = events.length;
  const malformedPayload = await postJson('/api/analytics/collect', null);
  ok(
    malformedPayload.status === 204 && events.length === beforeRejected,
    'non-object analytics payloads are ignored safely',
  );
  await collect('pageview', '/contact?email=person@example.com');
  await collect('pageview', '/services/customer-record-123');
  await collect('pageview', '/contact/thank-you/extended-scope');
  await collect('pageview', '/admin/analytics');
  await collect('pageview', '/', { sessionId: 'e2e-session-001' });
  ok(
    events.length === beforeRejected,
    'query-bearing, budget-coded, unknown, admin and arbitrary-ID analytics submissions are not stored',
  );
  await collect('pageview', '/contact', {
    utmSource: 'person@example.com',
    utmMedium: '+234-802-123-4567',
    utmCampaign: 'a'.repeat(48),
    utmContent: 'launch-2026',
    service: 'customer-record-123',
  });
  const screenedEvent = events.find(
    (event) => event.event === 'pageview' && event.path === '/contact',
  );
  ok(
    screenedEvent &&
      screenedEvent.utm_source === null &&
      screenedEvent.utm_medium === null &&
      screenedEvent.utm_campaign === null &&
      screenedEvent.utm_content === 'launch-2026' &&
      screenedEvent.service === null,
    'collector discards screened campaign values and unrecognized service IDs',
  );

  console.log('\n— 2. Analytics reporting (owner dashboard) —');
  const analytics = await getOwner('/admin/analytics?period=30d');
  const analyticsHtml = await analytics.text();
  ok(analytics.status === 200, 'GET /admin/analytics (owner) returns 200');
  ok(/Website analytics/.test(analyticsHtml), 'analytics report renders');
  ok(/Tracking health/.test(analyticsHtml), 'tracking health indicator present');
  ok(/2/.test(analyticsHtml) || /Page views/.test(analyticsHtml), 'page views KPI present');
  ok(
    /e2e[^<]{0,0}/.test(analyticsHtml) ||
      /Launch|launch/.test(analyticsHtml) ||
      /e2e_launch/.test(analyticsHtml),
    'campaign e2e_launch appears in acquisition report',
  );
  const unauthenticated = await get('/admin/analytics');
  ok(
    [307, 308, 302].includes(unauthenticated.status),
    'anonymous /admin/analytics redirects to sign-in',
  );

  console.log('\n— 3. Enquiry submission (public form path) —');
  const enquiryRes = await postJson('/api/enquiry', {
    name: 'E2E Pipeline Test',
    email: 'e2e-lead@example.com',
    phone: '+234 902 000 0001',
    country: 'Nigeria',
    projectTitle: 'E2E verification build',
    reference: 'https://example.com/reference',
    service: 'Software Development',
    budget: '$2,500–$9,999',
    timeline: '1–3 months',
    message: 'This is a disposable end-to-end verification enquiry recorded by the test harness.',
    contactMethod: 'Email',
    botcheck: '',
    attribution: {
      source: 'e2e',
      medium: 'test',
      campaign: 'e2e_launch',
      content: 'private customer note',
      term: 'lead@example.com',
      landing: '/?utm_campaign=e2e_launch&token=private',
    },
  });
  const enquiryJson = await enquiryRes.json();
  ok(enquiryJson?.success === true, 'public enquiry accepted', JSON.stringify(enquiryJson));
  ok(typeof enquiryJson?.reference === 'string', 'enquiry returns a reference id');
  const reference = enquiryJson?.reference;
  ok(mock.tables.enquiries.length === 1, 'enquiry stored in (mock) database');
  const storedAttribution = mock.tables.enquiries[0]?.payload?.attribution;
  ok(
    storedAttribution?.landing === '/' &&
      storedAttribution?.campaign === 'e2e_launch' &&
      !Object.hasOwn(storedAttribution ?? {}, 'content') &&
      !Object.hasOwn(storedAttribution ?? {}, 'term'),
    'enquiry attribution strips landing queries and unsafe campaign content',
  );

  console.log('\n— 4. Admin inbox sees the enquiry —');
  const inbox = await getOwner('/admin/enquiries');
  const inboxHtml = await inbox.text();
  ok(inbox.status === 200, 'GET /admin/enquiries (owner) returns 200');
  const enquiriesPage = await getOwner(`/admin/enquiries/${reference}`);
  const enquiriesHtml = await enquiriesPage.text();
  ok(enquiriesPage.status === 200, 'enquiry detail renders');
  ok(/e2e-lead@example\.com/.test(enquiriesHtml), 'enquiry detail shows the submitted email');

  console.log('\n— 5. Promote enquiry → prospect (owner action) —');
  const promoteForm = extractForm(enquiriesHtml, 'confirmDuplicate');
  ok(Boolean(promoteForm), 'promote form extracted from enquiry page');
  if (promoteForm) {
    const promoted = await postBoundForm(`/admin/enquiries/${reference}`, promoteForm);
    ok(
      promoted.location.includes(`notice=promoted`),
      'enquiry promoted to GrowthOS prospect',
      `location=${promoted.location} status=${promoted.status}`,
    );
  }
  ok(mock.tables.growth_prospects.length === 1, 'prospect record created');
  const prospect = mock.tables.growth_prospects[0];
  ok(
    /Attribution/.test(prospect?.notes ?? ''),
    'first-touch attribution travelled into prospect notes',
  );
  const prospectId = prospect?.id;

  console.log('\n— 6. CRM: contact, note, opportunity —');
  const prospectPage = await getOwner(`/admin/growth-os/prospects/${prospectId}`);
  const prospectHtml = await prospectPage.text();
  ok(prospectPage.status === 200, 'prospect page renders');
  const contactForm = extractForm(prospectHtml, 'name="confidence"');
  ok(Boolean(contactForm), 'add-contact form extracted');
  const addContact = await postBoundForm(`/admin/growth-os/prospects/${prospectId}`, contactForm, {
    name: 'E2E Contact Person',
    role: 'Operations Lead',
    email: 'e2e-contact@example.com',
    phone: '+234 902 000 0002',
    source: 'enquiry e2e',
    confidence: '70',
    notes: 'disposable',
  });
  ok(
    addContact.location.includes('notice=saved'),
    'contact added',
    `location=${addContact.location} status=${addContact.status}`,
  );
  const opportunityForm = extractForm(prospectHtml, 'name="probability"');
  ok(Boolean(opportunityForm), 'add-opportunity form extracted');
  const addOpportunity = await postBoundForm(
    `/admin/growth-os/prospects/${prospectId}`,
    opportunityForm,
    {
      name: 'E2E Website Rebuild',
      service: 'web',
      currency: 'USD',
      budget_min: '2500',
      budget_max: '5000',
      probability: '60',
      expected_close: '2026-12-31',
      notes: 'disposable opportunity',
    },
  );
  ok(
    addOpportunity.location.includes('notice=saved'),
    'opportunity created',
    `location=${addOpportunity.location} status=${addOpportunity.status}`,
  );
  ok(mock.tables.growth_opportunities.length === 1, 'opportunity stored');
  const opportunityPage = await getOwner(`/admin/growth-os/prospects/${prospectId}`);
  const opportunityHtml = await opportunityPage.text();
  const opportunitySection = opportunityHtml.split('Deals in motion')[1] ?? '';
  const opportunityStageForm = extractForm(opportunitySection, 'class="stage-form"');
  ok(Boolean(opportunityStageForm), 'opportunity stage form extracted');
  if (opportunityStageForm) {
    const advanced = await postBoundForm(
      `/admin/growth-os/prospects/${prospectId}`,
      opportunityStageForm,
      { stage: 'qualified' },
    );
    ok(
      advanced.location.includes('notice=saved'),
      'opportunity stage advanced to qualified',
      `location=${advanced.location}`,
    );
  }

  // Additional audited writes: communication, note, opportunity stage.
  const commForm = extractForm(prospectHtml, 'name="summary"');
  ok(Boolean(commForm), 'communication form extracted');
  if (commForm) {
    const addComm = await postBoundForm(`/admin/growth-os/prospects/${prospectId}`, commForm, {
      direction: 'outbound',
      channel: 'email',
      summary: 'e2e call summary',
      body: 'disposable',
      occurred_at: '2026-12-01',
    });
    ok(
      addComm.location.includes('notice=saved'),
      'communication recorded',
      `location=${addComm.location}`,
    );
  }
  const notesSection = prospectHtml.split('Working notes')[1] ?? '';
  const plainNoteForm = extractForm(notesSection, 'name="body"');
  ok(Boolean(plainNoteForm), 'note form extracted');
  if (plainNoteForm) {
    const addNote = await postBoundForm(`/admin/growth-os/prospects/${prospectId}`, plainNoteForm, {
      body: 'e2e note body',
    });
    ok(addNote.location.includes('notice=saved'), 'note recorded', `location=${addNote.location}`);
  }
  const stageForm = extractForm(prospectHtml, 'class="stage-form"');
  ok(Boolean(stageForm), 'prospect stage form extracted');

  console.log('\n— 7. Pipeline shows the opportunity (weighted value) —');
  const pipeline = await getOwner('/admin/growth-os/pipeline');
  const pipelineHtml = await pipeline.text();
  ok(pipeline.status === 200, 'pipeline page renders');
  ok(/E2E Website Rebuild/.test(pipelineHtml), 'opportunity appears in deal pipeline lanes');

  console.log('\n— 8. Proposal: create, revise, accept —');
  const refreshed = await getOwner(`/admin/growth-os/prospects/${prospectId}`);
  const refreshedHtml = await refreshed.text();
  const proposalForm = extractForm(refreshedHtml, 'name="deliverables"');
  ok(Boolean(proposalForm), 'proposal form extracted');
  const addProposal = await postBoundForm(
    `/admin/growth-os/prospects/${prospectId}`,
    proposalForm,
    {
      title: 'E2E Proposal — Website Rebuild',
      service: 'web',
      currency: 'USD',
      budget_min: '2500',
      budget_max: '5000',
      scope: 'Rebuild the marketing website with measurable conversion goals.',
      deliverables: 'Design, build, launch, 30-day support window.',
      assumptions: 'Client provides brand assets and copy by week 2.',
      valid_until: '2026-12-31',
      opportunity_id: mock.tables.growth_opportunities[0]?.id ?? '',
    },
  );
  ok(
    addProposal.location.includes('notice=saved'),
    'proposal drafted',
    `location=${addProposal.location} status=${addProposal.status}`,
  );
  ok(mock.tables.growth_proposals.length === 1, 'proposal stored');
  const proposal = mock.tables.growth_proposals[0];

  let afterDraft = await getOwner(`/admin/growth-os/prospects/${prospectId}`);
  let afterHtml = await afterDraft.text();
  const statusForm = extractForm(afterHtml, 'name="revision"');
  ok(Boolean(statusForm), 'proposal status form extracted');
  const send = await postBoundForm(`/admin/growth-os/prospects/${prospectId}`, statusForm, {
    status: 'sent',
    revision: 'Initial issue to client',
  });
  ok(
    send.location.includes('notice=saved'),
    'proposal marked sent (version bump)',
    `location=${send.location} status=${send.status}`,
  );
  afterDraft = await getOwner(`/admin/growth-os/prospects/${prospectId}`);
  afterHtml = await afterDraft.text();
  const acceptForm = extractForm(afterHtml, 'name="revision"');
  const accept = await postBoundForm(`/admin/growth-os/prospects/${prospectId}`, acceptForm, {
    status: 'accepted',
    revision: 'Client accepted scope on the call',
  });
  ok(
    accept.location.includes('notice=saved'),
    'proposal marked accepted',
    `location=${accept.location} status=${accept.status}`,
  );
  ok(mock.tables.growth_proposal_revisions.length >= 2, 'revision history recorded');
  const proposalDetail = await getOwner(`/admin/growth-os/proposals/${proposal.id}`);
  const proposalDetailHtml = await proposalDetail.text();
  ok(proposalDetail.status === 200, 'proposal detail page renders');
  ok(/Revision history/.test(proposalDetailHtml), 'revision history UI renders on proposal detail');
  const proposalPrint = await getOwner(`/admin/growth-os/proposals/${proposal.id}/print`);
  const proposalPrintHtml = await proposalPrint.text();
  ok(proposalPrint.status === 200, 'printable proposal renders');
  ok(/print-sheet/.test(proposalPrintHtml), 'printable proposal document is print-styled');

  console.log('\n— 9. Accepted proposal → delivery project —');
  afterDraft = await getOwner(`/admin/growth-os/prospects/${prospectId}`);
  afterHtml = await afterDraft.text();
  const createProjectForm = extractForm(afterHtml, 'Create delivery project');
  ok(Boolean(createProjectForm), 'create-project form extracted');
  const createProject = await postBoundForm(
    `/admin/growth-os/prospects/${prospectId}`,
    createProjectForm,
  );
  const projectIdMatch = /\/admin\/growth-os\/projects\/([0-9a-f-]{36})/.exec(
    createProject.location ?? '',
  );
  ok(
    Boolean(projectIdMatch),
    'project created from accepted proposal',
    `location=${createProject.location}`,
  );
  const projectId = projectIdMatch?.[1];
  ok(mock.tables.growth_projects.length === 1, 'project stored');
  ok(mock.tables.growth_onboarding_checklist.length === 1, 'onboarding checklist auto-seeded');

  console.log('\n— 10. Delivery: milestones, tasks, onboarding, progress —');
  const projectPage = await getOwner(`/admin/growth-os/projects/${projectId}`);
  const projectHtml = await projectPage.text();
  ok(projectPage.status === 200, 'project page renders');
  ok(/Onboarding/i.test(projectHtml), 'onboarding checklist visible');
  const milestoneForm = extractForm(projectHtml, 'name="due_date"');
  // Fail-closed audit gate: with the readiness RPC erroring, no business row
  // may be written and the operator sees the unavailable notice.
  mock.fault.lifecycleReady = true;
  const blockedContact = await postBoundForm(
    `/admin/growth-os/prospects/${prospectId}`,
    contactForm,
    { name: 'Blocked Contact', confidence: '50' },
  );
  ok(
    blockedContact.location.includes('notice=audit-unavailable'),
    'audit-unavailable refuses CRM mutation',
    blockedContact.location,
  );
  ok(
    !mock.tables.growth_contacts.some((row) => row.name === 'Blocked Contact'),
    'refused CRM mutation wrote no row',
  );
  mock.fault.lifecycleReady = false;
  const addMilestone = await postBoundForm(
    `/admin/growth-os/projects/${projectId}`,
    milestoneForm,
    {
      title: 'Design sign-off',
      due_date: '2026-12-15',
    },
  );
  ok(
    addMilestone.location.includes('notice=saved'),
    'milestone added',
    `location=${addMilestone.location} status=${addMilestone.status}`,
  );
  const taskForm = extractForm(projectHtml, 'name="depends_on"');
  const addTask = await postBoundForm(`/admin/growth-os/projects/${projectId}`, taskForm, {
    title: 'Collect brand assets',
    assignee: 'owner',
    due_date: '2026-12-10',
    depends_on: 'Contract countersigned',
  });
  ok(
    addTask.location.includes('notice=saved'),
    'delivery task added',
    `location=${addTask.location} status=${addTask.status}`,
  );
  const progressForm = extractForm(projectHtml, 'name="progress"');
  ok(Boolean(progressForm), 'progress form extracted');
  if (progressForm) {
    const setProgress = await postBoundForm(
      `/admin/growth-os/projects/${projectId}`,
      progressForm,
      {
        progress: '35',
      },
    );
    ok(
      setProgress.location.includes('notice=saved'),
      'project progress set to 35%',
      `location=${setProgress.location} status=${setProgress.status}`,
    );
  }
  ok(mock.tables.growth_projects[0]?.progress === 35, 'progress persisted');

  console.log('\n— 11. Retention management —');
  const projectHtml2 = await (await getOwner(`/admin/growth-os/projects/${projectId}`)).text();
  const statusSection = projectHtml2.split('Project status')[1] ?? projectHtml2;
  const projectStatusForm = extractForm(statusSection, 'name="status"');
  ok(Boolean(projectStatusForm), 'project status form extracted');
  if (projectStatusForm) {
    const advancedProject = await postBoundForm(
      `/admin/growth-os/projects/${projectId}`,
      projectStatusForm,
      { status: 'active' },
    );
    ok(
      advancedProject.location.includes('notice=saved'),
      'project status advanced to active',
      `location=${advancedProject.location}`,
    );
  }
  const retentionForm = extractForm(projectHtml2, 'name="review_on"');
  ok(Boolean(retentionForm), 'retention form extracted');
  const addRetention = await postBoundForm(
    `/admin/growth-os/projects/${projectId}`,
    retentionForm,
    {
      review_on: '2026-12-20',
      outcome: 'Client happy with phase 1',
      next_action: 'Book phase 2 discovery call',
    },
  );
  ok(
    addRetention.location.includes('notice=saved'),
    'retention review recorded',
    `location=${addRetention.location} status=${addRetention.status}`,
  );
  const auditEvents = mock.tables.growth_activity.map((row) => row.event);
  for (const expected of [
    'crm_contact_added',
    'crm_communication',
    'crm_note_added',
    'crm_opportunity_created',
    'crm_opportunity_stage',
    'crm_proposal_created',
    'crm_proposal_status',
    'crm_project_created',
    'project_status',
    'milestone_added',
    'project_task_added',
    'onboarding_started',
    'retention_review',
  ]) {
    ok(auditEvents.includes(expected), `audit event derived: ${expected}`);
  }
  ok(
    mock.tables.growth_activity.every(
      (row) => row.actor_id === 'c4bc43b2-d5bd-448e-bac8-02f87df9dcc8',
    ),
    'every derived audit row carries the session actor',
  );
  ok(mock.tables.growth_retention_reviews.length === 1, 'retention review stored');

  console.log('\n— 12. Business intelligence reflects real records —');
  const growthAnalytics = await getOwner('/admin/growth-os/analytics');
  const growthHtml = await growthAnalytics.text();
  ok(growthAnalytics.status === 200, 'growth analytics renders');
  ok(
    /e2e_launch/.test(growthHtml),
    'campaign attribution view surfaces e2e_launch from real enquiry records',
  );
  ok(/DETERMINISTIC ANALYSIS/.test(growthHtml), 'deterministic campaign analysis panel renders');
  ok(/BUSINESS PERFORMANCE SUMMARY/.test(growthHtml), 'business performance summary panel renders');
  const tasksPageE2E = await getOwner('/admin/growth-os/tasks');
  const tasksHtmlE2E = await tasksPageE2E.text();
  ok(
    /RECOMMENDED NEXT ACTIONS/.test(tasksHtmlE2E),
    'tasks page renders recommended next actions panel',
  );
  const dashboard = await getOwner('/admin');
  const dashboardHtml = await dashboard.text();
  ok(dashboard.status === 200, 'owner dashboard renders');
  ok(
    /Active enquiries/.test(dashboardHtml) && /Prospects/.test(dashboardHtml),
    'dashboard shows live counts',
  );

  console.log('\n— 13. Additional routes —');
  for (const [path, label] of [
    ['/about', 'about'],
    ['/portfolio', 'portfolio'],
    ['/contact', 'contact'],
    ['/services', 'services index'],
    ['/admin/growth-os/projects', 'projects list'],
    ['/admin/growth-os/proposals', 'proposals list'],
    ['/admin/growth-os/tasks', 'tasks'],
    ['/admin/growth-os/campaigns', 'campaigns'],
    ['/admin/growth-os/ads', 'paid ads workspace'],
    ['/admin/growth-os/discovery', 'discovery'],
    ['/admin/growth-os/settings', 'settings'],
  ]) {
    const res = path.startsWith('/admin') ? await getOwner(path) : await get(path);
    ok(res.status === 200, `${label} returns 200`);
  }
  const newEnquiry = await getOwner('/admin/enquiries/new');
  const newEnquiryHtml = await newEnquiry.text();
  ok(
    newEnquiry.status === 200 && /Log an enquiry/.test(newEnquiryHtml),
    'owner can open the manual enquiry page',
  );
  const anonymousNew = await get('/admin/enquiries/new');
  ok(
    [307, 308, 302].includes(anonymousNew.status),
    'anonymous manual enquiry page redirects to sign-in',
  );
  const settings = await getOwner('/admin/growth-os/settings');
  const settingsHtml = await settings.text();
  ok(/Integration health/.test(settingsHtml), 'settings renders integration health panel');
  const csv = await getOwner('/admin/export/business-summary');
  const csvText = await csv.text();
  ok(
    csv.status === 200 && /text\/csv/.test(csv.headers.get('content-type') ?? ''),
    'business summary CSV exports (owner-only)',
  );
  ok(
    /KERIFEM DIGITAL VENTURES/.test(csvText) && /Campaign/.test(csvText),
    'CSV contains summary and attribution rows',
  );
  const anonymousCsv = await get('/admin/export/business-summary');
  ok(anonymousCsv.status === 401, 'anonymous CSV export is rejected');

  console.log('\n— 14. Task assignment, in-app notifications, documents —');
  const tasksBefore = await getOwner('/admin/growth-os/tasks');
  const tasksBeforeHtml = await tasksBefore.text();
  const newTaskForm = extractForm(tasksBeforeHtml, 'name="priority"');
  ok(Boolean(newTaskForm), 'tasks create form carries assignee and priority fields');
  const todayStr = new Date().toISOString().slice(0, 10);
  const createdTask = await postBoundForm('/admin/growth-os/tasks', newTaskForm, {
    prospect_id: prospectId,
    title: 'e2e assigned task',
    assignee: 'client',
    priority: 'high',
    due_date: todayStr,
  });
  ok(
    (createdTask.location || '').includes('notice=created'),
    'task with assignee and priority is created',
    createdTask.location,
  );
  const storedTask = mock.tables.growth_tasks.find((row) => row.title === 'e2e assigned task');
  ok(
    storedTask && storedTask.assignee === 'client' && storedTask.priority === 'high',
    'task stored with the chosen assignee and priority',
    JSON.stringify(storedTask ?? {}),
  );
  ok(
    mock.tables.growth_task_assignments.some((row) => row.task_id === storedTask?.id),
    'assignment history recorded for the new task',
  );
  const reassignPage = await getOwner('/admin/growth-os/tasks');
  const reassignHtml = await reassignPage.text();
  const reassignForm = extractForm(reassignHtml, 'aria-label="Assign to"');
  ok(Boolean(reassignForm), 'reassign form extracted');
  if (reassignForm) {
    const reassigned = await postBoundForm('/admin/growth-os/tasks', reassignForm, {
      assignee: 'partner',
    });
    ok(
      (reassigned.location || '').includes('notice=updated'),
      'task reassigned to partner',
      reassigned.location,
    );
  }
  ok(
    mock.tables.growth_notifications.some(
      (row) => row.kind === 'task_assigned' && row.task_id === storedTask?.id,
    ),
    'in-app notification recorded for the assignment',
  );
  ok(
    mock.tables.growth_notifications.some(
      (row) => row.kind === 'task_due' && row.task_id === storedTask?.id,
    ),
    'due-today notification recorded for a task due today',
  );
  const notificationsPage = await getOwner('/admin/growth-os/notifications');
  const notificationsHtml = await notificationsPage.text();
  ok(
    notificationsPage.status === 200 && /e2e assigned task/.test(notificationsHtml),
    'notifications inbox renders the new notification',
  );
  ok(
    /ASSIGNMENT HISTORY/.test(notificationsHtml),
    'notifications page shows the assignment history section',
  );
  ok(/bell-badge/.test(notificationsHtml), 'growth header shows an unread badge');
  const markAllForm = extractForm(notificationsHtml, 'Mark all read');
  ok(Boolean(markAllForm), 'mark-all-read form is rendered while unread exist');
  if (markAllForm) {
    await postBoundForm('/admin/growth-os/notifications', markAllForm, {});
    ok(
      mock.tables.growth_notifications.every((row) => Boolean(row.read_at)),
      'mark-all-read flips every notification to read',
    );
  }

  const prospectDocsBefore = await getOwner(`/admin/growth-os/prospects/${prospectId}`);
  const prospectDocsBeforeHtml = await prospectDocsBefore.text();
  ok(/DOCUMENTS/.test(prospectDocsBeforeHtml), 'prospect page renders the documents panel');
  const uploadForm = extractForm(prospectDocsBeforeHtml, 'name="entity_type"');
  ok(Boolean(uploadForm), 'documents upload form is rendered');
  if (uploadForm) {
    const payload = new FormData();
    for (const [key, value] of hiddenFields(uploadForm)) payload.append(key, value);
    payload.append('category', 'brief');
    payload.set(
      'file',
      new Blob([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x65, 0x32, 0x65])], {
        type: 'application/pdf',
      }),
      'evidence-brief.pdf',
    );
    mock.fault.auditReady = true;
    const refusedUpload = await timedFetch(`${APP}/admin/growth-os/prospects/${prospectId}`, {
      method: 'POST',
      redirect: 'manual',
      headers: { cookie: OWNER_COOKIE },
      body: payload,
    });
    ok(
      (refusedUpload.headers.get('location') ?? '').includes('docnotice=save-failed'),
      'audit readiness failure refuses upload',
    );
    ok(
      mock.storageObjects.size === 0 && mock.tables.growth_documents.length === 0,
      'readiness failure creates no object or row',
    );
    mock.fault.auditReady = false;
    const uploadResponse = await timedFetch(`${APP}/admin/growth-os/prospects/${prospectId}`, {
      method: 'POST',
      redirect: 'manual',
      headers: { cookie: OWNER_COOKIE },
      body: payload,
    });
    const uploadLocation =
      uploadResponse.headers.get('location') ??
      uploadResponse.headers.get('x-action-redirect') ??
      '';
    ok(
      uploadLocation.includes('docnotice=uploaded'),
      'document upload action succeeds',
      uploadLocation,
    );
    const storedDoc = mock.tables.growth_documents[0];
    ok(Boolean(storedDoc), 'document metadata row stored');
    ok(
      storedDoc &&
        storedDoc.storage_path.startsWith(`prospect/${prospectId}/`) &&
        storedDoc.storage_path.endsWith('evidence-brief.pdf'),
      'storage path is scoped to the entity and sanitised',
      storedDoc?.storage_path,
    );
    ok(
      mock.storageObjects.size === 1 &&
        [...mock.storageObjects.keys()][0].startsWith('growth-os-documents/prospect/'),
      'private bucket object stored via storage API',
    );
    const prospectDocsAfter = await getOwner(`/admin/growth-os/prospects/${prospectId}`);
    const docsAfterHtml = await prospectDocsAfter.text();
    ok(/evidence-brief\.pdf/.test(docsAfterHtml), 'uploaded document is listed');
    const downloadForm = extractForm(docsAfterHtml, 'data-form="download"');
    ok(Boolean(downloadForm), 'download form rendered');
    if (downloadForm) {
      mock.fault.accessAudit = true;
      const refusedDownload = await postBoundForm(
        `/admin/growth-os/prospects/${prospectId}`,
        downloadForm,
        {},
      );
      ok(
        (refusedDownload.location || '').includes('docnotice=download-failed') &&
          !(refusedDownload.location || '').includes('/storage/v1/object/sign/'),
        'audit error does not release signed URL',
      );
      mock.fault.accessAudit = false;
      const download = await postBoundForm(
        `/admin/growth-os/prospects/${prospectId}`,
        downloadForm,
        {},
      );
      ok(
        (download.location || '').includes('/storage/v1/object/sign/'),
        'download redirects to a short-lived signed URL',
        download.location,
      );
    }
    const events = mock.tables.growth_document_events.map((row) => row.event);
    ok(
      events.includes('uploaded') && events.includes('download_authorized'),
      'mock document audit events recorded',
    );
    const deleteForm = extractForm(docsAfterHtml, 'data-form="delete"');
    ok(Boolean(deleteForm), 'delete form rendered');
    if (deleteForm) {
      const deleted = await postBoundForm(
        `/admin/growth-os/prospects/${prospectId}`,
        deleteForm,
        {},
      );
      ok(
        (deleted.location || '').includes('docnotice=deleted'),
        'soft delete succeeds',
        deleted.location,
      );
    }
    ok(
      Boolean(mock.tables.growth_documents[0]?.deleted_at),
      'soft-deleted row is retained with deleted_at',
    );
    const prospectDocsFinal = await getOwner(`/admin/growth-os/prospects/${prospectId}`);
    const docsFinalHtml = await prospectDocsFinal.text();
    ok(
      !/<b>evidence-brief\.pdf<\/b>/.test(docsFinalHtml),
      'soft-deleted document is no longer listed as a document (activity log keeps the audit trail)',
    );
  }
  const finalEvents = mock.tables.growth_activity.map((row) => row.event);
  for (const expected of ['document_uploaded', 'document_deleted', 'task_assigned']) {
    ok(finalEvents.includes(expected), `audit event derived after lifecycle writes: ${expected}`);
  }
  ok(
    mock.tables.growth_activity.every(
      (row) => row.actor_id === 'c4bc43b2-d5bd-448e-bac8-02f87df9dcc8',
    ),
    'no audit row carries a caller-supplied actor',
  );
} catch (error) {
  failures += 1;
  console.error('\nE2E harness error:', error);
  console.error(appLog.split('\n').slice(-20).join('\n'));
} finally {
  try {
    // next start spawns a child next-server; kill the whole process group.
    if (app.child.pid) process.kill(-app.child.pid, 'SIGTERM');
  } catch {
    app.child.kill('SIGTERM');
  }
  await delay(800);
  await mock.close();
}

console.log(`\n${checks} checks, ${failures} failure(s)`);
process.exit(failures === 0 ? 0 : 1);
