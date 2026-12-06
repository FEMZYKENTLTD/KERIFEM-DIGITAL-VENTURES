/**
 * Unit tests: Storage backup/restore primitives against an in-process mock
 * Storage REST server. Tests BYTES, CHECKSUMS, METADATA and RESTORE behavior.
 * Does not talk to KERIFEM or any Supabase project.
 */
import assert from 'node:assert';
import http from 'node:http';
import { once } from 'node:events';

const store = new Map(); // `${bucket}/${path}` -> { bytes: Buffer, mimetype, createdAt }
const buckets = new Map(); // id -> config
let corruptReadback = false;
let failBucketCreation = false;

function json(res, code, body) {
  const payload = Buffer.from(JSON.stringify(body));
  res.writeHead(code, { 'Content-Type': 'application/json' });
  res.end(payload);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://mock');
  const readBody = () =>
    new Promise((resolve, reject) => {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => resolve(Buffer.concat(chunks)));
      req.on('error', reject);
    });

  if (url.pathname === '/storage/v1/bucket' && req.method === 'GET') {
    return json(res, 200, [...buckets.values()]);
  }
  if (url.pathname === '/storage/v1/bucket' && req.method === 'POST') {
    if (failBucketCreation) return json(res, 503, { error: 'unavailable' });
    const body = JSON.parse((await readBody()).toString() || '{}');
    buckets.set(body.id, {
      id: body.id,
      name: body.name ?? body.id,
      public: Boolean(body.public),
      file_size_limit: body.file_size_limit ?? null,
      allowed_mime_types: body.allowed_mime_types ?? null,
    });
    return json(res, 200, { name: body.id });
  }
  const listMatch = url.pathname.match(/^\/storage\/v1\/object\/list\/([\w.-]+)$/);
  if (listMatch && req.method === 'POST') {
    const bucket = listMatch[1];
    const body = JSON.parse((await readBody()).toString() || '{}');
    const prefix = body.prefix ?? '';
    const seen = new Map();
    for (const [key, obj] of store) {
      if (!key.startsWith(`${bucket}/${prefix}`)) continue;
      const rel = key.slice(bucket.length + 1 + prefix.length);
      const slash = rel.indexOf('/');
      if (slash === -1)
        seen.set(rel, {
          name: rel,
          id: key,
          metadata: { size: obj.bytes.length, mimetype: obj.mimetype, eTag: 'mock-etag' },
          created_at: obj.createdAt,
        });
      else seen.set(rel.slice(0, slash), { name: rel.slice(0, slash), id: null }); // folder entry
    }
    return json(res, 200, [...seen.values()]);
  }
  const objMatch = url.pathname.match(/^\/storage\/v1\/object\/([\w.-]+)\/(.+)$/);
  if (objMatch && req.method === 'GET') {
    const [, bucket, rest] = objMatch;
    const path = decodeURIComponent(rest);
    const obj = store.get(`${bucket}/${path}`);
    if (!obj) return json(res, 404, { error: 'not found' });
    res.writeHead(200, { 'Content-Type': obj.mimetype });
    return res.end(corruptReadback ? Buffer.from('corrupt') : obj.bytes);
  }
  if (objMatch && req.method === 'POST') {
    const [, bucket, rest] = objMatch;
    const path = decodeURIComponent(rest);
    const bytes = await readBody();
    store.set(`${bucket}/${path}`, {
      bytes,
      mimetype: req.headers['content-type'] || 'application/octet-stream',
      createdAt: new Date().toISOString(),
    });
    return json(res, 200, { Key: `${bucket}/${path}` });
  }
  json(res, 404, { error: `mock: no route ${req.method} ${url.pathname}` });
});

server.listen(0, '127.0.0.1');
await once(server, 'listening');
const port = server.address().port;
process.env.BACKUP_STORAGE_BASE_URL = `http://127.0.0.1:${port}`;
process.env.BACKUP_STORAGE_SERVICE_KEY = 'mock-service-key-for-tests';

const { snapshotStorage, restoreStorage, listBuckets, storageRestoreVerified } = await import(
  '../lib/storage.mjs'
);

