**STATUS UPDATE (2026-12-01): SUPERSEDED BY IMPLEMENTATION.** This proposal is now implemented in PR #35:
private bucket `growth-os-documents` (10 MB cap, MIME allow-list, no storage policies — bytes only
behind owner-checked short-lived signed URLs), `growth_documents` metadata with entity links
(prospect/project) and categories, soft delete + `growth_document_events` audit history, admin UI
panels on prospect and project pages. The additive migration
`supabase/migrations/20261201000003_document_management.sql` is READY but NOT applied
(owner approval required, including bucket creation). See `docs/acceptance-matrix-2026-12-01.md` items A3/D.

---

# Proposal — GrowthOS document management (needs owner approval)

_Status: PROPOSAL ONLY. Nothing here has been applied. Awaiting owner decisions on storage, scope and cost._

## Why blocked today

- Document management means: upload, list, download, delete files attached to prospects/proposals/projects (briefs, brand assets, signed scopes, handover packs).
- That requires a **storage bucket with RLS**, size limits and a retention policy — none of which exist today. Creating them changes production posture, so it needs explicit owner approval.

## Proposed minimal design (Supabase Storage, already on Pro — no new vendor)

1. One **private** bucket `growth-os-documents` (no public access).
2. Additive migration: `growth_documents` table (id, owner_path, entity_type, entity_id, file_name, content_type, size_bytes, uploaded_by, created_at) + RLS (zero policies → owner/service-role only, matching the lifecycle pattern) + index on (entity_type, entity_id).
3. Server actions: upload (validated: max 10 MB, allow-list of content types, filename sanitisation), list, signed-url download (short-lived), soft delete with audit row.
4. Admin UI: "Documents" panel on prospect and project pages.
5. Cost note: Supabase Pro includes 1 GB storage; documents here are briefs/PDFs, well under that. No new paid service.

## Rollback

`drop table growth_documents;` + delete bucket (empty by then or after export). Additive only.

## Explicitly out of scope without further approval

Client-uploaded documents (public upload surface), e-signatures, document AI/extraction, external sharing links.
