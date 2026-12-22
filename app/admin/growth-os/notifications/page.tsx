import Link from 'next/link';
import { CheckCheck, Inbox } from 'lucide-react';
import { requireOwner } from '@/lib/admin-auth';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  assigneeLabel,
  fetchNotificationPreferences,
  fetchNotifications,
  fetchRecentAssignments,
  fetchTaskTitles,
} from '@/lib/growth-notifications';
import {
  generateDueNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  saveNotificationPreferences,
} from '../task-actions';
import { formatSubmissionTime } from '@/lib/submission-time';

const noticeText = (notice?: string, count?: string) => {
  if (notice === 'prefs-saved') return { ok: true, text: 'Notification preferences saved.' };
  if (notice === 'prefs-failed')
    return {
      ok: false,
      text: 'Preferences could not be saved. Check that migration 20261220124951_task_assignment_notifications has been applied.',
    };
  if (notice === 'preferences-missing')
    return {
      ok: false,
      text: 'Preferences are unavailable. Apply migration 20261220124951_task_assignment_notifications (owner approval) first.',
    };
  if (notice === 'due-recorded')
    return { ok: true, text: `Recorded ${count ?? '0'} due/overdue notification(s).` };
  if (notice === 'sweep-failed')
    return {
      ok: false,
      text: 'Due/overdue alert sweep failed. Check the tasks table and migration.',
    };
  if (notice === 'updated') return { ok: true, text: 'Notification updated.' };
  if (notice === 'failed') return { ok: false, text: 'Notification could not be updated.' };
  if (notice === 'invalid') return { ok: false, text: 'That request was not valid.' };
  return null;
};

export const dynamic = 'force-dynamic';

export default async function NotificationsPage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string; count?: string }>;
}) {
  const db = await requireOwner();
  const { notice, count } = await searchParams;
  const banner = noticeText(notice, count);

  const [preferences, notifications, assignments] = await Promise.all([
    fetchNotificationPreferences(db),
    fetchNotifications(db, 50),
    fetchRecentAssignments(db, 15),
  ]);
  const assignmentTaskTitles = assignments
    ? await fetchTaskTitles(db, [...new Set(assignments.map((row) => row.task_id))])
    : null;
  const unread = notifications?.filter((n) => !n.read_at).length ?? null;
  const prefs = preferences ?? DEFAULT_NOTIFICATION_PREFERENCES;

  return (
    <div className="growth-content">
      <div className="page-heading">
        <div>
          <div className="kicker">
            <span /> IN-APP ONLY
          </div>
          <h1>
            Notifications<span className="gold">.</span>
          </h1>
          <p>
            Everything below stays inside your workspace. No email, SMS or push is sent — the email
            digest remains off until you explicitly approve it.
          </p>
        </div>
        {unread !== null && unread > 0 && (
          <form action={markAllNotificationsRead}>
            <button className="outline-button">
              <CheckCheck size={15} aria-hidden="true" /> Mark all read ({unread})
            </button>
          </form>
        )}
      </div>

      {banner && (
        <div role="status" className={banner.ok ? 'success-alert' : 'alert'}>
          {banner.text}
        </div>
      )}

      {(!preferences || !notifications) && (
        <div className="alert" role="alert">
          Notifications storage is unavailable. The pages and actions keep working; apply migration{' '}
          <code>20261220124951_task_assignment_notifications.sql</code> (owner approval required) to
          enable in-app notifications.
        </div>
      )}

      <div className="profile-grid">
        <section className="growth-panel">
          <div className="kicker">PREFERENCES</div>
          <h2>Notification preferences</h2>
          <p className="muted">
            Stored once for your owner workspace (singleton record). Changes apply to future
            notifications only.
          </p>
          <form action={saveNotificationPreferences} className="profile-form">
            <label className="check-row">
              <input type="checkbox" name="in_app_enabled" defaultChecked={prefs.in_app_enabled} />{' '}
              In-app notifications enabled (master switch)
            </label>
            <label className="check-row">
              <input
                type="checkbox"
                name="assignment_alert"
                defaultChecked={prefs.assignment_alert}
              />{' '}
              Task assigned or status changed
            </label>
            <label className="check-row">
              <input
                type="checkbox"
                name="due_today_alert"
                defaultChecked={prefs.due_today_alert}
              />{' '}
              Task due today
            </label>
            <label className="check-row">
              <input type="checkbox" name="overdue_alert" defaultChecked={prefs.overdue_alert} />{' '}
              Task overdue
            </label>
            <label className="check-row" aria-disabled="true">
              <input type="checkbox" name="email_digest" disabled={true} /> Email digest (disabled —
              requires your explicit approval of a sending channel; nothing is sent)
            </label>
            <button className="gold-button" type="submit">
              Save preferences
            </button>
          </form>
          <hr />
          <p className="muted">
            Due and overdue alerts are recorded when you create the task, or when you press the
            button below. A daily automated sweep would need a scheduling decision (cron) — not
            enabled, nothing runs in the background.
          </p>
          <form action={generateDueNotifications}>
            <button className="outline-button" type="submit">
              Record due/overdue alerts now
            </button>
          </form>
        </section>

        <section className="growth-panel">
          <div className="kicker">RECENT ({notifications?.length ?? 0})</div>
          <h2>Inbox</h2>
          {notifications === null ? (
            <p className="muted">Unavailable until the migration is applied.</p>
          ) : notifications.length === 0 ? (
            <div className="empty-state">
              <b>Nothing yet</b>
              <p>
                Assign a task, change its status, or press “Record due/overdue alerts now” and it
                will appear here.
              </p>
            </div>
          ) : (
            <div className="task-list">
              {notifications.map((item) => (
                <div
                  className="task-row"
                  key={item.id}
                  data-unread={item.read_at ? undefined : 'true'}
                >
                  <div>
                    <b>{item.title}</b>
                    <p>
                      {item.body ? `${item.body} · ` : ''}
                      {formatSubmissionTime(item.created_at)}
                      {item.read_at ? ' · read' : ' · unread'}
                    </p>
                    {item.link && (
                      <p>
                        <Link href={item.link}>Open →</Link>
                      </p>
                    )}
                  </div>
                  <form action={markNotificationRead.bind(null, item.id)}>
                    <input type="hidden" name="read" value={item.read_at ? 'false' : 'true'} />
                    <button className="outline-button" type="submit">
                      {item.read_at ? 'Mark unread' : 'Mark read'}
                    </button>
                  </form>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <section className="growth-panel" style={{ marginTop: '1.5rem' }}>
        <div className="kicker">ASSIGNMENT HISTORY</div>
        <h2>Who got what, and when</h2>
        <p className="muted">Latest 15 assignment events across all tasks (append-only).</p>
        {assignments === null ? (
          <p className="muted">Assignment history unavailable until the migration is applied.</p>
        ) : assignments.length === 0 ? (
          <p className="muted">No assignments recorded yet.</p>
        ) : (
          <div className="task-list">
            {assignments.map((row) => (
              <div className="task-row" key={row.id}>
                <div>
                  <b>{assigneeLabel(row.assignee)}</b>
                  <p>
                    {assignmentTaskTitles?.get(row.task_id) ?? 'Task'} ·{' '}
                    {formatSubmissionTime(row.created_at)}
                    {row.note ? ` · ${row.note}` : ''}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <p className="muted" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
        <Inbox size={16} aria-hidden="true" /> In-app notifications only — nothing here sends email,
        SMS or WhatsApp.
      </p>
    </div>
  );
}
