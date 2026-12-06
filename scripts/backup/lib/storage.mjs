/**
 * Supabase Storage backup/restore primitives. Uses the public Storage REST
 * API with the service key (never committed). The base URL is configurable
 * (BACKUP_STORAGE_BASE_URL) so the logic can be exercised against an
 * in-process mock in tests — no production access required.
 *
 * Auth header pattern mirrors lib/growth-documents.ts: apikey header always,
 * Authorization: Bearer only for legacy JWT service keys (new sb_secret_ /
 * sb_publishable_ keys are opaque and apikey-only).
 */
import { sha256Hex } from './crypto.mjs';

function storageConfig() {
  const url =
    process.env.BACKUP_STORAGE_BASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    process.env.SUPABASE_URL;
  const key =
    process.env.BACKUP_STORAGE_SERVICE_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) return null;
  return { url: url.replace(/\/$/, ''), key };
}

function headers(key, extra = {}) {
  return {
    apikey: key,
    ...(!key.startsWith('sb_secret_') && !key.startsWith('sb_publishable_')
      ? { Authorization: `Bearer ${key}` }
      : {}),
    ...extra,
  };
}

async function api(pathname, { method = 'GET', body, headers: extraHeaders, contentType } = {}) {
  const config = storageConfig();
  if (!config)
    throw new Error(
      'Storage is not configured (SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY, or BACKUP_STORAGE_BASE_URL/BACKUP_STORAGE_SERVICE_KEY)',
    );
  const res = await fetch(`${config.url}/storage/v1${pathname}`, {
    method,
    headers: headers(config.key, {
      ...(contentType ? { 'Content-Type': contentType } : {}),
      ...(extraHeaders || {}),
    }),
    body,
    signal: AbortSignal.timeout(60000),
  });
  return res;
}

export async function listBuckets() {
  const res = await api('/bucket', {});
  if (!res.ok) throw new Error(`listBuckets HTTP ${res.status}`);
  const buckets = await res.json();
  return Array.isArray(buckets)
    ? buckets.map((b) => ({
        id: b.id,
        name: b.name ?? b.id,
        public: Boolean(b.public),
        file_size_limit: b.file_size_limit ?? null,
        allowed_mime_types: b.allowed_mime_types ?? null,
      }))
    : [];
}

export async function listObjects(bucket, prefix = '') {
  const all = [];
  let offset = 0;
  const limit = 1000;
  for (;;) {
    const res = await api(`/object/list/${bucket}`, {
      method: 'POST',
      contentType: 'application/json',
      body: JSON.stringify({ prefix, limit, offset, sortBy: { column: 'name', order: 'asc' } }),
    });
    if (!res.ok) throw new Error(`listObjects(${bucket}) HTTP ${res.status}`);
    const page = await res.json();
    if (!Array.isArray(page) || page.length === 0) break;
    for (const item of page) {
      // folders appear as objects with id = null — recurse
      if (item.id === null && item.name) {
        const sub = await listObjects(bucket, `${prefix}${item.name}/`);
        all.push(...sub);
      } else if (item.name) {
        all.push({
          bucket,
          path: `${prefix}${item.name}`,
          name: item.name,
          bytes: item.metadata?.size ?? item.size ?? null,
          mimetype: item.metadata?.mimetype ?? item.content_type ?? null,
          etag: item.metadata?.eTag ?? item.etag ?? null,
          createdAt: item.created_at ?? null,
          updatedAt: item.updated_at ?? null,
        });
      }
    }
    if (page.length < limit) break;
    offset += limit;
  }
  return all;
}

/** Download object bytes (+sha256). */
export async function downloadObject(bucket, path) {
  const res = await api(
    `/object/${bucket}/${path.split('/').map(encodeURIComponent).join('/')}`,
    {},
  );
  if (!res.ok) throw new Error(`download ${bucket}/${path} HTTP ${res.status}`);
  const bytes = Buffer.from(await res.arrayBuffer());
  return { bytes, sha256: sha256Hex(bytes) };
}

