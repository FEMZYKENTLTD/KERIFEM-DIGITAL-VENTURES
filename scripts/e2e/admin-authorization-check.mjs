/**
 * Server-side authorization check for the admin surface.
 *
 * Boots the production build against the disposable mock Supabase and turns on
 * bearer-token enforcement, so every REST/RPC/Storage call must present the
 * owner token. Then it drives real HTTP requests as:
 *   • anonymous visitor
 *   • a session for a confirmed NON-owner user
 *   • the owner
 *
 * This proves the NEXT layer: pages and server actions refuse to run without an
 * owner session, and a non-owner session cannot reach them. It is NOT proof of
 * database RLS — that is covered by the disposable PostgreSQL drills
 * (scripts/growthos/*.sql), which run real policies. Keeping the two claims
 * separate is deliberate.
 */
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { createMockSupabase } from './mock-supabase.mjs';

const MOCK_PORT = 4192;
const APP_PORT = 4182;
const APP = `http://127.0.0.1:${APP_PORT}`;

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
// A different, confirmed user with valid credentials but no owner rights.
const NON_OWNER_SESSION = {
  ...OWNER_SESSION,
  access_token: 'non-owner-token',
  user: {
    ...OWNER_SESSION.user,
    id: '22222222-2222-4222-8222-222222222222',
    email: 'synthetic-manager@example.invalid',
  },
};
const cookie = (session) =>
  `sb-127-auth-token=base64-${Buffer.from(JSON.stringify(session)).toString('base64url')}`;
const OWNER_COOKIE = cookie(OWNER_SESSION);
const NON_OWNER_COOKIE = cookie(NON_OWNER_SESSION);

let checks = 0;
let failures = 0;
const ok = (condition, name, extra = '') => {
  checks += 1;
  if (condition) console.log(`  ✔ ${name}`);
  else {
    failures += 1;
    console.error(`  ✘ ${name}${extra ? ` — ${extra}` : ''}`);
  }
};

const get = (path, headers = {}) => fetch(`${APP}${path}`, { redirect: 'manual', headers });
const isApiRefusal = (res) => res.status === 401;
const isSignIn = (res) => {
  const location = res.headers.get('location') ?? '';
  return res.status >= 300 && res.status < 400 && location.includes('/admin/sign-in');
};

function decodeEntities(value) {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}
function extractForm(html, marker) {
  for (const chunk of html.split('<form')) {
    const end = chunk.indexOf('</form>');
    const segment = chunk.slice(0, end === -1 ? chunk.length : end);
    if (segment.includes(marker)) return `<form${segment}</form>`;
  }
  return null;
}
function hiddenFields(formHtml) {
  const out = new FormData();
  for (const match of formHtml.matchAll(/<input[^>]+>/g)) {
    const tag = match[0];
    if (!/type="hidden"/.test(tag)) continue;
    const name = /name="([^"]*)"/.exec(tag)?.[1];
    if (!name) continue;
    out.append(decodeEntities(name), decodeEntities(/value="([^"]*)"/.exec(tag)?.[1] ?? ''));
  }
  return out;
}
/** Submit a server-action form like a browser with JS disabled. */
async function submitForm(path, formHtml, fields, headers) {
  const body = hiddenFields(formHtml);
  for (const [key, value] of Object.entries(fields ?? {})) body.set(key, value);
  return fetch(`${APP}${path}`, {
    method: 'POST',
    redirect: 'manual',
    headers,
    body,
  });
}
const locationOf = (res) =>
  res.headers.get('location') ?? res.headers.get('x-action-redirect') ?? '';

const mock = createMockSupabase();
await mock.listen(MOCK_PORT);
mock.setRequireOwnerToken(true); // every backend call must carry the owner token
console.log(`mock supabase on 127.0.0.1:${MOCK_PORT} (disposable, token-enforcing)\n`);

const app = spawn('npx', ['next', 'start', '-p', String(APP_PORT), '--hostname', '127.0.0.1'], {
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
    GROWTHOS_ADS_MANAGEMENT_ENABLED: 'false',
    BREVO_API_KEY: '',
    BREVO_SENDER_EMAIL: '',
    NEXT_PUBLIC_SITE_URL: APP,
    VERCEL_ENV: 'preview',
  },
});
let appLog = '';
app.stdout.on('data', (chunk) => (appLog += chunk));
app.stderr.on('data', (chunk) => (appLog += chunk));

async function waitForApp() {
  for (let i = 0; i < 90; i += 1) {
    try {
      const res = await fetch(`${APP}/`);
      if (res.ok) return true;
    } catch {
      // not ready yet
    }
    await delay(500);
  }
  return false;
}

const ROUTES = [
  '/admin',
  '/admin/growth-os',
  '/admin/growth-os/prospects',
  '/admin/growth-os/tasks',
  '/admin/growth-os/notifications',
  '/admin/growth-os/ads',
  '/admin/growth-os/projects',
  '/admin/growth-os/pipeline',
  '/admin/analytics',
  '/admin/export/business-summary',
];

