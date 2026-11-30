'use server';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireOwner } from '@/lib/admin-auth';

const uuid = () => z.string().uuid();
const str = (max: number) => z.string().trim().max(max);
const money = z
  .string()
  .trim()
  .refine((s) => !s || /^\d+(\.\d{1,2})?$/.test(s), 'Use a plain number, e.g. 2500');
const dateOpt = z
  .string()
  .trim()
  .refine((s) => !s || /^\d{4}-\d{2}-\d{2}$/.test(s), 'Use YYYY-MM-DD');
const logActivity = async (
  db: Awaited<ReturnType<typeof requireOwner>>,
  prospectId: string | null,
  event: string,
  detail: string,
) => {
  if (!prospectId) return;
  try {
    await db.from('growth_activity').insert({
      prospect_id: prospectId,
      actor_id: (await db.auth.getUser()).data.user?.id ?? null,
      event,
      detail,
    });
  } catch {
    // Activity logging must never block the action.
  }
};

/* ── Contacts ─────────────────────────────────────────────────────────── */
const contactSchema = z.object({
  name: str(160).min(1),
  role: str(120),
  email: str(254).refine((s) => !s || z.string().email().safeParse(s).success),
  phone: str(40),
  source: str(300),
  confidence: z.coerce.number().int().min(0).max(100),
  notes: str(2000),
});
export async function addContact(prospectId: string, fields: FormData) {
  const db = await requireOwner();
  if (!uuid().safeParse(prospectId).success) redirect('/admin/growth-os/prospects');
  const path = `/admin/growth-os/prospects/${prospectId}`;
  const parsed = contactSchema.safeParse(Object.fromEntries(fields));
  if (!parsed.success) redirect(`${path}?notice=invalid`);
  const { error } = await db
    .from('growth_contacts')
    .insert({ ...parsed.data, prospect_id: prospectId });
  if (error) redirect(`${path}?notice=failed`);
  await logActivity(
    db,
    prospectId,
    'crm_contact_added',
    `contact:${parsed.data.name.slice(0, 80)}`,
  );
  revalidatePath(path);
  redirect(`${path}?notice=saved`);
}

/* ── Communications ────────────────────────────────────────────────────── */
const communicationSchema = z.object({
  direction: z.enum(['inbound', 'outbound']),
  channel: z.enum(['email', 'phone', 'whatsapp', 'meeting', 'other']),
  summary: str(300).min(1),
  body: str(10000),
  contact_id: z.string().uuid().optional().or(z.literal('')),
  occurred_at: dateOpt,
});
export async function addCommunication(prospectId: string, fields: FormData) {
  const db = await requireOwner();
  if (!uuid().safeParse(prospectId).success) redirect('/admin/growth-os/prospects');
  const path = `/admin/growth-os/prospects/${prospectId}`;
  const parsed = communicationSchema.safeParse(Object.fromEntries(fields));
  if (!parsed.success) redirect(`${path}?notice=invalid`);
  const occurred = parsed.data.occurred_at ? new Date(parsed.data.occurred_at) : new Date();
  const { error } = await db.from('growth_communications').insert({
    prospect_id: prospectId,
    contact_id: parsed.data.contact_id || null,
    direction: parsed.data.direction,
    channel: parsed.data.channel,
    summary: parsed.data.summary,
    body: parsed.data.body,
    occurred_at: Number.isNaN(occurred.getTime())
      ? new Date().toISOString()
      : occurred.toISOString(),
  });
  if (error) redirect(`${path}?notice=failed`);
  await logActivity(
    db,
    prospectId,
    'crm_communication',
    `${parsed.data.direction}:${parsed.data.channel}`,
  );
  revalidatePath(path);
  redirect(`${path}?notice=saved`);
}

/* ── Notes ────────────────────────────────────────────────────────────── */
export async function addNote(prospectId: string, fields: FormData) {
  const db = await requireOwner();
  if (!uuid().safeParse(prospectId).success) redirect('/admin/growth-os/prospects');
  const path = `/admin/growth-os/prospects/${prospectId}`;
  const body = str(5000).safeParse(fields.get('body') || '');
  if (!body.success || !body.data) redirect(`${path}?notice=invalid`);
  const { error } = await db
    .from('growth_notes')
    .insert({ prospect_id: prospectId, body: body.data });
  if (error) redirect(`${path}?notice=failed`);
  await logActivity(db, prospectId, 'crm_note_added', 'note recorded');
  revalidatePath(path);
  redirect(`${path}?notice=saved`);
}

