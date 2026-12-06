import { notFound } from 'next/navigation';
import { z } from 'zod';
import PrintButton from '@/components/admin/PrintButton';
import { requireOwner } from '@/lib/admin-auth';

export const dynamic = 'force-dynamic';

/**
 * Client-facing project status document. Owner-only — the owner prints this to
 * PDF (browser print) and shares it manually. There is deliberately no public
 * or unauthenticated route to this page; no client-side delivery happens here.
 */
export default async function PrintableProjectStatusPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();
  const db = await requireOwner();
  const [projectResult, milestonesResult, tasksResult] = await Promise.all([
    db.from('growth_projects').select('*, growth_prospects(name)').eq('id', id).maybeSingle(),
    db
      .from('growth_milestones')
      .select('title,due_date,status')
      .eq('project_id', id)
      .order('sort_order'),
    db
      .from('growth_project_tasks')
      .select('title,status,due_date')
      .eq('project_id', id)
      .order('created_at'),
  ]);
  const project = projectResult.data as
    | (Record<string, unknown> & {
        name: string;
        status: string;
        progress: number;
        starts_on: string | null;
        target_on: string | null;
        notes: string;
        growth_prospects: { name: string } | { name: string }[] | null;
      })
    | null;
  if (!project) notFound();
  const prospect = project.growth_prospects;
  const client = Array.isArray(prospect) ? prospect[0] : prospect;
  const milestones = (milestonesResult.data ?? []) as Array<{
    title: string;
    due_date: string | null;
    status: string;
  }>;
  const tasks = (tasksResult.data ?? []) as Array<{
    title: string;
    status: string;
    due_date: string | null;
  }>;
  const today = new Date().toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  const statusLabel: Record<string, string> = {
    planning: 'Planning',
    active: 'In progress',
    on_hold: 'On hold',
    delivered: 'Delivered',
    closed: 'Closed',
  };
  return (
    <div className="growth-content">
      <div className="print-hidden" style={{ marginBottom: '12px' }}>
        <PrintButton label="Print / Save as PDF" />
      </div>
      <article className="print-sheet">
        <header>
          <h1>KERIFEM DIGITAL VENTURES</h1>
          <div className="print-meta">
            <span>Project status update</span>
            <span>Date: {today}</span>
            {client?.name ? <span>Client: {client.name}</span> : null}
            <span>Project: {project.name}</span>
          </div>
        </header>
        <h2>Where things stand</h2>
        <p>
          Status: <b>{statusLabel[project.status] ?? project.status}</b> · Progress{' '}
          {typeof project.progress === 'number' ? `${project.progress}%` : '—'}
          {project.starts_on ? ` · Started ${project.starts_on}` : ''}
          {project.target_on ? ` · Target ${project.target_on}` : ''}
        </p>
        {project.notes ? (
          <>
            <h2>Notes</h2>
            <p style={{ whiteSpace: 'pre-wrap' }}>{project.notes}</p>
          </>
        ) : null}
        <h2>Milestones</h2>
        {milestones.length ? (
          <ul>
            {milestones.map((m, i) => (
              <li key={i}>
                {m.status === 'done' ? '☑' : '☐'} {m.title}
                {m.due_date ? ` — target ${m.due_date}` : ''} ({m.status.replace('_', ' ')})
              </li>
            ))}
          </ul>
        ) : (
          <p>Milestones to be agreed at the next working session.</p>
        )}
        <h2>Current workstreams</h2>
        {tasks.length ? (
          <ul>
            {tasks.map((t, i) => (
              <li key={i}>
                {t.title} — {t.status.replace('_', ' ')}
                {t.due_date ? ` (due ${t.due_date})` : ''}
              </li>
            ))}
          </ul>
        ) : (
          <p>No active tasks recorded.</p>
        )}
        <div className="print-status-line">
          This update reflects work recorded to date. Questions or change requests go to your
          project contact at KERIFEM DIGITAL VENTURES; changes to scope are agreed in writing before
          they start.
        </div>
        <footer className="print-footer">
          KERIFEM DIGITAL VENTURES · kerifemdigitalventures@gmail.com ·
          kerifem-digital-ventures.vercel.app · Status as of {today}.
        </footer>
      </article>
    </div>
  );
}
