import { requireOwner } from '@/lib/admin-auth';

/**
 * Shared loader for the proposal detail and print views.
 * Owner-only; returns the proposal, the prospect it was prepared for and the
 * recorded revision history (newest last). Never exposes anything publicly.
 */
export type ProposalDocument = {
  id: string;
  title: string;
  service: string;
  currency: string;
  budget_min: number | null;
  budget_max: number | null;
  scope: string;
  deliverables: string;
  assumptions: string;
  status: string;
  version: number;
  valid_until: string | null;
  updated_at: string | null;
  created_at: string | null;
  clientName: string | null;
  clientIndustry: string | null;
  clientLocation: string | null;
  revisions: Array<{ version: number; summary: string; created_at: string | null }>;
};

export async function loadProposalDocument(id: string): Promise<ProposalDocument | null> {
  const db = await requireOwner();
  const [proposalResult, revisionsResult] = await Promise.all([
    db
      .from('growth_proposals')
      .select(
        'id,title,service,currency,budget_min,budget_max,scope,deliverables,assumptions,status,version,valid_until,updated_at,created_at,growth_prospects(name,industry,location)',
      )
      .eq('id', id)
      .maybeSingle(),
    db
      .from('growth_proposal_revisions')
      .select('version,summary,created_at')
      .eq('proposal_id', id)
      .order('version', { ascending: true }),
  ]);
  const row = proposalResult.data as Record<string, unknown> | null;
  if (!row) return null;
  const prospect = row.growth_prospects as
    | { name?: string | null; industry?: string | null; location?: string | null }
    | { name?: string | null; industry?: string | null; location?: string | null }[]
    | null;
  const client = Array.isArray(prospect) ? prospect[0] : prospect;
  return {
    id: String(row.id),
    title: String(row.title ?? ''),
    service: String(row.service ?? ''),
    currency: String(row.currency ?? 'USD'),
    budget_min: (row.budget_min as number | null) ?? null,
    budget_max: (row.budget_max as number | null) ?? null,
    scope: String(row.scope ?? ''),
    deliverables: String(row.deliverables ?? ''),
    assumptions: String(row.assumptions ?? ''),
    status: String(row.status ?? 'draft'),
    version: Number(row.version ?? 1),
    valid_until: (row.valid_until as string | null) ?? null,
    updated_at: (row.updated_at as string | null) ?? null,
    created_at: (row.created_at as string | null) ?? null,
    clientName: client?.name ?? null,
    clientIndustry: client?.industry ?? null,
    clientLocation: client?.location ?? null,
    revisions: ((revisionsResult.data ?? []) as Array<Record<string, unknown>>).map((rev) => ({
      version: Number(rev.version ?? 0),
      summary: String(rev.summary ?? ''),
      created_at: (rev.created_at as string | null) ?? null,
    })),
  };
}
