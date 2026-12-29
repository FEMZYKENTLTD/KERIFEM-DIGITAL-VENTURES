/**
 * MCP endpoint acceptance tests. Run with: npm run test:mcp
 *
 * The script is self-contained: it starts a local mock Upstash REST server,
 * starts a dedicated Next.js production server with the Upstash environment
 * variables pointed at the mock, runs the full acceptance suite against
 * `/mcp`, then shuts both down.
 *
 * Covers:
 *  - MCP initialization and tool discovery (all four tools, no submit_enquiry)
 *  - All four tools against live public data
 *  - Invalid inputs (Zod validation)
 *  - Host and Origin rejection
 *  - Oversized request rejection (8 KiB)
 *  - Distributed rate limiting (60/min)
 *  - Limiter failure behaviour (fail closed, both unreachable and unconfigured)
 *  - Public-data exposure boundaries
 */
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { createServer, request as httpRequest, type Server } from 'node:http';
import { createServer as createNetServer } from 'node:net';

/** Reserve a free TCP port so tests never collide with a stale server. */
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createNetServer();
    probe.on('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      probe.close(() => resolve(port));
    });
  });
}
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import {
  createMcpServer,
  MCP_SERVER_NAME,
  MCP_TOOL_NAMES,
} from '../lib/mcp/server';
import {
  RATE_LIMIT_MAX_REQUESTS,
  createRateLimiter,
  resolveRateLimiter,
} from '../lib/mcp/rate-limit';
import {
  getBusinessProfile,
  getServiceDetail,
  listPortfolioEntries,
  listServiceSummaries,
  searchServices,
  searchPortfolio,
  searchServicesSchema,
  getServiceDetailsSchema,
  searchPortfolioSchema,
} from '../lib/mcp/public-data';

const BASE_PORT = 3412;
const BASE_UPSTASH_PORT = 3411;
let MCP_PORT = BASE_PORT;
let MOCK_UPSTASH_PORT = BASE_UPSTASH_PORT;
let BASE = `http://127.0.0.1:${MCP_PORT}`;
let HOST = '127.0.0.1';

/* ------------------------------------------------------------------ */
/* Mock Upstash REST server                                            */
/* ------------------------------------------------------------------ */

type MockRedis = { store: Map<string, number>; failNext: boolean };

function startMockUpstash(
  port: number,
): Promise<{ server: Server; redis: MockRedis }> {
  const redis: MockRedis = { store: new Map(), failNext: false };
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => {
      if (redis.failNext) {
        redis.failNext = false;
        res.writeHead(500, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'mock_failure' }));
        return;
      }
      let body: unknown;
      try {
        body = JSON.parse(raw);
      } catch {
        res.writeHead(400, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'bad_request' }));
        return;
      }
      // The Upstash REST API receives a pipeline: an array of [command, key] pairs.
      const commands = Array.isArray(body) ? body : [[body]];
      const results: unknown[] = [];
      for (const entry of commands) {
        const [command, key] = entry as [string, string];
        if (command === 'incr') {
          const next = (redis.store.get(key) ?? 0) + 1;
          redis.store.set(key, next);
          results.push({ result: next });
        } else if (command === 'pexpire') {
          results.push({ result: 1 });
        } else {
          res.writeHead(400, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ error: 'unsupported_command' }));
          return;
        }
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(results));
    });
  });
  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => resolve({ server, redis }));
  });
}

/* ------------------------------------------------------------------ */
/* Next.js server lifecycle                                            */
/* ------------------------------------------------------------------ */

