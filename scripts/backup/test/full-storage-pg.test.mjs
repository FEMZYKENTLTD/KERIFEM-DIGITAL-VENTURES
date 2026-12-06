/** Full synthetic encrypted DB + object drill. No external services. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import http from 'node:http';
import { once } from 'node:events';
import { spawn } from 'node:child_process';

const body = Buffer.from('Synthetic brief file\n'); // 21 bytes
const source = new Map([['synthetic/brief.txt', body]]);
const target = new Map();
function mock(objects, initialBucket, failFirstUpload = false) {
  let hasBucket = initialBucket;
  const bucket = { id: 'growth-os-documents', name: 'growth-os-documents', public: false };
  const server = http.createServer(async (req, res) => {
    const send = (status, value) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(value));
    };
    const url = new URL(req.url, 'http://mock');
    if (url.pathname === '/storage/v1/bucket') {
      if (req.method === 'GET') return send(200, hasBucket ? [bucket] : []);
      if (req.method === 'POST') {
        hasBucket = true;
        return send(200, bucket);
      }
    }
    if (url.pathname === '/storage/v1/object/list/growth-os-documents' && req.method === 'POST') {
      let text = '';
      for await (const chunk of req) text += chunk;
      const prefix = JSON.parse(text).prefix || '';
      const entries = new Map();
      for (const [key, bytes] of objects) {
        if (!key.startsWith(prefix)) continue;
        const remaining = key.slice(prefix.length);
        const slash = remaining.indexOf('/');
        if (slash >= 0)
          entries.set(remaining.slice(0, slash), { name: remaining.slice(0, slash), id: null });
        else
          entries.set(remaining, {
            name: remaining,
            id: key,
            metadata: { size: bytes.length, mimetype: 'text/plain' },
          });
      }
      return send(200, [...entries.values()]);
    }
    const match = url.pathname.match(/^\/storage\/v1\/object\/growth-os-documents\/(.+)$/);
    if (match) {
      const key = decodeURIComponent(match[1]);
      if (req.method === 'GET') {
        if (!objects.has(key)) return send(404, {});
        res.writeHead(200, { 'content-type': 'text/plain' });
        return res.end(objects.get(key));
      }
      if (req.method === 'POST') {
        if (failFirstUpload) {
          failFirstUpload = false;
          return send(503, { error: 'synthetic failure' });
        }
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        objects.set(key, Buffer.concat(chunks));
        return send(200, {});
      }
    }
    send(404, {});
  });
  server.listen(0, '127.0.0.1');
  return server;
}
const from = mock(source, true),
  to = mock(target, false, true);
await Promise.all([once(from, 'listening'), once(to, 'listening')]);
try {
  const proc = spawn('bash', ['scripts/backup/test/local-pg-integration.sh'], {
    stdio: 'inherit',
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      ...(process.env.PGBIN ? { PGBIN: process.env.PGBIN } : {}),
      ...(process.env.PGPORT ? { PGPORT: process.env.PGPORT } : {}),
      STORAGE_DRILL: '1',
      STORAGE_FAILURE_DRILL: '1',
      BACKUP_STORAGE_BASE_URL: `http://127.0.0.1:${from.address().port}`,
      TEST_STORAGE_TARGET_URL: `http://127.0.0.1:${to.address().port}`,
    },
  });
  const [code] = await once(proc, 'exit');
  assert.equal(code, 0, 'partial storage failure followed by disposable retry must succeed');
  assert.equal(target.size, 1);
  assert.deepEqual(target.get('synthetic/brief.txt'), body);
  const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
  assert.equal(sha(target.get('synthetic/brief.txt')), sha(body));
  console.log(
    'Synthetic database document path resolves after failure and retry; independently verified SHA-256:',
    sha(body),
  );
} finally {
  from.close();
  to.close();
}
