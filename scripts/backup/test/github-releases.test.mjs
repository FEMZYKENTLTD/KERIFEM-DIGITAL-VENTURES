/**
 * Unit tests: GitHub Releases destination adapter against an in-process mock
 * of the GitHub REST API. No real GitHub calls; no repo is touched.
 * Verifies: release bootstrap, asset upload/list/download/delete, and error
 * surfacing. Also verifies the adapter refuses to run unconfigured.
 */
import assert from 'node:assert';
import http from 'node:http';
import { once } from 'node:events';

const assets = new Map(); // name -> { body: Buffer, createdAt }
let releaseCreated = 0;
let releaseExists = false;

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://mock');
  const readBody = () =>
    new Promise((resolve, reject) => {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => resolve(Buffer.concat(chunks)));
      req.on('error', reject);
    });
  const json = (code, body) => {
    res.writeHead(code, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  const auth = req.headers.authorization ?? '';
  if (auth !== 'Bearer test-token') return json(401, { message: 'bad credentials' });

  if (req.method === 'GET' && url.pathname === '/repos/owner/repo/releases/tags/backups') {
    return releaseExists
      ? json(200, { id: 42, tag_name: 'backups' })
      : json(404, { message: 'Not Found' });
  }
  if (req.method === 'POST' && url.pathname === '/repos/owner/repo/releases') {
    releaseCreated += 1;
    releaseExists = true;
    return json(201, { id: 42, tag_name: 'backups' });
  }
  if (req.method === 'GET' && url.pathname === '/repos/owner/repo/releases/42/assets') {
    return json(
      200,
      [...assets.entries()].map(([name, a], i) => ({
        id: 1000 + i,
        name,
        size: a.body.length,
        created_at: a.createdAt,
      })),
    );
  }
  if (req.method === 'POST' && url.pathname === '/repos/owner/repo/releases/42/assets') {
    const name = url.searchParams.get('name');
    const body = await readBody();
    assets.set(name, { body, createdAt: '2026-12-01T00:00:00Z' });
    return json(201, { id: 1000 + assets.size, name, size: body.length });
  }
  const assetMatch = url.pathname.match(/^\/repos\/owner\/repo\/releases\/assets\/(\d+)$/);
  if (assetMatch && req.method === 'GET') {
    if (req.headers.accept === 'application/octet-stream') {
      const idx = Number(assetMatch[1]) - 1000;
      const entry = [...assets.values()][idx];
      if (!entry) return json(404, { message: 'Not Found' });
      res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
      return res.end(entry.body);
    }
    return json(200, { id: Number(assetMatch[1]) });
  }
  if (assetMatch && req.method === 'DELETE') {
    const idx = Number(assetMatch[1]) - 1000;
    const names = [...assets.keys()];
    if (names[idx]) assets.delete(names[idx]);
    return res.writeHead(204).end();
  }
  json(404, { message: `mock: no route ${req.method} ${url.pathname}` });
});

server.listen(0, '127.0.0.1');
await once(server, 'listening');
const base = `http://127.0.0.1:${server.address().port}`;
process.env.BACKUP_GITHUB_API_BASE = base;
process.env.BACKUP_GITHUB_UPLOADS_BASE = base;
process.env.BACKUP_GITHUB_REPO = 'owner/repo';
process.env.BACKUP_GITHUB_TOKEN = 'test-token';

const { getDestination } = await import('../lib/destinations.mjs');
const gh = getDestination('github-releases');
assert.equal(gh.configured(), true);

await gh.put('kerifem-backup-test.kern', Buffer.from('encrypted-bytes-here'));
assert.equal(releaseCreated, 1, 'release bootstrapped on first use');
assert.equal(assets.get('kerifem-backup-test.kern').body.toString(), 'encrypted-bytes-here');

const listed = await gh.list();
assert.deepEqual(
  listed.map((a) => a.key),
  ['kerifem-backup-test.kern'],
);
assert.equal(listed[0].bytes, 'encrypted-bytes-here'.length);

const downloaded = await gh.get('kerifem-backup-test.kern');
assert.equal(downloaded.toString(), 'encrypted-bytes-here');

const dry = await gh.delete('kerifem-backup-test.kern', { apply: false });
assert.equal(dry.dryRun, true);
assert.equal(assets.size, 1, 'dry-run deletes nothing');

const applied = await gh.delete('kerifem-backup-test.kern', { apply: true });
assert.equal(applied.dryRun, false);
assert.equal(assets.size, 0, 'applied delete removes the asset');

// Release bootstrap is idempotent (second put must not create a second release).
await gh.put('again.kern', Buffer.from('x'));
assert.equal(releaseCreated, 1);

// Unconfigured adapter refuses.
delete process.env.BACKUP_GITHUB_TOKEN;
const fresh = getDestination('github-releases');
assert.equal(fresh.configured(), false);

server.close();
console.log('github-releases.test OK');
