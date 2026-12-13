import { sha256Hex } from './crypto.mjs';

// Validate every storage reference before touching the target database or Storage.
// The outer manifest must have already been verified against fileMap.
export function prepareStorageRestore(manifest, fileMap) {
  if (!manifest || !Array.isArray(manifest.buckets) || !Array.isArray(manifest.objects)) {
    throw new Error('invalid storage manifest: buckets and objects must be arrays');
  }
  const buckets = new Set();
  for (const bucket of manifest.buckets) {
    if (
      !bucket ||
      typeof bucket.id !== 'string' ||
      !/^[a-zA-Z0-9._-]+$/.test(bucket.id) ||
      buckets.has(bucket.id)
    ) {
      throw new Error('invalid or duplicate storage bucket');
    }
    buckets.add(bucket.id);
  }
  const targets = new Set();
  const objects = manifest.objects.map((obj) => {
    if (
      !obj ||
      !buckets.has(obj.bucket) ||
      typeof obj.path !== 'string' ||
      !obj.path ||
      obj.path.includes('\\') ||
      obj.path.split('/').some((p) => !p || p === '.' || p === '..')
    ) {
      throw new Error('invalid storage object reference');
    }
    const file = `storage/${obj.bucket}/${obj.path}`;
    if (targets.has(file)) throw new Error(`duplicate storage target: ${obj.bucket}/${obj.path}`);
    targets.add(file);
    if (!Object.hasOwn(fileMap, file))
      throw new Error(`missing referenced storage artifact: ${file}`);
    const bytes = fileMap[file];
    if (
      !Number.isSafeInteger(obj.bytes) ||
      obj.bytes < 0 ||
      bytes.length !== obj.bytes ||
      typeof obj.sha256 !== 'string' ||
      !/^[0-9a-f]{64}$/.test(obj.sha256) ||
      sha256Hex(bytes) !== obj.sha256
    ) {
      throw new Error(`invalid storage object size or checksum: ${file}`);
    }
    return { ...obj, _bytes: bytes };
  });
  return { objects, bucketConfig: manifest.buckets };
}
