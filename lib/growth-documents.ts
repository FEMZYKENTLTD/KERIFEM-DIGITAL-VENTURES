/**
 * Server-side document storage layer (GrowthOS document management).
 *
 * The bucket `growth-os-documents` is PRIVATE — bytes are only ever read via
 * short-lived signed URLs created here, after an owner-session check in the
 * calling action. Nothing in this module talks to the public internet and no
 * file is ever made public. If migration 20261220125007_20261201000003_document_management has not been applied,
 * readers return null so panels render an "unavailable" state.
 */
import 'server-only';

export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024; // 10 MB, mirrored by bucket limit
export const DOCUMENT_BUCKET = 'growth-os-documents';
export const DOCUMENT_CATEGORIES = [
  'brief',
  'brand_assets',
  'contract',
  'scope',
  'invoice',
  'handover',
  'research',
  'other',
] as const;
export type DocumentCategory = (typeof DOCUMENT_CATEGORIES)[number];
export const documentCategoryLabel = (value: string): string =>
  (
    ({
      brief: 'Brief',
      brand_assets: 'Brand assets',
      contract: 'Contract',
      scope: 'Scope',
      invoice: 'Invoice',
      handover: 'Handover',
      research: 'Research',
      other: 'Other',
    }) as Record<string, string>
  )[value] ?? value;

export const DOCUMENT_ENTITY_TYPES = ['prospect', 'project'] as const;
export type DocumentEntityType = (typeof DOCUMENT_ENTITY_TYPES)[number];

/** MIME allow-list — must stay in sync with the bucket's allowed_mime_types. */
export const ALLOWED_DOCUMENT_TYPES: ReadonlySet<string> = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'text/plain',
  'text/csv',
  'text/markdown',
]);

/** Extension allow-list for browsers that send generic octet-stream types. */
const EXTENSION_TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  txt: 'text/plain',
  csv: 'text/csv',
  md: 'text/markdown',
};

export function fileExtension(name: string): string {
  const cleaned = name.trim().toLowerCase();
  const idx = cleaned.lastIndexOf('.');
  return idx === -1 ? '' : cleaned.slice(idx + 1);
}

/** Resolve the effective content type, or null when the file is not allowed. */
export function resolveDocumentType(fileName: string, declaredType: string): string | null {
  const declared = declaredType.trim().toLowerCase();
  if (ALLOWED_DOCUMENT_TYPES.has(declared)) return declared;
  const ext = fileExtension(fileName);
  const byExtension = EXTENSION_TYPES[ext];
  if (byExtension && (!declared || declared === 'application/octet-stream')) {
    return byExtension;
  }
  return null;
}

/** Strip path traversal, control characters and unsafe names; never returns a path. */
export function sanitizeDocumentFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? 'document';
  const cleaned = base
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/[^\p{L}\p{N}._ -]+/gu, '_')
    .trim()
    .replace(/^\.+/, '')
    .slice(0, 200);
  return cleaned || 'document';
}

export function formatDocumentSize(sizeBytes: number): string {
  if (!Number.isFinite(sizeBytes) || sizeBytes < 0) return '—';
  if (sizeBytes < 1024) return `${sizeBytes} B`;
  if (sizeBytes < 1024 * 1024) return `${Math.round(sizeBytes / 102.4) / 10} KB`;
  return `${Math.round(sizeBytes / (1024 * 102.4)) / 10} MB`;
}

function storageConfig() {
  // Mirror lib/enquiry-store.ts: never combine credentials from different projects.
  const integrationUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const integrationKey = process.env.SUPABASE_SECRET_KEY;
  if (integrationUrl && integrationKey) return { url: integrationUrl, key: integrationKey };
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return url && key ? { url, key } : null;
}
export function documentStorageConfigured(): boolean {
  return Boolean(storageConfig());
}

async function storageFetch(
  path: string,
  init: RequestInit & { headers?: Record<string, string> } = {},
): Promise<Response> {
  const config = storageConfig();
  if (!config) throw new Error('Document storage is not configured');
  const key = config.key;
  return fetch(`${config.url.replace(/\/$/, '')}/storage/v1${path}`, {
    ...init,
    headers: {
      apikey: key,
      ...(!key.startsWith('sb_secret_') ? { Authorization: `Bearer ${key}` } : {}),
      ...init.headers,
    },
    cache: 'no-store',
    signal: AbortSignal.timeout(15000),
  });
}

export async function uploadDocumentObject(
  storagePath: string,
  bytes: Uint8Array,
  contentType: string,
): Promise<{ ok: boolean; error?: string }> {
  try {
    const response = await storageFetch(
      `/object/${DOCUMENT_BUCKET}/${storagePath.split('/').map(encodeURIComponent).join('/')}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': contentType,
          'x-upsert': 'false',
        },
        body: bytes as unknown as BodyInit,
      },
    );
    if (!response.ok) return { ok: false, error: `storage HTTP ${response.status}` };
    return { ok: true };
  } catch (cause) {
    return { ok: false, error: cause instanceof Error ? cause.message : 'storage failed' };
  }
}

/** Create a short-lived signed URL for an object; null on failure. */
export async function createSignedDocumentUrl(
  storagePath: string,
  expiresInSeconds = 120,
): Promise<string | null> {
  const config = storageConfig();
  if (!config) return null;
  try {
    const response = await storageFetch(
      `/object/sign/${DOCUMENT_BUCKET}/${storagePath.split('/').map(encodeURIComponent).join('/')}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expiresIn: expiresInSeconds }),
      },
    );
    if (!response.ok) return null;
    const body = (await response.json()) as { signedURL?: string; token?: string };
    const origin = config.url.replace(/\/$/, '');
    if (body.signedURL) {
      // Hosted Supabase returns a relative path like /object/sign/<bucket>/<path>?token=…
      const pathPart = body.signedURL.startsWith('/') ? body.signedURL : `/${body.signedURL}`;
      return pathPart.startsWith('/storage/v1/')
        ? `${origin}${pathPart}`
        : `${origin}/storage/v1${pathPart}`;
    }
    if (body.token) {
      return `${origin}/storage/v1/object/sign/${DOCUMENT_BUCKET}/${storagePath}?token=${body.token}`;
    }
    return null;
  } catch {
    return null;
  }
}

/** Best-effort cleanup of an orphaned object (e.g. row insert failed). Never throws. */
export async function removeDocumentObject(storagePath: string): Promise<void> {
  try {
    await storageFetch(
      `/object/${DOCUMENT_BUCKET}/${storagePath.split('/').map(encodeURIComponent).join('/')}`,
      { method: 'DELETE' },
    );
  } catch {
    // Orphaned objects are acceptable; the bucket sweep can be run manually.
  }
}
