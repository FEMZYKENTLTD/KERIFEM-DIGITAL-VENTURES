/**
 * KERIFEM MCP endpoint — `/mcp`.
 *
 * Remote, stateless, read-only MCP server over Streamable HTTP. Security
 * controls applied before any MCP handling:
 *
 *  - Production host validation (request Host must match the deployed origin).
 *  - Origin validation (browser requests must come from the same origin).
 *  - Request-body limit of 8 KiB (413 before parsing).
 *  - Distributed rate limiting (60 requests/minute per client, Upstash Redis),
 *    fail-closed when the limiter is unavailable.
 *  - Generic error handling — no internal details leak to clients.
 *
 * The endpoint is public-read only: no Supabase, no database, no RPC, no
 * filesystem or URL access, no customer data, no secrets. `submit_enquiry` is
 * not implemented in this release.
 */
import { NextRequest, NextResponse } from 'next/server';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { createMcpServer, MCP_SERVER_NAME, MCP_SERVER_VERSION } from '@/lib/mcp/server';
import {
  RATE_LIMIT_MAX_REQUESTS,
  RATE_LIMIT_WINDOW_MS,
  resolveRateLimiter,
} from '@/lib/mcp/rate-limit';
import { SITE_URL } from '@/lib/site';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Hard request-body limit for the MCP endpoint. */
const MAX_BODY_BYTES = 8 * 1024;

/**
 * Allowed Host header values: the canonical production origin, the host of
 * SITE_URL, and the current Vercel deployment host (VERCEL_URL, set
 * automatically by Vercel for both preview and production deployments).
 * Ports are stripped so port-bearing local hosts match as well.
 */
function normalizeHost(host: string): string {
  return host.toLowerCase().replace(/:\d+$/, '');
}

function allowedHosts(): string[] {
  const hosts = new Set<string>();
  const candidates = [
    SITE_URL,
    process.env.VERCEL_URL,
    'https://kerifem-digital-ventures.vercel.app',
  ];
  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      hosts.add(normalizeHost(new URL(candidate).host));
    } catch {
      // Ignore a malformed candidate; the allowlist must never be widened.
    }
  }
  return [...hosts];
}

function hostAllowed(host: string | null): boolean {
  if (!host) return false;
  return allowedHosts().includes(normalizeHost(host));
}

function originAllowed(origin: string | null): boolean {
  if (!origin) return true; // Non-browser MCP clients do not send Origin.
  try {
    const url = new URL(origin);
    return hostAllowed(url.host);
  } catch {
    return false;
  }
}

function clientIdentifier(request: NextRequest): string {
  const forwarded = request.headers.get('x-forwarded-for');
  const first = forwarded?.split(',')[0]?.trim();
  return (first || request.headers.get('x-real-ip') || 'unknown').slice(0, 64);
}

function jsonError(status: number, code: string) {
  return NextResponse.json({ error: code }, { status });
}

async function handleMcp(request: NextRequest): Promise<NextResponse> {
  if (!hostAllowed(request.headers.get('host'))) {
    return jsonError(403, 'host_not_allowed');
  }
  if (!originAllowed(request.headers.get('origin'))) {
    return jsonError(403, 'origin_not_allowed');
  }

  const contentLength = Number(request.headers.get('content-length') ?? '0');
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    return jsonError(413, 'request_too_large');
  }

  const { client: rateLimiter, reason } = resolveRateLimiter();
  if (!rateLimiter) {
    // Fail closed: without a working distributed limiter, reject the request.
    return jsonError(
      503,
      reason === 'not_configured' ? 'rate_limiter_unavailable' : 'rate_limiter_unavailable',
    );
  }
  let decision;
  try {
    decision = await rateLimiter.check(clientIdentifier(request));
  } catch {
    // Fail closed: a limiter error must never allow an unbounded request.
    return jsonError(503, 'rate_limiter_unavailable');
  }
  if (!decision.allowed) {
    return NextResponse.json(
      { error: 'rate_limit_exceeded' },
      {
        status: 429,
        headers: {
          'Retry-After': String(Math.ceil((decision.resetMs - Date.now()) / 1000)),
          'X-RateLimit-Limit': String(RATE_LIMIT_MAX_REQUESTS),
          'X-RateLimit-Window': String(RATE_LIMIT_WINDOW_MS),
        },
      },
    );
  }

  try {
    // Stateless mode: every request gets a fresh server + transport.
    const server = createMcpServer();
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
      maxRequestBodySize: MAX_BODY_BYTES,
    });
    transport.onclose = () => {
      // Stateless mode: nothing to clean up beyond the transport itself.
    };
    await server.connect(transport);
    const response = await transport.handleRequest(request);
    // The MCP endpoint is dynamic and stateless — never cache responses.
    const headers = new Headers(response.headers);
    headers.set('Cache-Control', 'no-store');
    headers.set('X-MCP-Server', `${MCP_SERVER_NAME}/${MCP_SERVER_VERSION}`);
    return new NextResponse(response.body, { status: response.status, headers });
  } catch {
    return jsonError(500, 'mcp_error');
  }
}

export async function POST(request: NextRequest) {
  return handleMcp(request);
}

export async function GET(request: NextRequest) {
  return handleMcp(request);
}

export async function DELETE(request: NextRequest) {
  return handleMcp(request);
}