/** Snapshot every bucket (metadata only, credentials never logged). */
export async function snapshotStorage({ includePublic = true, log = () => {} } = {}) {
  const buckets = await listBuckets();
  const bucketConfig = [];
  const objects = [];
  for (const bucket of buckets) {
    bucketConfig.push(bucket);
    const found = await listObjects(bucket.id, '');
    log(`bucket ${bucket.id}: ${found.length} object(s)`);
    for (const obj of found) {
      const { bytes, sha256 } = await downloadObject(bucket.id, obj.path);
      objects.push({ ...obj, content: undefined, bytes: bytes.length, sha256, _bytes: bytes });
    }
  }
  return { bucketConfig, objects };
}

/** Restore buckets + objects into a TARGET storage (env-configured). Refuses when no target config is present, and refuses to target the production project. */
export async function restoreStorage({ objects, bucketConfig, log = () => {} } = {}) {
  const targetUrl =
    process.env.BACKUP_STORAGE_BASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    process.env.SUPABASE_URL ||
    '';
  if (String(targetUrl).includes('enhvqlqsuulfjyvmqxxv')) {
    throw new Error('refusing storage restore: target references the production project ref');
  }
  // Reject duplicate targets before making any remote changes. Upserts otherwise
  // silently overwrite an earlier entry in a malformed snapshot.
  const targets = new Set();
  for (const obj of objects ?? []) {
    const key = JSON.stringify([obj.bucket, obj.path]);
    if (targets.has(key)) throw new Error(`duplicate storage target: ${obj.bucket}/${obj.path}`);
    targets.add(key);
  }
  // 1) recreate buckets that do not exist (config captured at backup time)
  const existing = new Set((await listBuckets()).map((b) => b.id));
  const created = [];
  for (const bucket of bucketConfig ?? []) {
    if (existing.has(bucket.id)) continue;
    const res = await api('/bucket', {
      method: 'POST',
      contentType: 'application/json',
      body: JSON.stringify({
        id: bucket.id,
        name: bucket.name ?? bucket.id,
        public: Boolean(bucket.public),
        file_size_limit: bucket.file_size_limit ?? undefined,
        allowed_mime_types: bucket.allowed_mime_types ?? undefined,
      }),
    });
    if (res.ok) created.push(bucket.id);
    else
      throw new Error(`bucket ${bucket.id}: create HTTP ${res.status}; storage restore incomplete`);
  }
  // 2) upload object bytes
  const results = [];
  for (const obj of objects ?? []) {
    const data = obj._bytes ?? obj.content;
    if (!data) throw new Error(`object ${obj.bucket}/${obj.path} has no bytes in the bundle`);
    const res = await api(
      `/object/${obj.bucket}/${obj.path.split('/').map(encodeURIComponent).join('/')}`,
      {
        method: 'POST',
        contentType: obj.mimetype || 'application/octet-stream',
        headers: { 'x-upsert': 'true' },
        body: data,
      },
    );
    const ok = res.ok;
    let verified = false;
    if (ok) {
      try {
        const check = await api(
          `/object/${obj.bucket}/${obj.path.split('/').map(encodeURIComponent).join('/')}`,
          {},
        );
        if (check.ok) {
          const buf = Buffer.from(await check.arrayBuffer());
          verified = sha256Hex(buf) === (obj.sha256 ?? sha256Hex(data));
        }
      } catch {
        verified = false;
      }
    }
    results.push({
      bucket: obj.bucket,
      path: obj.path,
      ok,
      verified,
      status: res.status,
      sha256: obj.sha256 ?? sha256Hex(data),
    });
    log(
      `restore ${obj.bucket}/${obj.path}: ${ok ? (verified ? 'ok + checksum verified' : 'OK but checksum MISMATCH') : `HTTP ${res.status}`}`,
    );
  }
  return { bucketsCreated: created, objects: results };
}

/** A successful upload alone is insufficient: every restored object must verify. */
export function storageRestoreVerified(result) {
  return Array.isArray(result?.objects) && result.objects.every((obj) => obj.ok && obj.verified);
}