/* ── Opportunities ────────────────────────────────────────────────────── */
const opportunitySchema = z.object({
  name: str(200).min(1),
  service: str(60),
  currency: str(3).toUpperCase().length(3),
  budget_min: money,
  budget_max: money,
  probability: z.coerce.number().int().min(0).max(100),
  expected_close: dateOpt,
  notes: str(4000),
});
export async function addOpportunity(prospectId: string, fields: FormData) {
  const db = await requireOwner();
  if (!uuid().safeParse(prospectId).success) redirect('/admin/growth-os/prospects');
  const path = `/admin/growth-os/prospects/${prospectId}`;
  const parsed = opportunitySchema.safeParse(Object.fromEntries(fields));
  if (!parsed.success) redirect(`${path}?notice=invalid`);
  const min = parsed.data.budget_min ? Number(parsed.data.budget_min) : null;
  const max = parsed.data.budget_max ? Number(parsed.data.budget_max) : null;
  if (min != null && max != null && max < min) redirect(`${path}?notice=invalid`);
  const { error } = await db.from('growth_opportunities').insert({
    prospect_id: prospectId,
    name: parsed.data.name,
    service: parsed.data.service,
    currency: parsed.data.currency,
    budget_min: min,
    budget_max: max,
    probability: parsed.data.probability,
    expected_close: parsed.data.expected_close || null,
    notes: parsed.data.notes,
    stage: 'lead',
    indicative: true, // budgets are guidance ranges, never fixed quotes
  });
  if (error) redirect(`${path}?notice=failed`);
  await logActivity(
    db,
    prospectId,
    'crm_opportunity_created',
    `opportunity:${parsed.data.name.slice(0, 80)}`,
  );
  revalidatePath(path);
  redirect(`${path}?notice=saved`);
}
export async function setOpportunityStage(
  opportunityId: string,
  prospectId: string,
  fields: FormData,
) {
  const db = await requireOwner();
  const stage = String(fields.get('stage') || '');
  const allowed = ['lead', 'qualified', 'discovery', 'proposal', 'negotiation', 'won', 'lost'];
  const path = `/admin/growth-os/prospects/${prospectId}`;
  if (!uuid().safeParse(opportunityId).success || !allowed.includes(stage))
    redirect(`${path}?notice=invalid`);
  const { error } = await db.from('growth_opportunities').update({ stage }).eq('id', opportunityId);
  if (error) redirect(`${path}?notice=failed`);
  await logActivity(db, prospectId, 'crm_opportunity_stage', `stage:${stage}`);
  revalidatePath(path);
  revalidatePath('/admin/growth-os/pipeline');
  redirect(`${path}?notice=saved`);
}

