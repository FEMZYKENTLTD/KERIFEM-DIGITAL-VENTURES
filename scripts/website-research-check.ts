import assert from 'node:assert/strict';
import { publicIPv4, researchOrigin, type SafeResponse } from '../lib/growth/research/safe-https';
import { reviewWebsiteFindings } from '../lib/growth/research/analysis';
import { extractHomepage, researchHomepage } from '../lib/growth/research/website';

async function main() {
  for (const address of [
    '127.0.0.1',
    '10.0.0.1',
    '172.16.0.1',
    '192.168.1.1',
    '169.254.169.254',
    '100.64.0.1',
    '192.0.2.1',
    '203.0.113.1',
    '0.1.2.3',
    '224.0.0.1',
    '::1',
    '::ffff:127.0.0.1',
    '0177.0.0.1',
  ])
    assert.equal(publicIPv4(address), false, address);
  assert.equal(publicIPv4('8.8.8.8'), true);
  for (const url of [
    'http://example.com',
    'https://127.0.0.1',
    'https://[::1]/',
    'https://user:pass@example.com',
    'https://example.com:8443/',
    'https://localhost/',
    'https://service.internal/',
    'file:///etc/passwd',
  ])
    assert.throws(() => researchOrigin(url), url);
  assert.equal(
    researchOrigin('https://example.com/private?token=abc#x').href,
    'https://example.com/',
  );
  const html = `<html><head><title>Sample &amp; Company</title><meta name="description" content="An example"></head><body><p>Public contact info@example.com</p><a href="mailto:hello%40example.com?subject=hi">Email</a><a href="tel:+1-555-555-0100">Call</a><div hidden>hidden@example.com</div><script>secret@example.com</script></body></html>`;
  const extracted = extractHomepage(html, 'https://example.com/');
  assert.equal(extracted.title, 'Sample & Company');
  assert.equal(extracted.description, 'An example');
  assert.deepEqual(extracted.emails, ['hello@example.com', 'info@example.com']);
  assert.deepEqual(extracted.phones, ['+1-555-555-0100']);
  const review = reviewWebsiteFindings(extracted);
  assert.ok(review.observations.every((item) => item.source === 'https://example.com/'));
  assert.ok(
    review.observations.some(
      (item) => item.label.includes('unverified') && item.value === 'hello@example.com',
    ),
  );
  assert.match(review.unknowns.join(' '), /not assessed/);
  assert.match(review.outreachGuidance.join(' '), /human-reviewed/);
  assert.doesNotMatch(extracted.textExcerpt, /hidden|secret/);
  assert.throws(
    () => extractHomepage('<meta name="robots" content="noindex">', 'https://example.com/'),
    /meta_noindex/,
  );
  const response = (
    status: number,
    contentType: string,
    body: string,
    robotsTag = '',
  ): SafeResponse => ({ status, contentType, body, robotsTag });
  const calls: string[] = [];
  const found = await researchHomepage('https://example.com/secret', async (url, limit) => {
    calls.push(`${url.href}:${limit}`);
    return url.pathname === '/robots.txt'
      ? response(200, 'text/plain; charset=utf-8', 'User-agent: *\nDisallow: /private')
      : response(200, 'text/html; charset=utf-8', html);
  });
  assert.equal(found.source, 'https://example.com/');
  assert.deepEqual(calls, ['https://example.com/robots.txt:65536', 'https://example.com/:262144']);
  let requests = 0;
  await assert.rejects(
    () =>
      researchHomepage('https://example.com', async () => {
        requests++;
        return response(200, 'text/plain', 'User-agent: *\nDisallow: /');
      }),
    /robots_disallowed/,
  );
  assert.equal(requests, 1);
  await assert.rejects(
    () =>
      researchHomepage('https://example.com', async () =>
        response(200, 'text/plain', 'User-agent: *\nCrawl-delay: 10'),
      ),
    /robots_crawl_delay/,
  );
  await assert.rejects(
    () => researchHomepage('https://example.com', async () => response(503, 'text/plain', '')),
    /robots_unavailable/,
  );
  await assert.rejects(
    () =>
      researchHomepage('https://example.com', async (url) =>
        url.pathname === '/robots.txt'
          ? response(404, 'text/plain', '')
          : response(200, 'text/html', html, 'noindex'),
      ),
    /header_noindex/,
  );
  await assert.rejects(
    () =>
      researchHomepage('https://example.com', async (url) =>
        url.pathname === '/robots.txt'
          ? response(404, 'text/plain', '')
          : response(302, 'text/html', ''),
      ),
    /homepage_unavailable/,
  );
  console.log(
    'Website research extraction, URL and robots mock checks passed; no live network or egress test performed.',
  );
}
main();