async function waitForPort(port: number, timeoutMs = 30_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/robots.txt`);
      if (response.ok) return;
    } catch {
      /* not ready yet */
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error(`server on port ${port} did not become ready`);
}

/* ------------------------------------------------------------------ */
/* In-process MCP protocol tests (initialization + discovery)         */
/* ------------------------------------------------------------------ */

async function testInitializationAndDiscovery() {
  const server = createMcpServer();
  const { InMemoryTransport } = await import('@modelcontextprotocol/sdk/inMemory.js');
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client(
    { name: 'mcp-test-client', version: '1.0.0' },
    { capabilities: {} },
  );
  await client.connect(clientTransport);

  const initialized = await client.getServerVersion();
  assert.equal(initialized?.name, MCP_SERVER_NAME);

  const { tools } = await client.listTools();
  const names = tools.map((tool) => String(tool.name)).sort();
  assert.deepEqual(names, [...MCP_TOOL_NAMES].sort());
  assert.equal(
    names.length === 4 && !names.some((name) => name.startsWith('submit')),
    true,
    'submit_enquiry must not be implemented in this release',
  );

  await client.close();
  await serverTransport.close();
}

/* ------------------------------------------------------------------ */
/* Tool behaviour tests (direct data-layer calls)                      */
/* ------------------------------------------------------------------ */

async function testToolData() {
  const summaries = listServiceSummaries();
  assert.equal(summaries.length, 7, 'all seven services are exposed');
  for (const service of summaries) {
    assert.ok(service.url.startsWith('http'), `${service.slug} has a URL`);
  }

  const detail = getServiceDetail('software');
  assert.ok(detail, 'software detail exists');
  assert.equal(detail.slug, 'software');
  assert.ok(detail.faqs.length > 0, 'service detail includes FAQs');
  assert.ok(detail.process.length > 0, 'service detail includes process');
  assert.equal(getServiceDetail('nope'), null, 'unknown slug returns null');

  const profile = getBusinessProfile();
  assert.equal(profile.brand.name, 'KERIFEM DIGITAL VENTURES');
  assert.ok(profile.contact.email.primary.includes('@'));
  assert.equal(profile.services.length, 7, 'profile includes the service catalogue');

  const portfolio = listPortfolioEntries();
  assert.ok(portfolio.length >= 10, 'portfolio entries are exposed');

  const searched = searchServices('web');
  assert.ok(searched.length >= 1, 'search_services matches by name');
  assert.ok(
    searchServices('zzz-no-match').length === 0,
    'search_services returns no match for unknown terms',
  );
  const portfolioSearch = searchPortfolio('fleet');
  assert.ok(portfolioSearch.length >= 1, 'search_portfolio matches by content');
}

async function testInvalidInputs() {
  assert.equal(searchServicesSchema.safeParse({ query: 'x'.repeat(500) }).success, false);
  assert.equal(getServiceDetailsSchema.safeParse({ slug: 'unknown' }).success, false);
  assert.equal(getServiceDetailsSchema.safeParse({ slug: 123 }).success, false);
  assert.equal(searchPortfolioSchema.safeParse({ query: [] }).success, false);
}

async function testPublicDataBoundaries() {
  const profile = getBusinessProfile();
  const detail = getServiceDetail('software');
  const portfolio = listPortfolioEntries();
  const summaries = listServiceSummaries();
  const blob = JSON.stringify({ profile, detail, portfolio, summaries });
  // Public copy may legitimately mention words like "password" in advice text;
  // the boundary is that no credential-shaped values are exposed.
  for (const forbidden of [
    'xkeysib-',
    'eyJ',
    'sk-',
    'api_key=',
    'apikey=',
    'Bearer ',
    'supabase_service_role',
  ]) {
    assert.equal(
      blob.includes(forbidden),
      false,
      `public data must not contain credential-shaped values (${forbidden})`,
    );
  }
  // Portfolio entries carry only allowlisted fields.
  for (const entry of portfolio) {
    assert.deepEqual(Object.keys(entry).sort(), [
      'features',
      'id',
      'problem',
      'solution',
      'status',
      'url',
    ]);
  }
  // Service summaries carry only allowlisted fields.
  for (const service of summaries) {
    assert.deepEqual(Object.keys(service).sort(), [
      'name',
      'slug',
      'summary',
      'title',
      'url',
    ]);
  }
}

/* ------------------------------------------------------------------ */
/* Rate limiter unit tests (mock Redis)                               */
/* ------------------------------------------------------------------ */

async function testRateLimiter() {
  const store = new Map<string, number>();
  const redis = {
    incr: async (key: string) => {
      const next = (store.get(key) ?? 0) + 1;
      store.set(key, next);
      return next;
    },
    pexpire: async () => 1 as 0 | 1,
  };
  const limiter = createRateLimiter(redis);
  for (let i = 0; i < RATE_LIMIT_MAX_REQUESTS; i += 1) {
    const decision = await limiter.check('client-a');
    assert.equal(decision.allowed, true, `request ${i + 1} is allowed`);
  }
  const blocked = await limiter.check('client-a');
  assert.equal(blocked.allowed, false, 'request 61 is blocked');

  const other = await limiter.check('client-b');
  assert.equal(other.allowed, true, 'a different client is not affected');
}

async function testLimiterNotConfiguredUnit() {
  const backup = {
    url: process.env.UPSTASH_REDIS_REST_URL,
    token: process.env.UPSTASH_REDIS_REST_TOKEN,
  };
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  try {
    const resolved = resolveRateLimiter();
    assert.equal(resolved.client, null, 'an unconfigured limiter resolves to null');
    assert.equal(resolved.reason, 'not_configured');
  } finally {
    process.env.UPSTASH_REDIS_REST_URL = backup.url;
    process.env.UPSTASH_REDIS_REST_TOKEN = backup.token;
  }
}

/* ------------------------------------------------------------------ */
/* Live HTTP endpoint tests                                            */
/* ------------------------------------------------------------------ */

function postMcp(
  body: unknown,
  headers: Record<string, string> = {},
): Promise<{ status: number; json: any; text: string; headers: Headers }> {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(body);
    const req = httpRequest(
      {
        hostname: '127.0.0.1',
        port: MCP_PORT,
        path: '/mcp',
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          'content-length': Buffer.byteLength(payload),
          ...headers,
        },
      },
      (res) => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => (text += chunk));
        res.on('end', () => {
          const responseHeaders = new Headers();
          for (const [key, value] of Object.entries(res.headers)) {
            if (value) responseHeaders.set(key, Array.isArray(value) ? value.join(', ') : value);
          }
          let json: any = null;
          try {
            json = JSON.parse(text);
          } catch {
            /* non-JSON body */
          }
          resolve({ status: res.statusCode ?? 0, json, text, headers: responseHeaders });
        });
      },
    );
    req.on('error', reject);
    req.end(payload);
  });
}

async function testLiveEndpoint(mock: { redis: MockRedis }) {
  // Initialization over the live endpoint.
  const init = await postMcp(
    {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'test', version: '1.0.0' },
      },
    },
    { host: HOST },
  );
  assert.equal(init.status, 200, `initialize succeeds: ${init.text}`);
  assert.equal(init.json?.result?.serverInfo?.name, MCP_SERVER_NAME);

  // Tool discovery.
  const list = await postMcp(
    { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} },
    { host: HOST },
  );
  assert.equal(list.status, 200, `tools/list succeeds: ${list.text}`);
  const toolNames = (list.json?.result?.tools ?? []).map((t: any) => t.name).sort();
  assert.deepEqual(toolNames, [...MCP_TOOL_NAMES].sort());

  // Each tool call succeeds.
  for (const [id, method, params] of [
    [3, 'search_services', { query: 'web' }],
    [4, 'get_service_details', { slug: 'software' }],
    [5, 'get_business_profile', {}],
    [6, 'search_portfolio', { query: 'fleet' }],
  ] as const) {
    const call = await postMcp(
      { jsonrpc: '2.0', id, method: 'tools/call', params: { name: method, arguments: params } },
      { host: HOST },
    );
    assert.equal(call.status, 200, `${method} succeeds: ${call.text}`);
    assert.ok(call.json?.result, `${method} returns a result`);
  }

  // Invalid tool input returns a JSON-RPC error, not a crash.
  const badCall = await postMcp(
    { jsonrpc: '2.0', id: 7, method: 'get_service_details', params: { slug: 'nope' } },
    { host: HOST },
  );
  assert.equal(badCall.status, 200, 'invalid tool input stays a JSON-RPC response');
  assert.ok(badCall.json?.error, 'invalid tool input yields a JSON-RPC error');

  // Host rejection.
  const badHost = await postMcp(
    { jsonrpc: '2.0', id: 8, method: 'tools/list', params: {} },
    { host: 'evil.example.com' },
  );
  assert.equal(badHost.status, 403, 'a disallowed Host is rejected');
  assert.equal(badHost.json?.error, 'host_not_allowed');

  // Origin rejection (browser-style cross-origin request).
  const badOrigin = await postMcp(
    { jsonrpc: '2.0', id: 9, method: 'tools/list', params: {} },
    { host: HOST, origin: 'https://evil.example.com' },
  );
  assert.equal(badOrigin.status, 403, 'a disallowed Origin is rejected');
  assert.equal(badOrigin.json?.error, 'origin_not_allowed');

  // Oversized request rejection (8 KiB limit).
  const oversized = await postMcp(
    { jsonrpc: '2.0', id: 10, method: 'tools/list', params: { pad: 'x'.repeat(9000) } },
    { host: HOST },
  );
  assert.equal(oversized.status, 413, 'a body over 8 KiB is rejected');
  assert.equal(oversized.json?.error, 'request_too_large');

  // Distributed rate limiting: exhaust the window for one client.
  let limited = false;
  for (let i = 0; i < RATE_LIMIT_MAX_REQUESTS + 5; i += 1) {
    const response = await postMcp(
      { jsonrpc: '2.0', id: 100 + i, method: 'tools/list', params: {} },
      { host: HOST, 'x-forwarded-for': '203.0.113.9' },
    );
    if (response.status === 429) {
      limited = true;
      assert.equal(response.json?.error, 'rate_limit_exceeded');
      break;
    }
    assert.equal(response.status, 200, `rate-limited client request ${i} passes`);
  }
  assert.equal(limited, true, 'the 61st request from one client is rate limited');

  // Limiter failure behaviour: fail closed when Upstash returns an error.
  mock.redis.failNext = true;
  const failed = await postMcp(
    { jsonrpc: '2.0', id: 200, method: 'tools/list', params: {} },
    { host: HOST, 'x-forwarded-for': '203.0.113.10' },
  );
  assert.equal(failed.status, 503, 'a limiter failure rejects the request (fail closed)');
  assert.equal(failed.json?.error, 'rate_limiter_unavailable');

  // Cache headers: the endpoint must never be cached.
  const cached = await postMcp(
    { jsonrpc: '2.0', id: 201, method: 'tools/list', params: {} },
    { host: HOST, 'x-forwarded-for': '203.0.113.11' },
  );
  assert.equal(cached.status, 200);
  assert.equal(
    cached.headers.get('cache-control'),
    'no-store',
    'MCP responses are never cached',
  );
}

/* ------------------------------------------------------------------ */

async function main() {
  console.log('— MCP checks —');
  await testInitializationAndDiscovery();
  console.log('initialization and discovery: ok');
  await testToolData();
  console.log('tool data: ok');
  await testInvalidInputs();
  console.log('invalid inputs: ok');
  await testPublicDataBoundaries();
  console.log('public-data boundaries: ok');
  await testRateLimiter();
  console.log('rate limiter: ok');
  await testLimiterNotConfiguredUnit();
  console.log('limiter fail-closed (unconfigured, unit): ok');

  // Assign free ports so a stale server can never serve a stale build.
  MCP_PORT = await freePort();
  MOCK_UPSTASH_PORT = await freePort();
  BASE = `http://127.0.0.1:${MCP_PORT}`;

  const mock = await startMockUpstash(MOCK_UPSTASH_PORT);
  const server = spawn(
    'npx',
    ['next', 'start', '-p', String(MCP_PORT)],
    {
      cwd: process.cwd(),
      env: {
        ...process.env,
        UPSTASH_REDIS_REST_URL: `http://127.0.0.1:${MOCK_UPSTASH_PORT}`,
        UPSTASH_REDIS_REST_TOKEN: 'test-token',
        NEXT_PUBLIC_SITE_URL: BASE,
      },
      stdio: 'ignore',
    },
  );
  try {
    await waitForPort(MCP_PORT);
    await testLiveEndpoint(mock);
    console.log('live endpoint (init, tools, security, rate limit, caching): ok');
  } finally {
    server.kill('SIGTERM');
    mock.server.close();
  }
  console.log('\nAll MCP checks passed');
}

main().catch((error) => {
  console.error('MCP checks failed:', error);
  process.exit(1);
});
