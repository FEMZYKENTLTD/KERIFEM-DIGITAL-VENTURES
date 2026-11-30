import Link from 'next/link';
import { requireOwner } from '@/lib/admin-auth';
import { createTask, toggleTask } from '../task-actions';
import { recommendFollowUps, INTELLIGENCE_DISCLAIMER } from '@/lib/growth/intelligence';
type Task = {
  id: string;
  title: string;
  due_date: string | null;
  status: string;
  growth_prospects: { id: string; name: string } | null;
};
export default async function TasksPage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string }>;
}) {
  const db = await requireOwner();
  const { notice } = await searchParams;
  const fourteenDaysOut = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
  const [tasks, prospects, retentionReviews, sentProposals] = await Promise.all([
    db
      .from('growth_tasks')
      .select('id,title,due_date,status,growth_prospects(id,name)')
      .order('status', { ascending: false })
      .order('due_date', { ascending: true, nullsFirst: false })
      .order('created_at', { ascending: false })
      .limit(100),
    db.from('growth_prospects').select('id,name').order('name').limit(200),
    db
      .from('growth_retention_reviews')
      .select('review_on,next_action,growth_projects(name)')
      .lte('review_on', fourteenDaysOut)
      .order('review_on', { ascending: true })
      .limit(25),
    db
      .from('growth_proposals')
      .select('title,status,updated_at,valid_until')
      .eq('status', 'sent')
      .order('updated_at', { ascending: true })
      .limit(25),
  ]);
  const recommendations = recommendFollowUps({
    tasks: (tasks.data as unknown as Task[] | null) ?? [],
    retentionReviews: (
      (retentionReviews.data ?? []) as unknown as Array<{
        review_on: string;
        next_action: string | null;
        growth_projects: { name: string } | { name: string }[] | null;
      }>
    ).map((review) => ({
      review_on: review.review_on,
      next_action: review.next_action,
      project_name: Array.isArray(review.growth_projects)
        ? (review.growth_projects[0]?.name ?? null)
        : (review.growth_projects?.name ?? null),
    })),
    proposals: (sentProposals.data ?? []) as Array<{
      title: string;
      status: string;
      updated_at: string | null;
      valid_until: string | null;
    }>,
  });
  const recommendationsUnavailable = Boolean(retentionReviews.error ?? sentProposals.error);
  return (
    <div className="growth-content">
      <div className="page-heading">
        <div>
          <div className="kicker">
            <span /> STAY ON TRACK
          </div>
          <h1>
            Follow-up tasks<span className="gold">.</span>
          </h1>
          <p>Keep next steps visible. Tasks are reminders only; they never send emails.</p>
        </div>
      </div>
      {notice && (
        <div
          role="status"
          className={['created', 'updated'].includes(notice) ? 'success-alert' : 'alert'}
        >
          {['created', 'updated'].includes(notice)
            ? 'Task saved.'
            : notice === 'invalid'
              ? 'Select a prospect and enter a valid title and date.'
              : 'Task could not be saved. Check database setup.'}
        </div>
      )}
      {(tasks.error || prospects.error) && (
        <div className="alert" role="alert">
          Tasks are unavailable. Check the GrowthOS intelligence migration and database connection.
        </div>
      )}
      <section className="growth-panel">
        <div className="panel-heading">
          <div>
            <div className="kicker">RECOMMENDED NEXT ACTIONS</div>
            <h2>What needs attention, by evidence</h2>
            <p>{INTELLIGENCE_DISCLAIMER}</p>
          </div>
        </div>
        {recommendationsUnavailable ? (
          <p className="muted">
            Recommendations are partially unavailable — proposal or retention data could not be
            read.
          </p>
        ) : recommendations.length ? (
          <ul className="intel-list">
            {recommendations.map((rec, index) => (
              <li
                key={`${rec.source}-${index}`}
                data-tone={rec.priority === 'high' ? 'watch' : 'neutral'}
              >
                <div className="intel-head">
                  <b>{rec.title}</b>
                  <span className="badge">
                    {rec.priority} priority · {rec.confidence} confidence
                  </span>
                </div>
                <p>{rec.detail}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">
            Nothing needs attention right now — no overdue tasks, due retention reviews, or stale
            sent proposals were found in the recorded data.
          </p>
        )}
      </section>
      <div className="profile-grid">
        <section className="growth-panel">
          <div className="kicker">NEXT STEPS</div>
          <h2>Your tasks</h2>
          <p className="muted">Showing up to 100 tasks, with open tasks first.</p>
          {(tasks.data as unknown as Task[] | null)?.length ? (
            <div className="task-list">
              {(tasks.data as unknown as Task[]).map((t) => (
                <div className="task-row" key={t.id}>
                  <div>
                    <b>{t.title}</b>
                    <p>
                      <Link href={`/admin/growth-os/prospects/${t.growth_prospects?.id}`}>
                        {t.growth_prospects?.name || 'Prospect'}
                      </Link>{' '}
                      · {t.due_date ? `Due ${t.due_date}` : 'No due date'} ·{' '}
                      {t.status === 'done' ? 'Complete' : 'Open'}
                    </p>
                  </div>
                  <form action={toggleTask.bind(null, t.id)}>
                    <input
                      type="hidden"
                      name="status"
                      value={t.status === 'open' ? 'done' : 'open'}
                    />
                    <button className="outline-button">
                      {t.status === 'open' ? 'Mark done' : 'Reopen'}
                    </button>
                  </form>
                </div>
              ))}
            </div>
          ) : (
            <div className="empty-state">
              <b>{tasks.error ? 'Tasks unavailable' : 'No tasks yet'}</b>
              <p>Create a reminder for a prospect to keep your follow-up intentional.</p>
            </div>
          )}
        </section>
        <section className="growth-panel">
          <div className="kicker">CREATE A REMINDER</div>
          <h2>New task</h2>
          <form action={createTask} className="profile-form">
            <label>
              Prospect
              <select name="prospect_id" required defaultValue="">
                <option value="" disabled>
                  Select a prospect
                </option>
                {prospects.data?.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <p className="field-hint">The first 200 businesses alphabetically are shown.</p>
            <label>
              Next step
              <input name="title" required maxLength={180} placeholder="e.g. Review research" />
            </label>
            <label>
              Due date (optional)
              <input name="due_date" type="date" />
            </label>
            <button className="gold-button">Create task</button>
          </form>
        </section>
      </div>
    </div>
  );
}
