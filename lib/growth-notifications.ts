/**
 * Shared server-side helpers for GrowthOS task assignment & in-app notifications.
 *
 * Everything here is best-effort against a database that may not yet carry
 * migration 20261220124951_task_assignment_notifications (PR #35 review gate): every reader returns null on
 * error so pages/layouts degrade to "unavailable" states instead of crashing.
 * Server actions perform their side effects inside try/catch — task creation
 * must succeed even if the notification tables are missing.
 */
import 'server-only';
import type { requireOwner } from '@/lib/admin-auth';

type Db = Awaited<ReturnType<typeof requireOwner>>;

export const TASK_ASSIGNEES = ['owner', 'client', 'partner', 'contractor'] as const;
export type TaskAssignee = (typeof TASK_ASSIGNEES)[number];
export const assigneeLabel = (value: string): string =>
  ({ owner: 'Owner', client: 'Client', partner: 'Partner', contractor: 'Contractor' })[value] ??
  value;

export const TASK_PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];
export const priorityLabel = (value: string): string =>
  ({ low: 'Low', normal: 'Normal', high: 'High', urgent: 'Urgent' })[value] ?? value;

export const TASK_STATUSES = ['open', 'in_progress', 'done', 'cancelled'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
export const taskStatusLabel = (value: string): string =>
  ({ open: 'Open', in_progress: 'In progress', done: 'Done', cancelled: 'Cancelled' })[value] ??
  value;

export type NotificationRow = {
  id: string;
  kind: 'task_assigned' | 'task_due' | 'task_overdue' | 'task_status' | 'system';
  title: string;
  body: string;
  link: string;
  task_id: string | null;
  read_at: string | null;
  created_at: string;
};

export type NotificationPreferences = {
  in_app_enabled: boolean;
  assignment_alert: boolean;
  due_today_alert: boolean;
  overdue_alert: boolean;
  email_digest: boolean;
};

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  in_app_enabled: true,
  assignment_alert: true,
  due_today_alert: true,
  overdue_alert: true,
  // Never seeded true — the 2026-12-01 review gate requires explicit owner approval
  // before any email channel is enabled.
  email_digest: false,
};

const PREFERENCE_COLUMNS =
  'in_app_enabled,assignment_alert,due_today_alert,overdue_alert,email_digest';

/** Preferences for the singleton owner row; null when the migration is absent. */
export async function fetchNotificationPreferences(
  db: Db,
): Promise<NotificationPreferences | null> {
  try {
    const { data, error } = await db
      .from('growth_notification_preferences')
      .select(PREFERENCE_COLUMNS)
      .eq('id', 1)
      .maybeSingle();
    if (error) return null;
    return (data as NotificationPreferences | null) ?? { ...DEFAULT_NOTIFICATION_PREFERENCES };
  } catch {
    return null;
  }
}

/** Unread in-app notifications; null when unavailable (migration pending). */
export async function fetchUnreadNotificationCount(db: Db): Promise<number | null> {
  try {
    const { count, error } = await db
      .from('growth_notifications')
      .select('*', { count: 'exact', head: true })
      .is('read_at', null);
    if (error) return null;
    return count ?? 0;
  } catch {
    return null;
  }
}

export async function fetchNotifications(db: Db, limit = 50): Promise<NotificationRow[] | null> {
  try {
    const { data, error } = await db
      .from('growth_notifications')
      .select('id,kind,title,body,link,task_id,read_at,created_at')
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error) return null;
    return (data as NotificationRow[] | null) ?? [];
  } catch {
    return null;
  }
}

export type AssignmentRow = {
  id: string;
  task_id: string;
  assignee: string;
  note: string;
  created_at: string;
};

export async function fetchRecentAssignments(db: Db, limit = 15): Promise<AssignmentRow[] | null> {
  try {
    const { data, error } = await db
      .from('growth_task_assignments')
      .select('id,task_id,assignee,note,created_at')
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error) return null;
    return (data as AssignmentRow[] | null) ?? [];
  } catch {
    return null;
  }
}

export async function fetchTaskTitles(
  db: Db,
  taskIds: string[],
): Promise<Map<string, string> | null> {
  if (taskIds.length === 0) return new Map();
  try {
    const { data, error } = await db.from('growth_tasks').select('id,title').in('id', taskIds);
    if (error) return null;
    return new Map(
      ((data as Array<{ id: string; title: string }> | null) ?? []).map((row) => [
        row.id,
        row.title,
      ]),
    );
  } catch {
    return null;
  }
}

/**
 * Insert an in-app notification honouring the singleton preferences
 * (master switch + per-kind toggles). Returns true when a row was written.
 * Missing tables → false; never throws.
 */
export async function createNotification(
  db: Db,
  kind: NotificationRow['kind'],
  input: { title: string; body?: string; link?: string; taskId?: string | null },
): Promise<boolean> {
  const preferences = await fetchNotificationPreferences(db);
  if (!preferences || !preferences.in_app_enabled) return false;
  if ((kind === 'task_assigned' || kind === 'task_status') && !preferences.assignment_alert)
    return false;
  if (kind === 'task_due' && !preferences.due_today_alert) return false;
  if (kind === 'task_overdue' && !preferences.overdue_alert) return false;
  const { error } = await db.from('growth_notifications').insert({
    kind,
    title: input.title.slice(0, 200),
    body: (input.body ?? '').slice(0, 1000),
    link: input.link ?? '',
    task_id: input.taskId ?? null,
  });
  return !error;
}

/** Append-only assignment history; never throws. */
export async function recordAssignment(
  db: Db,
  input: { taskId: string; assignee: string; assignedBy?: string | null; note?: string },
): Promise<void> {
  try {
    await db.from('growth_task_assignments').insert({
      task_id: input.taskId,
      assignee: input.assignee,
      assigned_by: input.assignedBy ?? null,
      note: (input.note ?? '').slice(0, 500),
    });
  } catch {
    // History must never block the action.
  }
}
