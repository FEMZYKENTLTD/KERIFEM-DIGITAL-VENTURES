import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { z } from 'zod';
import { requireOwner } from '@/lib/admin-auth';
import {
  addMilestone,
  addProjectTask,
  addRetentionReview,
  setMilestoneStatus,
  setProjectProgress,
  setProjectStatus,
  setProjectTaskStatus,
  toggleOnboardingItem,
} from '../../crm-actions';
import DocumentsPanel from '../../components/DocumentsPanel';

export const dynamic = 'force-dynamic';

export default async function ProjectPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const db = await requireOwner();
  const { id } = await params;
  const params2 = await searchParams;
  const notice = typeof params2.notice === 'string' ? params2.notice : undefined;
  const docnotice = typeof params2.docnotice === 'string' ? params2.docnotice : undefined;
  if (!z.string().uuid().safeParse(id).success) notFound();

  const [projectResult, milestonesResult, tasksResult, onboardingResult, retentionResult] =
    await Promise.all([
      db
        .from('growth_projects')
        .select('*, growth_prospects(name), growth_proposals(title,status)')
        .eq('id', id)
        .maybeSingle(),
      db
        .from('growth_milestones')
        .select('*')
        .eq('project_id', id)
        .order('sort_order')
        .order('created_at'),
      db.from('growth_project_tasks').select('*').eq('project_id', id).order('created_at'),
      db.from('growth_onboarding_checklist').select('*').eq('project_id', id).maybeSingle(),
      db
        .from('growth_retention_reviews')
        .select('*')
        .eq('project_id', id)
        .order('review_on', { ascending: false }),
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
        growth_proposals:
          | { title: string; status: string }
          | { title: string; status: string }[]
          | null;
      })
    | null;
  if (!project) notFound();
  const client = Array.isArray(project.growth_prospects)
    ? project.growth_prospects[0]
    : project.growth_prospects;
  const proposal = Array.isArray(project.growth_proposals)
    ? project.growth_proposals[0]
    : project.growth_proposals;
  const milestones = (milestonesResult.data || []) as Array<{
    id: string;
    title: string;
    due_date: string | null;
    status: 'pending' | 'in_progress' | 'done';
  }>;
  const tasks = (tasksResult.data || []) as Array<{
    id: string;
    title: string;
    assignee: string;
    due_date: string | null;
    status: 'open' | 'in_progress' | 'done' | 'blocked';
    depends_on: string;
  }>;
  const onboarding = onboardingResult.data as {
    items: Array<{ item: string; done: boolean }>;
    status: string;
    notes: string;
  } | null;
  const reviews = (retentionResult.data || []) as Array<{
    id: string;
    review_on: string;
    outcome: string;
    next_action: string;
  }>;
  const loadError = Boolean(
    projectResult.error ||
      milestonesResult.error ||
      tasksResult.error ||
      onboardingResult.error ||
      retentionResult.error,
  );

  return (
    <div className="growth-content">
      <Link href="/admin/growth-os/projects" className="back-link">
        <ArrowLeft size={16} /> All projects
      </Link>
      <div className="page-heading">
        <div>
          <div className="kicker">
            <span /> DELIVERY
          </div>
          <h1>
            {project.name}
            <span className="gold">.</span>
          </h1>
          <p>
            {client?.name ? `Client: ${client.name} · ` : ''}
            {proposal ? `From proposal “${proposal.title}” (${proposal.status}) · ` : ''}
            Target: {project.target_on ?? 'not set'}
          </p>
        </div>
        <span style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
          <Link href={`/admin/growth-os/projects/${id}/print`} className="gold-button">
            Client update (print)
          </Link>
          <span className="badge large">{project.status.replace('_', ' ')}</span>
        </span>
      </div>
      {notice === 'saved' && (
        <div role="status" className="success-alert">
          Saved.
        </div>
      )}
      {notice === 'failed' && (
        <div className="alert" role="alert">
          That change could not be saved. Check the database connection.
        </div>
      )}
      {loadError && (
        <div className="alert" role="alert">
          Some delivery records are unavailable. Check the lifecycle migration and connection.
        </div>
      )}

      <div className="crm-grid">
        <div className="growth-panel">
          <div className="kicker">STATUS & PROGRESS</div>
          <h2>Where delivery stands</h2>
          <div className="project-progress" role="img" aria-label={`Progress ${project.progress}%`}>
            <i style={{ width: `${project.progress}%` }} />
          </div>
          <p className="muted">{project.progress}% complete — set by you.</p>
          <form action={setProjectProgress.bind(null, id)} className="stage-form">
            <label>
              Progress %{' '}
              <input
                name="progress"
                type="number"
                min={0}
                max={100}
                defaultValue={project.progress}
              />
            </label>
            <button className="outline-button" type="submit">
              Update
            </button>
          </form>
          <form action={setProjectStatus.bind(null, id)} className="stage-form">
            <select name="status" defaultValue={project.status}>
              {['planning', 'active', 'on_hold', 'delivered', 'closed'].map((status) => (
                <option key={status} value={status}>
                  {status.replace('_', ' ')}
                </option>
              ))}
            </select>
            <button className="outline-button" type="submit">
              Set status
            </button>
          </form>
        </div>

        <div className="growth-panel">
          <div className="kicker">CLIENT ONBOARDING</div>
          <h2>Checklist</h2>
          {onboarding ? (
            <>
              <p className="muted">Status: {onboarding.status}</p>
              <ul className="onboarding-list">
                {onboarding.items.map((item, index) => (
                  <li key={index}>
                    <form action={toggleOnboardingItem.bind(null, id, index)}>
                      <button
                        type="submit"
                        className={item.done ? 'onboarding-item is-done' : 'onboarding-item'}
                      >
                        <span aria-hidden="true">{item.done ? '✓' : '○'}</span> {item.item}
                      </button>
                    </form>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="muted">
              No onboarding checklist yet — one is seeded automatically when a project is created
              from an accepted proposal.
            </p>
          )}
        </div>

        <div className="growth-panel">
          <div className="kicker">MILESTONES</div>
          <h2>Delivery milestones</h2>
          {milestones.length ? (
            <div className="timeline">
              {milestones.map((milestone) => (
                <div key={milestone.id}>
                  <span className="timeline-dot" />
                  <p>
                    <b>{milestone.title}</b>
                    <small>
                      {milestone.due_date ? `due ${milestone.due_date} · ` : ''}
                      {milestone.status}
                    </small>
                  </p>
                  <form
                    action={setMilestoneStatus.bind(null, milestone.id, id)}
                    className="stage-form"
                  >
                    <select name="status" defaultValue={milestone.status}>
                      {['pending', 'in_progress', 'done'].map((status) => (
                        <option key={status} value={status}>
                          {status.replace('_', ' ')}
                        </option>
                      ))}
                    </select>
                    <button className="outline-button" type="submit">
                      Set
                    </button>
                  </form>
                </div>
              ))}
            </div>
          ) : (
            <p className="muted">No milestones yet.</p>
          )}
          <form action={addMilestone.bind(null, id)} className="profile-form crm-form">
            <label>
              Milestone *
              <input name="title" required maxLength={200} placeholder="e.g. Design sign-off" />
            </label>
            <label>
              Due date
              <input name="due_date" type="date" />
            </label>
            <button className="outline-button" type="submit">
              Add milestone
            </button>
          </form>
        </div>

        <div className="growth-panel">
          <div className="kicker">TASKS</div>
          <h2>Delivery tasks</h2>
          {tasks.length ? (
            <div className="timeline">
              {tasks.map((task) => (
                <div key={task.id}>
                  <span className="timeline-dot" />
                  <p>
                    <b>{task.title}</b>
                    <small>
                      {[
                        task.assignee && `owner ${task.assignee}`,
                        task.due_date && `due ${task.due_date}`,
                        task.depends_on && `depends: ${task.depends_on}`,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </small>
                  </p>
                  <form
                    action={setProjectTaskStatus.bind(null, task.id, id)}
                    className="stage-form"
                  >
                    <select name="status" defaultValue={task.status}>
                      {['open', 'in_progress', 'done', 'blocked'].map((status) => (
                        <option key={status} value={status}>
                          {status.replace('_', ' ')}
                        </option>
                      ))}
                    </select>
                    <button className="outline-button" type="submit">
                      Set
                    </button>
                  </form>
                </div>
              ))}
            </div>
          ) : (
            <p className="muted">No tasks yet.</p>
          )}
          <form action={addProjectTask.bind(null, id)} className="profile-form crm-form">
            <label>
              Task *<input name="title" required maxLength={300} />
            </label>
            <div className="form-row">
              <label>
                Assignee
                <input name="assignee" maxLength={120} />
              </label>
              <label>
                Due date
                <input name="due_date" type="date" />
              </label>
            </div>
            <label>
              Depends on
              <input name="depends_on" maxLength={300} placeholder="e.g. Brand assets received" />
            </label>
            <button className="outline-button" type="submit">
              Add task
            </button>
          </form>
        </div>

        {(project.status === 'delivered' || project.status === 'closed') && (
          <div className="growth-panel crm-panel-wide">
            <div className="kicker">COMPLETION RECORD</div>
            <h2>Delivery summary — recorded, not reconstructed</h2>
            <ul className="completion-stats">
              <li>
                <b>
                  {milestones.filter((m) => m.status === 'done').length}/{milestones.length}
                </b>
                milestones done
              </li>
              <li>
                <b>
                  {tasks.filter((t) => t.status === 'done').length}/{tasks.length}
                </b>
                tasks done
              </li>
              <li>
                <b>{onboarding ? onboarding.status.replace('_', ' ') : 'not recorded'}</b>
                onboarding checklist
              </li>
              <li>
                <b>{reviews.length}</b>
                retention review{reviews.length === 1 ? '' : 's'} recorded
              </li>
              <li>
                <b>{project.progress}%</b>
                final recorded progress
              </li>
            </ul>
            <p className="muted" style={{ marginTop: '10px' }}>
              Handover summary generated from recorded milestones, tasks, onboarding and retention
              reviews. Nothing above is estimated. Archive the project (status: closed) once
              handover is complete.
            </p>
          </div>
        )}

        <div className="growth-panel crm-panel-wide">
          <div className="kicker">RETENTION</div>
          <h2>Relationship reviews after delivery</h2>
          {reviews.length ? (
            <div className="timeline">
              {reviews.map((review) => (
                <div key={review.id}>
                  <span className="timeline-dot" />
                  <p>
                    <b>{review.review_on}</b> — {review.outcome || 'review recorded'}
                    {review.next_action ? (
                      <>
                        <br />
                        Next: {review.next_action}
                      </>
                    ) : null}
                  </p>
                </div>
              ))}
            </div>
          ) : (
            <p className="muted">No retention reviews yet.</p>
          )}
          <form action={addRetentionReview.bind(null, id)} className="profile-form crm-form">
            <div className="form-row">
              <label>
                Review date
                <input name="review_on" type="date" />
              </label>
            </div>
            <label>
              Outcome
              <textarea
                name="outcome"
                maxLength={2000}
                rows={2}
                placeholder="How is the client doing with what we delivered?"
              />
            </label>
            <label>
              Next action
              <textarea
                name="next_action"
                maxLength={2000}
                rows={2}
                placeholder="Follow-up, referral ask, support renewal…"
              />
            </label>
            <button className="outline-button" type="submit">
              Record review
            </button>
          </form>
        </div>
      </div>

      <div style={{ marginTop: '1.5rem' }}>
        <DocumentsPanel db={db} entityType="project" entityId={id} notice={docnotice} />
      </div>
    </div>
  );
}