try {
  if (!(await waitForApp())) throw new Error(`app did not start:\n${appLog.slice(-2000)}`);

  console.log('\n— 1. Anonymous access to every admin surface —');
  for (const route of ROUTES) {
    const res = await get(route);
    const refused = route.startsWith('/admin/export/') ? isApiRefusal(res) : isSignIn(res);
    ok(refused, `anonymous ${route} is refused`, `${res.status} ${locationOf(res)}`);
  }

  console.log('\n— 2. Non-owner session (valid credentials, not the owner) —');
  for (const route of ROUTES) {
    const res = await get(route, { cookie: NON_OWNER_COOKIE });
    const refused = route.startsWith('/admin/export/') ? isApiRefusal(res) : isSignIn(res);
    ok(refused, `non-owner ${route} is refused`, `${res.status} ${locationOf(res)}`);
  }

  console.log('\n— 3. Owner session reaches the workspace —');
  const ownerHome = await get('/admin/growth-os', { cookie: OWNER_COOKIE });
  ok(ownerHome.status === 200, 'owner /admin/growth-os returns 200', `status ${ownerHome.status}`);
  const ownerTasks = await get('/admin/growth-os/tasks', { cookie: OWNER_COOKIE });
  const tasksHtml = await ownerTasks.text();
  ok(ownerTasks.status === 200, 'owner tasks page renders');
  const createForm = extractForm(tasksHtml, 'name="priority"');
  ok(Boolean(createForm), 'task create form is present for the owner');

  console.log('\n— 4. Server actions called WITHOUT a session store nothing —');
  if (createForm) {
    const today = new Date().toISOString().slice(0, 10);
    const fields = {
      prospect_id: 'aaaaaaaa-0000-4000-8000-000000000001',
      title: 'unauthorized task',
      assignee: 'owner',
      priority: 'normal',
      due_date: today,
    };
    const anon = await submitForm('/admin/growth-os/tasks', createForm, fields, {});
    ok(
      isSignIn(anon),
      'anonymous task submission is redirected to sign-in',
      `${anon.status} ${locationOf(anon)}`,
    );
    const anonRow = await fetch(`http://127.0.0.1:${MOCK_PORT}/__inspect/growth_tasks`, {
      headers: { authorization: 'Bearer e2e-test-token' },
    }).then((r) => r.json());
    ok(!anonRow.some((row) => row.title === 'unauthorized task'), 'anonymous write stored no task');

    const nonOwner = await submitForm('/admin/growth-os/tasks', createForm, fields, {
      cookie: NON_OWNER_COOKIE,
    });
    ok(
      isSignIn(nonOwner),
      'non-owner task submission is redirected to sign-in',
      `${nonOwner.status} ${locationOf(nonOwner)}`,
    );
    const nonOwnerRow = await fetch(`http://127.0.0.1:${MOCK_PORT}/__inspect/growth_tasks`, {
      headers: { authorization: 'Bearer e2e-test-token' },
    }).then((r) => r.json());
    ok(
      !nonOwnerRow.some((row) => row.title === 'unauthorized task'),
      'non-owner write stored no task',
    );

    // Owner path still works with the same form/fields.
    await fetch(`http://127.0.0.1:${MOCK_PORT}/rest/v1/growth_prospects`, {
      method: 'POST',
      headers: {
        authorization: 'Bearer e2e-test-token',
        'content-type': 'application/json',
        prefer: 'return=representation',
      },
      body: JSON.stringify({
        id: 'aaaaaaaa-0000-4000-8000-000000000001',
        name: 'Authorization subject',
      }),
    });
    const ownerSubmit = await submitForm('/admin/growth-os/tasks', createForm, fields, {
      cookie: OWNER_COOKIE,
    });
    ok(
      locationOf(ownerSubmit).includes('notice=created'),
      'owner submission is accepted',
      `${ownerSubmit.status} ${locationOf(ownerSubmit)}`,
    );
  }

  console.log('\n— 5. Authenticated but expired/invalid session —');
  const invalidCookie = `sb-127-auth-token=base64-${Buffer.from(
    JSON.stringify({ ...OWNER_SESSION, access_token: 'expired-token' }),
  ).toString('base64url')}`;
  const invalid = await get('/admin/growth-os', { cookie: invalidCookie });
  ok(isSignIn(invalid), 'invalid token is refused', `${invalid.status} ${locationOf(invalid)}`);

  console.log('\n— 6. Page-level session envelope only? verify auth API is exercised —');
  const signIn = await get('/admin/sign-in');
  ok(signIn.status === 200, 'sign-in page renders for anonymous visitors');
} catch (error) {
  failures += 1;
  console.error('\nAuthorization harness error:', error);
  console.error(appLog.split('\n').slice(-25).join('\n'));
} finally {
  try {
    if (app.pid) process.kill(-app.pid, 'SIGTERM');
  } catch {
    app.kill('SIGTERM');
  }
  await delay(800);
  await mock.close();
}

console.log(`\n${checks} checks, ${failures} failure(s)`);
console.log(
  'Scope: application-layer authorization only. Database RLS is proven separately by the disposable PostgreSQL drills.',
);
process.exit(failures === 0 ? 0 : 1);
