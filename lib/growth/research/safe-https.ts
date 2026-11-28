import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { request } from 'node:https';
import ipaddr from 'ipaddr.js';

// This module is staged and not wired to the app. A network-isolated worker and
// independently reviewed egress policy are still required before production use.
export type SafeResponse = { status: number; contentType: string; robotsTag: string; body: string };
const agentName = 'KerifemGrowthOS/1.0 (+https://kerifem-digital-ventures.vercel.app/)';
export function publicIPv4(address: string): boolean {
  return (
    isIP(address) === 4 &&
    ipaddr.IPv4.isValidFourPartDecimal(address) &&
    ipaddr.IPv4.parse(address).range() === 'unicast'
  );
}
export function researchOrigin(input: string): URL {
  if (input.length > 500) throw new Error('invalid_url');
  const url = new URL(input);
  const host = url.hostname.toLowerCase();
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    isIP(host) ||
    !/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(host) ||
    /\.(?:local|localhost|internal|test|invalid|example|onion)$/i.test(host)
  )
    throw new Error('invalid_url');
  // Ignore user-supplied path, query and fragment; do not leak them to a site.
  return new URL(`https://${host}/`);
}
async function resolvePublic(hostname: string): Promise<string> {
  // IPv6 is intentionally not used. Never trust a fresh DNS lookup in the HTTP client.
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const records = await Promise.race([
      lookup(hostname, { all: true, family: 4, verbatim: true }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('dns_timeout')), 5000);
      }),
    ]);
    if (!records.length || records.length > 16 || records.some((r) => !publicIPv4(r.address)))
      throw new Error('unsafe_dns');
    return records[0].address;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
export async function pinnedGet(url: URL, maxBytes: number): Promise<SafeResponse> {
  const origin = researchOrigin(url.origin);
  if (
    url.origin !== origin.origin ||
    !url.pathname.startsWith('/') ||
    url.username ||
    url.password ||
    url.hash ||
    maxBytes < 1 ||
    maxBytes > 262144
  )
    throw new Error('invalid_url');
  const address = await resolvePublic(origin.hostname);
  return new Promise((resolve, reject) => {
    const req = request(
      {
        protocol: 'https:',
        hostname: origin.hostname,
        port: 443,
        servername: origin.hostname,
        method: 'GET',
        path: `${url.pathname}${url.search}`,
        agent: false,
        family: 4,
        lookup: (_name, _options, callback) => callback(null, address, 4),
        signal: AbortSignal.timeout(10000),
        headers: {
          'User-Agent': agentName,
          Accept: 'text/html,text/plain;q=0.9',
          'Accept-Encoding': 'identity',
        },
      },
      (res) => {
        const status = res.statusCode || 0;
        // Never follow redirects or accept compressed data. Bound bytes while streaming.
        if (
          (status >= 300 && status < 400) ||
          (res.headers['content-encoding'] && res.headers['content-encoding'] !== 'identity')
        ) {
          res.destroy();
          reject(new Error('unsupported_response'));
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        res.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > maxBytes) {
            res.destroy(new Error('too_large'));
            return;
          }
          chunks.push(chunk);
        });
        res.on('error', reject);
        res.on('end', () =>
          resolve({
            status,
            contentType: String(res.headers['content-type'] || ''),
            robotsTag: String(res.headers['x-robots-tag'] || ''),
            body: Buffer.concat(chunks).toString('utf8'),
          }),
        );
      },
    );
    req.on('error', reject);
    req.end();
  });
}
