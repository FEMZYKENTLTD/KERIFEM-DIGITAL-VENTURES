'use server';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { requireOwner } from '@/lib/admin-auth';
import {
  ALLOWED_DOCUMENT_TYPES,
  DOCUMENT_CATEGORIES,
  MAX_DOCUMENT_BYTES,
  createSignedDocumentUrl,
  documentStorageConfigured,
  removeDocumentObject,
  resolveDocumentType,
  sanitizeDocumentFileName,
  uploadDocumentObject,
} from '@/lib/growth-documents';

const uuid = z.string().uuid();
const category = z.enum(DOCUMENT_CATEGORIES);
const entityType = z.enum(['prospect', 'project']);

const backTo = (type: 'prospect' | 'project', id: string) =>
  type === 'prospect' ? `/admin/growth-os/prospects/${id}` : `/admin/growth-os/projects/${id}`;

// Refuse document mutations while the identity-safe audit migration is absent.
async function auditReady(db: Awaited<ReturnType<typeof requireOwner>>) {
  const { data, error } = await db.rpc('growth_document_audit_ready');
  return !error && data === true;
}

export async function uploadDocument(formData: FormData) {
  const db = await requireOwner();
  const parsed = z.object({ entity_type: entityType, entity_id: uuid, category }).safeParse({
    entity_type: fields_value(formData, 'entity_type'),
    entity_id: fields_value(formData, 'entity_id'),
    category: fields_value(formData, 'category') || 'other',
  });
  if (!parsed.success) redirect('/admin/growth-os?notice=invalid');
  const { entity_type, entity_id } = parsed.data;
  const back = backTo(entity_type, entity_id);

  if (!(await auditReady(db))) redirect(`${back}?docnotice=save-failed`);
  if (!documentStorageConfigured()) redirect(`${back}?docnotice=storage-missing`);

  const file = formData.get('file');
  if (!(file instanceof File) || file.size === 0) redirect(`${back}?docnotice=missing-file`);
  if (file.size > MAX_DOCUMENT_BYTES) redirect(`${back}?docnotice=too-large`);

  const safeName = sanitizeDocumentFileName(file.name || 'document');
  const contentType = resolveDocumentType(safeName, file.type ?? '');
  if (!contentType || !ALLOWED_DOCUMENT_TYPES.has(contentType))
    redirect(`${back}?docnotice=type-not-allowed`);

  const storagePath = `${entity_type}/${entity_id}/${randomUUID()}-${safeName}`;
  const bytes = new Uint8Array(await file.arrayBuffer());
  const uploaded = await uploadDocumentObject(storagePath, bytes, contentType);
  if (!uploaded.ok) redirect(`${back}?docnotice=upload-failed`);

  const { data: inserted, error } = await db
    .from('growth_documents')
    .insert({
      entity_type,
      entity_id,
      category: parsed.data.category,
      file_name: safeName,
      content_type: contentType,
      size_bytes: file.size,
      storage_path: storagePath,
    })
    .select('id')
    .maybeSingle();
  if (error) {
    // Do not leave an orphaned object behind when the row cannot be recorded.
    await removeDocumentObject(storagePath);
    redirect(`${back}?docnotice=save-failed`);
  }

  // Migration 000006 records the document event in the same transaction as the row.
  // A missing row is not a successful save; remove the uploaded object best-effort.
  if (!inserted?.id) {
    await removeDocumentObject(storagePath);
    redirect(`${back}?docnotice=save-failed`);
  }

  revalidatePath(back);
  redirect(`${back}?docnotice=uploaded`);
}

export async function downloadDocument(formData: FormData) {
  const db = await requireOwner();
  const id = uuid.safeParse(fields_value(formData, 'document_id'));
  if (!id.success) redirect('/admin/growth-os?notice=invalid');

  const { data: document, error } = await db
    .from('growth_documents')
    .select('id,entity_type,entity_id,storage_path,file_name,deleted_at')
    .eq('id', id.data)
    .maybeSingle();
  const back =
    document && !error
      ? backTo(document.entity_type as 'prospect' | 'project', document.entity_id as string)
      : '/admin/growth-os';
  if (error || !document || document.deleted_at) redirect(`${back}?docnotice=download-missing`);

  const url = await createSignedDocumentUrl(document.storage_path, 120);
  if (!url) redirect(`${back}?docnotice=download-failed`);

  // An event denotes authorization, not proof that the signed URL was used.
  // Fail closed when the RPC or its audit write fails; never release the URL.
  const { error: auditError } = await db.rpc('growth_authorize_document_access', {
    p_document: document.id,
  });
  if (auditError) redirect(`${back}?docnotice=download-failed`);

  revalidatePath(back);
  redirect(url);
}

export async function deleteDocument(formData: FormData) {
  const db = await requireOwner();
  const id = uuid.safeParse(fields_value(formData, 'document_id'));
  if (!id.success) redirect('/admin/growth-os?notice=invalid');

  if (!(await auditReady(db))) redirect('/admin/growth-os?docnotice=delete-failed');
  const userId = (await db.auth.getUser()).data.user?.id ?? null;
  const { data: document, error } = await db
    .from('growth_documents')
    .update({ deleted_at: new Date().toISOString(), deleted_by: userId })
    .eq('id', id.data)
    .is('deleted_at', null)
    .select('id,entity_type,entity_id,file_name')
    .maybeSingle();
  const back = document
    ? backTo(document.entity_type as 'prospect' | 'project', document.entity_id as string)
    : '/admin/growth-os';
  if (error || !document) redirect(`${back}?docnotice=delete-failed`);

  // The database trigger records the authenticated actor atomically with deletion.

  revalidatePath(back);
  redirect(`${back}?docnotice=deleted`);
}

function fields_value(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === 'string' ? value : '';
}