// Seed a bucket + two objects incl. tricky bytes.
buckets.set('documents', {
  id: 'documents',
  name: 'documents',
  public: false,
  file_size_limit: 1048576,
  allowed_mime_types: ['application/pdf'],
});
const tricky = Buffer.concat([
  Buffer.from('%PDF-1.7\n'),
  Buffer.from([0, 255, 254, 10, 13, 128]),
  Buffer.from('%%EOF\n'),
]);
store.set('documents/2026/site-survey.pdf', {
  bytes: tricky,
  mimetype: 'application/pdf',
  createdAt: '2026-11-01T00:00:00Z',
});
store.set('documents/notes.txt', {
  bytes: Buffer.from('plain notes'),
  mimetype: 'text/plain',
  createdAt: '2026-11-02T00:00:00Z',
});

const snapshot = await snapshotStorage({ log: () => {} });
assert.equal(snapshot.bucketConfig.length, 1, 'bucket config captured');
assert.equal(snapshot.objects.length, 2, 'both objects captured');
const byPath = Object.fromEntries(snapshot.objects.map((o) => [o.path, o]));
assert.equal(byPath['2026/site-survey.pdf'].sha256.length, 64);
assert.equal(byPath['2026/site-survey.pdf'].bytes, tricky.length);

// Restore into a FRESH empty mock store (simulating the disposable target).
const before = new Map(store);
store.clear();
buckets.clear();
const restore = await restoreStorage({
  objects: snapshot.objects,
  bucketConfig: snapshot.bucketConfig,
  log: () => {},
});
assert.deepEqual(restore.bucketsCreated, ['documents']);
assert.equal(restore.objects.length, 2);
assert.equal(storageRestoreVerified(restore), true);
assert.equal(storageRestoreVerified({ objects: [{ ok: true, verified: false }] }), false);
assert.equal(storageRestoreVerified({ objects: [{ ok: false, verified: false }] }), false);
assert.equal(storageRestoreVerified({}), false);
assert.ok(
  restore.objects.every((r) => r.ok),
  JSON.stringify(restore.objects),
);
assert.deepEqual(
  store.get('documents/2026/site-survey.pdf').bytes,
  tricky,
  'bytes survive backup→restore round-trip',
);
assert.equal(store.get('documents/2026/site-survey.pdf').mimetype, 'application/pdf');

// Restored checksums match the snapshot.
const { sha256Hex } = await import('../lib/crypto.mjs');
assert.equal(
  sha256Hex(store.get('documents/2026/site-survey.pdf').bytes),
  byPath['2026/site-survey.pdf'].sha256,
);

// Metadata after restore: bucket recreated with the original visibility.
const after = await listBuckets();
assert.equal(after[0].public, false);
assert.equal(after[0].file_size_limit, 1048576);

// Duplicate destinations are rejected before any bucket or object changes.
const savedObject = Buffer.from(store.get('documents/notes.txt').bytes);
const savedBuckets = buckets.size;
await assert.rejects(
  restoreStorage({
    objects: [snapshot.objects[0], snapshot.objects[0]],
    bucketConfig: snapshot.bucketConfig,
  }),
  /duplicate storage target/,
);
assert.equal(buckets.size, savedBuckets);
assert.deepEqual(store.get('documents/notes.txt').bytes, savedObject);
// Corrected input remains retryable.
const retry = await restoreStorage({ objects: [snapshot.objects[0]], bucketConfig: [] });
assert.equal(storageRestoreVerified(retry), true);

// Existing target behavior: the current implementation intentionally upserts.
// This test is descriptive, NOT a safety approval for non-disposable targets.
const existing = snapshot.objects.find((o) => o.path === 'notes.txt');
store.set('documents/notes.txt', {
  bytes: Buffer.from('previous synthetic target'),
  mimetype: 'text/plain',
  createdAt: '2026-01-01T00:00:00Z',
});
const replaced = await restoreStorage({ objects: [existing], bucketConfig: [] });
assert.equal(storageRestoreVerified(replaced), true);
assert.deepEqual(
  store.get('documents/notes.txt').bytes,
  before.get('documents/notes.txt').bytes,
  'existing object is overwritten by upsert',
);

// A successful HTTP upload with corrupt read-back must never pass verification.
corruptReadback = true;
const corrupt = await restoreStorage({ objects: [snapshot.objects[0]], bucketConfig: [] });
assert.equal(corrupt.objects[0].ok, true);
assert.equal(corrupt.objects[0].verified, false);
assert.equal(storageRestoreVerified(corrupt), false);
corruptReadback = false;

// A bucket creation failure is fatal, even if no objects would be uploaded.
buckets.clear();
failBucketCreation = true;
await assert.rejects(
  restoreStorage({ objects: [], bucketConfig: snapshot.bucketConfig }),
  /bucket documents: create HTTP 503/,
);
failBucketCreation = false;

server.close();
console.log('storage.test OK');