/* ── Proposals ────────────────────────────────────────────────────────── */
const proposalSchema = z.object({
  title: str(200).min(1),
  service: str(60),
  currency: str(3).toUpperCase().length(3),
  budget_min: money,
  budget_max: money,
  scope: str(10000),
  deliverables: str(10000),
  assumptions: str(10000),
  valid_until: dateOpt,
  opportunity_id: z.string().uuid().optional().or(z.literal('')),
});
export async function addProposal(prospectId: string, fields: FormData) {
  const db = await requireOwner();
  if (!uuid().safeParse(prospectId).success) redirect('/admin/growth-os/prospects');
  const path = `/admin/growth-os/prospects/${prospectId}`;
  const parsed = proposalSchema.safeParse(Object.fromEntries(fields));
  if (!parsed.success) redirect(`${path}?notice=invalid`);
  const min = parsed.data.budget_min ? Number(parsed.data.budget_min) : null;
  const max = parsed.data.budget_max ? Number(parsed.data.budget_max) : null;
  if (min != null && max != null && max < min) redirect(`${path}?notice=invalid`);
  const { error } = await db.from('growth_proposals').insert({
    prospect_id: prospectId,
    opportunity_id: parsed.data.opportunity_id || null,
    title: parsed.data.title,
    service: parsed.data.service,
    currency: parsed.data.currency,
    budget_min: min,
    budget_max: max,
    scope: parsed.data.scope,
    deliverables: parsed.data.deliverables,
    assumptions: parsed.data.assumptions,
    valid_until: parsed.data.valid_until || null,
    status: 'draft',
  });
  if (error) redirect(`${path}?notice=failed`);
  await logActivity(
    db,
    prospectId,
    'crm_proposal_created',
    `proposal:${parsed.data.title.slice(0, 80)}`,
  );
  revalidatePath(path);
  redirect(`${path}?notice=saved`);
}
export async function setProposalStatus(proposalId: string, prospectId: string, fields: FormData) {
  const db = await requireOwner();
  const path = `/admin/growth-os/prospects/${prospectId}`;
  const status = String(fields.get('status') || '');
  const revisionNote = str(2000).safeParse(fields.get('revision') || '');
  const allowed = ['draft', 'sent', 'accepted', 'declined', 'expired'];
  if (!uuid().safeParse(proposalId).success || !allowed.includes(status))
    redirect(`${path}?notice=invalid`);
  const { data: existing } = await db
    .from('growth_proposals')
    .select('version')
    .eq('id', proposalId)
    .maybeSingle();
  const currentVersion = existing?.version ?? 1;
  if (revisionNote.success && revisionNote.data) {
    await db.from('growth_proposal_revisions').insert({
      proposal_id: proposalId,
      version: currentVersion,
      summary: revisionNote.data,
    });
  }
  const bump = status === 'sent';
  const { error } = await db
    .from('growth_proposals')
    .update(bump ? { status, version: currentVersion + 1 } : { status })
    .eq('id', proposalId);
  if (error) redirect(`${path}?notice=failed`);
  await logActivity(db, prospectId || null, 'crm_proposal_status', `status:${status}`);
  revalidatePath(path);
  revalidatePath('/admin/growth-os/proposals');
  redirect(`${path}?notice=saved`);
}
export async function createProjectFromProposal(proposalId: string, prospectId: string) {
  const db = await requireOwner();
  const path = `/admin/growth-os/prospects/${prospectId}`;
  if (!uuid().safeParse(proposalId).success) redirect('/admin/growth-os/projects');
  const { data: proposal } = await db
    .from('growth_proposals')
    .select('id,title,service,prospect_id,opportunity_id')
    .eq('id', proposalId)
    .maybeSingle();
  if (!proposal) redirect('/admin/growth-os/projects?notice=failed');
  const { data: project, error } = await db
    .from('growth_projects')
    .insert({
      name: proposal.title,
      prospect_id: proposal.prospect_id,
      opportunity_id: proposal.opportunity_id,
      proposal_id: proposal.id,
      status: 'planning',
    })
    .select('id')
    .single();
  if (error || !project) redirect(`${path}?notice=failed`);
  await db.from('growth_onboarding_checklist').insert({
    project_id: project.id,
    items: [
      { item: 'Proposal accepted and countersigned', done: false },
      { item: 'Deposit / mobilisation invoice agreed', done: false },
      { item: 'Access & credentials received', done: false },
      { item: 'Kick-off call scheduled', done: false },
      { item: 'Success criteria recorded', done: false },
    ],
  });
  await logActivity(
    db,
    proposal.prospect_id,
    'crm_project_created',
    `project:${proposal.title.slice(0, 80)}`,
  );
  revalidatePath('/admin/growth-os/projects');
  redirect(`/admin/growth-os/projects/${project.id}?notice=saved`);
}

