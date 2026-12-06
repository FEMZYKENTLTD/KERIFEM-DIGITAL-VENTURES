import { FileText, Upload } from 'lucide-react';
import type { requireOwner } from '@/lib/admin-auth';
import {
  DOCUMENT_CATEGORIES,
  documentCategoryLabel,
  formatDocumentSize,
  type DocumentEntityType,
} from '@/lib/growth-documents';
import { deleteDocument, downloadDocument, uploadDocument } from '../document-actions';

type Db = Awaited<ReturnType<typeof requireOwner>>;

const docnoticeText = (notice?: string) => {
  switch (notice) {
    case 'uploaded':
      return { ok: true, text: 'Document uploaded.' };
    case 'deleted':
      return { ok: true, text: 'Document removed (soft delete — audit retained).' };
    case 'storage-missing':
      return { ok: false, text: 'Storage is not configured for this deployment.' };
    case 'missing-file':
      return { ok: false, text: 'Choose a file to upload.' };
    case 'too-large':
      return { ok: false, text: 'That file is larger than 10 MB.' };
    case 'type-not-allowed':
      return {
        ok: false,
        text: 'That file type is not allowed (PDF, Office, common images, plain text, CSV, markdown).',
      };
    case 'upload-failed':
      return {
        ok: false,
        text: 'Upload to private storage failed. Check the bucket and migration.',
      };
    case 'save-failed':
      return { ok: false, text: 'The file was stored but its record failed; nothing was kept.' };
    case 'download-missing':
      return { ok: false, text: 'That document no longer exists.' };
    case 'download-failed':
      return { ok: false, text: 'A secure link could not be created. Try again.' };
    case 'delete-failed':
      return { ok: false, text: 'That document could not be deleted.' };
    default:
      return null;
  }
};

const ACCEPT = '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.png,.jpg,.jpeg,.webp,.gif,.txt,.csv,.md';

/**
 * Server-rendered document panel. Used on prospect and project detail pages.
 * All bytes flow through short-lived signed URLs after an owner check — the
 * bucket is private and never exposed directly.
 */
export default async function DocumentsPanel({
  db,
  entityType,
  entityId,
  notice,
}: {
  db: Db;
  entityType: DocumentEntityType;
  entityId: string;
  notice?: string;
}) {
  const banner = docnoticeText(notice);
  const { data: documents, error } = await db
    .from('growth_documents')
    .select('id,file_name,category,content_type,size_bytes,created_at')
    .eq('entity_type', entityType)
    .eq('entity_id', entityId)
    .is('deleted_at', null)
    .order('created_at', { ascending: false })
    .limit(50);
  const rows = (documents ?? []) as Array<{
    id: string;
    file_name: string;
    category: string;
    content_type: string;
    size_bytes: number;
    created_at: string;
  }>;

  return (
    <section className="growth-panel">
      <div className="panel-heading">
        <div>
          <div className="kicker">DOCUMENTS</div>
          <h2>Client documents</h2>
          <p className="muted">
            Private storage only. 10 MB limit, PDF/Office/images/text allowed. Deleting keeps an
            audit record.
          </p>
        </div>
      </div>

      {banner && (
        <div role="status" className={banner.ok ? 'success-alert' : 'alert'}>
          {banner.text}
        </div>
      )}
      {error && (
        <div className="alert" role="alert">
          Documents are unavailable until migration{' '}
          <code>20261201000003_document_management.sql</code> is applied (owner approval required).
        </div>
      )}

      <form action={uploadDocument} encType="multipart/form-data" className="profile-form">
        <input type="hidden" name="entity_type" value={entityType} />
        <input type="hidden" name="entity_id" value={entityId} />
        <label>
          Category
          <select name="category" defaultValue="brief">
            {DOCUMENT_CATEGORIES.map((value) => (
              <option key={value} value={value}>
                {documentCategoryLabel(value)}
              </option>
            ))}
          </select>
        </label>
        <label>
          File
          <input type="file" name="file" required accept={ACCEPT} />
        </label>
        <button className="gold-button" type="submit">
          <Upload size={15} aria-hidden="true" /> Upload document
        </button>
      </form>

      {!error &&
        (rows.length === 0 ? (
          <p className="muted" style={{ marginTop: '0.75rem' }}>
            No documents yet. Briefs, signed scopes and handover packs belong here.
          </p>
        ) : (
          <div className="doc-list">
            {rows.map((row) => (
              <div className="doc-row" key={row.id}>
                <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
                  <FileText size={18} aria-hidden="true" />
                  <div>
                    <b>{row.file_name}</b>
                    <p>
                      {documentCategoryLabel(row.category)} ·{' '}
                      <span className="doc-size">{formatDocumentSize(row.size_bytes)}</span> ·{' '}
                      {new Date(row.created_at).toISOString().slice(0, 10)}
                    </p>
                  </div>
                </div>
                <div className="doc-actions">
                  <form action={downloadDocument} data-form="download">
                    <input type="hidden" name="document_id" value={row.id} />
                    <button className="outline-button" type="submit">
                      Download
                    </button>
                  </form>
                  <form action={deleteDocument} data-form="delete">
                    <input type="hidden" name="document_id" value={row.id} />
                    <button className="outline-button" type="submit">
                      Delete
                    </button>
                  </form>
                </div>
              </div>
            ))}
          </div>
        ))}
    </section>
  );
}
