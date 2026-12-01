/**
 * Unit tests: GitHub Releases destination adapter against an in-process mock
 * of the GitHub REST API. No real GitHub calls; no repo is touched.
 * Verifies: release bootstrap, asset upload/list/download/delete, error
 * surfacing, and the F9 repository-safety gate (fail-closed):
 * separation from the application repository, fine-grained PAT shape,
 * authenticated visibility == private, anonymous repo/asset fetches refused.
 */
import assert from 'node:assert';
import http from 'node:http';
import { once } from 'node:events';

const TOKEN = 'github_pat_mock';
const assets = new Map(); // name -> { body: Buffer, createdAt }
let releaseCreated = 0;
let releaseExists = false;
let repoPrivate = true; // mutable: mock repo visibility
let anonRepoStatus = 404; // mutable: unauthenticated repo fetch status
let anonAssetStatus = 404; // mutable: unauthenticated asset fetch status
let repoApiStatus = 200; // mutable: authenticated repo-metadata status (500 = inaccessible)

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
  const authed = auth === `Bearer ${TOKEN}`;

  // F9 gate routes (authenticated + anonymous variants)
  if (req.method === 'GET' && url.pathname === '/repos/owner/repo') {
    if (!authed) return json(anonRepoStatus, { message: 'Not Found' });
    if (repoApiStatus !== 200) return json(repoApiStatus, { message: 'boom' });
    return json(200, {
      private: repoPrivate,
      visibility: repoPrivate ? 'private' : 'public',
    });
  }
  const anonAssetMatch = url.pathname.match(/^\/repos\/owner\/repo\/releases\/assets\/(\d+)$/);
  if (anonAssetMatch && req.method === 'GET' && !authed) {
    if (anonAssetStatus === 200) {
      res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
      return res.end(Buffer.from('exposed-bytes'));
    }
    return json(anonAssetStatus, { message: 'Not Found' });
  }

  if (!authed) return json(401, { message: 'bad credentials' });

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
process.env.BACKUP_GITHUB_TOKEN = TOKEN;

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

// ---- F9 gate: happy path proves private + not anonymously reachable
const gate = await gh.assertBackupRepoSafe();
assert.equal(gate.ok, true);
assert.equal(gate.visibility, 'private');
assert.equal(gate.unauthenticatedStatus, 404);

// F9 gate: uploaded artifact is not anonymously downloadable
const probeOk = await gh.verifyAssetNotPublic('again.kern');
assert.equal(probeOk.found, true);
assert.equal(probeOk.status, 404);

// F9 gate: public repo metadata → refused
repoPrivate = false;
await assert.rejects(() => gh.assertBackupRepoSafe(), /not private|visibility=public/);
repoPrivate = true;

// F9 gate: unauthenticated repo fetch returns 200 → refused (repo silently public)
anonRepoStatus = 200;
await assert.rejects(() => gh.assertBackupRepoSafe(), /WITHOUT credentials/);
anonRepoStatus = 404;

// F9 gate: broken/inaccessible API → refused (fail-closed)
repoApiStatus = 500;
await assert.rejects(() => gh.assertBackupRepoSafe(), /refusing \(fail-closed\)/);
repoApiStatus = 200;

// F9 gate: public asset fetch after upload → refused (fail-closed)
anonAssetStatus = 200;
await assert.rejects(() => gh.verifyAssetNotPublic('again.kern'), /PUBLIC ASSET/);
anonAssetStatus = 404;

// F9 gate: backup repo must not alias the application repository
const savedRepo = process.env.BACKUP_GITHUB_REPO;
process.env.BACKUP_GITHUB_REPO = 'FEMZYKENTLTD/KERIFEM-DIGITAL-VENTURES';
await assert.rejects(() => gh.assertBackupRepoSafe(), /application repository/);
process.env.BACKUP_GITHUB_REPO = savedRepo;

// F9 gate: classic PAT is refused
const savedToken = process.env.BACKUP_GITHUB_TOKEN;
process.env.BACKUP_GITHUB_TOKEN = 'ghp_classicToken123';
await assert.rejects(() => gh.assertBackupRepoSafe(), /classic PAT/);
process.env.BACKUP_GITHUB_TOKEN = savedToken;

// Unconfigured adapter refuses.
delete process.env.BACKUP_GITHUB_TOKEN;
const fresh = getDestination('github-releases');
assert.equal(fresh.configured(), false);

server.close();
console.log('github-releases.test OK');