/* ── Projects ─────────────────────────────────────────────────────────── */
export async function setProjectStatus(projectId: string, fields: FormData) {
  const db = await requireOwner();
  const status = String(fields.get('status') || '');
  const allowed = ['planning', 'active', 'on_hold', 'delivered', 'closed'];
  const path = `/admin/growth-os/projects/${projectId}`;
  if (!uuid().safeParse(projectId).success || !allowed.includes(status))
    redirect(`${path}?notice=invalid`);
  const { error } = await db.from('growth_projects').update({ status }).eq('id', projectId);
  if (error) redirect(`${path}?notice=failed`);
  revalidatePath(path);
  redirect(`${path}?notice=saved`);
}
export async function setProjectProgress(projectId: string, fields: FormData) {
  const db = await requireOwner();
  const path = `/admin/growth-os/projects/${projectId}`;
  const progress = z.coerce.number().int().min(0).max(100).safeParse(fields.get('progress'));
  if (!uuid().safeParse(projectId).success || !progress.success) redirect(`${path}?notice=invalid`);
  const { error } = await db
    .from('growth_projects')
    .update({ progress: progress.data })
    .eq('id', projectId);
  if (error) redirect(`${path}?notice=failed`);
  revalidatePath(path);
  redirect(`${path}?notice=saved`);
}
export async function addMilestone(projectId: string, fields: FormData) {
  const db = await requireOwner();
  const path = `/admin/growth-os/projects/${projectId}`;
  const title = str(200).safeParse(fields.get('title') || '');
  const due = dateOpt.safeParse(fields.get('due_date') || '');
  if (!uuid().safeParse(projectId).success || !title.success || !title.data || !due.success)
    redirect(`${path}?notice=invalid`);
  const { error } = await db.from('growth_milestones').insert({
    project_id: projectId,
    title: title.data,
    due_date: due.data || null,
  });
  if (error) redirect(`${path}?notice=failed`);
  revalidatePath(path);
  redirect(`${path}?notice=saved`);
}
export async function setMilestoneStatus(milestoneId: string, projectId: string, fields: FormData) {
  const db = await requireOwner();
  const status = String(fields.get('status') || '');
  const path = `/admin/growth-os/projects/${projectId}`;
  if (!['pending', 'in_progress', 'done'].includes(status)) redirect(`${path}?notice=invalid`);
  const { error } = await db.from('growth_milestones').update({ status }).eq('id', milestoneId);
  if (error) redirect(`${path}?notice=failed`);
  revalidatePath(path);
  redirect(`${path}?notice=saved`);
}
export async function addProjectTask(projectId: string, fields: FormData) {
  const db = await requireOwner();
  const path = `/admin/growth-os/projects/${projectId}`;
  const title = str(300).safeParse(fields.get('title') || '');
  const assignee = str(120).safeParse(fields.get('assignee') || '');
  const depends = str(300).safeParse(fields.get('depends_on') || '');
  const due = dateOpt.safeParse(fields.get('due_date') || '');
  if (!uuid().safeParse(projectId).success || !title.success || !title.data || !due.success)
    redirect(`${path}?notice=invalid`);
  const { error } = await db.from('growth_project_tasks').insert({
    project_id: projectId,
    title: title.data,
    assignee: assignee.success ? assignee.data : '',
    depends_on: depends.success ? depends.data : '',
    due_date: due.data || null,
  });
  if (error) redirect(`${path}?notice=failed`);
  revalidatePath(path);
  redirect(`${path}?notice=saved`);
}
export async function setProjectTaskStatus(taskId: string, projectId: string, fields: FormData) {
  const db = await requireOwner();
  const status = String(fields.get('status') || '');
  const path = `/admin/growth-os/projects/${projectId}`;
  if (!['open', 'in_progress', 'done', 'blocked'].includes(status))
    redirect(`${path}?notice=invalid`);
  const { error } = await db.from('growth_project_tasks').update({ status }).eq('id', taskId);
  if (error) redirect(`${path}?notice=failed`);
  revalidatePath(path);
  redirect(`${path}?notice=saved`);
}
export async function toggleOnboardingItem(projectId: string, index: number) {
  const db = await requireOwner();
  const path = `/admin/growth-os/projects/${projectId}`;
  if (!uuid().safeParse(projectId).success || !Number.isInteger(index) || index < 0 || index > 50)
    redirect(`${path}?notice=invalid`);
  const { data } = await db
    .from('growth_onboarding_checklist')
    .select('items')
    .eq('project_id', projectId)
    .maybeSingle();
  if (!data) redirect(`${path}?notice=failed`);
  const items = Array.isArray(data.items)
    ? (data.items as Array<{ item: string; done: boolean }>)
    : [];
  if (!items[index]) redirect(`${path}?notice=invalid`);
  items[index] = { ...items[index], done: !items[index].done };
  const doneCount = items.filter((i) => i.done).length;
  const status =
    doneCount === items.length ? 'complete' : doneCount > 0 ? 'in_progress' : 'pending';
  const { error } = await db
    .from('growth_onboarding_checklist')
    .update({ items, status })
    .eq('project_id', projectId);
  if (error) redirect(`${path}?notice=failed`);
  revalidatePath(path);
  redirect(`${path}?notice=saved`);
}
export async function addRetentionReview(projectId: string, fields: FormData) {
  const db = await requireOwner();
  const path = `/admin/growth-os/projects/${projectId}`;
  const outcome = str(2000).safeParse(fields.get('outcome') || '');
  const next = str(2000).safeParse(fields.get('next_action') || '');
  const reviewOn = dateOpt.safeParse(fields.get('review_on') || '');
  if (
    !uuid().safeParse(projectId).success ||
    !outcome.success ||
    !next.success ||
    !reviewOn.success
  )
    redirect(`${path}?notice=invalid`);
  const { error } = await db.from('growth_retention_reviews').insert({
    project_id: projectId,
    outcome: outcome.data,
    next_action: next.data,
    review_on: reviewOn.data || new Date().toISOString().slice(0, 10),
  });
  if (error) redirect(`${path}?notice=failed`);
  revalidatePath(path);
  redirect(`${path}?notice=saved`);
}
