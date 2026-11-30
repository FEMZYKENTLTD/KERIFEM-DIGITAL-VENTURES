'use server';
import { z } from 'zod';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { requireOwner } from '@/lib/admin-auth';
import {
  TASK_ASSIGNEES,
  TASK_PRIORITIES,
  TASK_STATUSES,
  assigneeLabel,
  createNotification,
  fetchNotificationPreferences,
  recordAssignment,
  taskStatusLabel,
} from '@/lib/growth-notifications';

const uuid = z.string().uuid();
const date = z
  .string()
  .refine(
    (v) =>
      !v ||
      (/^\d{4}-\d{2}-\d{2}$/.test(v) &&
        !Number.isNaN(Date.parse(v)) &&
        new Date(v).toISOString().slice(0, 10) === v),
  );
const assignee = z.enum(TASK_ASSIGNEES);
const priority = z.enum(TASK_PRIORITIES);
const status = z.enum(TASK_STATUSES);

const actorId = async (db: Awaited<ReturnType<typeof requireOwner>>) =>
  (await db.auth.getUser()).data.user?.id ?? null;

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
      actor_id: await actorId(db),
      event,
      detail: detail.slice(0, 2000),
    });
  } catch {
    // Activity logging must never block the action.
  }
};

const today = () => new Date().toISOString().slice(0, 10);

export async function createTask(fields: FormData) {
  const db = await requireOwner();
  const parsed = z
    .object({
      prospect_id: uuid,
      title: z.string().trim().min(1).max(180),
      due_date: date,
      assignee,
      priority,
    })
    .safeParse({
      ...Object.fromEntries(fields),
      assignee: fields.get('assignee') || 'owner',
      priority: fields.get('priority') || 'normal',
    });
  if (!parsed.success) redirect('/admin/growth-os/tasks?notice=invalid');
  const { data, error } = await db
    .from('growth_tasks')
    .insert({
      prospect_id: parsed.data.prospect_id,
      title: parsed.data.title,
      due_date: parsed.data.due_date || null,
      assignee: parsed.data.assignee,
      priority: parsed.data.priority,
    })
    .select('id,prospect_id,title,due_date,assignee,priority')
    .single();
  if (error || !data) redirect('/admin/growth-os/tasks?notice=failed');

  const actor = await actorId(db);
  // Side effects are best-effort: the task exists even if the notification
  // migration has not been applied yet.
  try {
    await recordAssignment(db, {
      taskId: data.id,
      assignee: data.assignee,
      assignedBy: actor,
      note: 'Initial assignment',
    });
    await createNotification(db, 'task_assigned', {
      title: `Task assigned to ${assigneeLabel(data.assignee)}`,
      body: data.title,
      link: '/admin/growth-os/tasks',
      taskId: data.id,
    });
    const due = data.due_date;
    if (due && due <= today()) {
      await createNotification(db, due === today() ? 'task_due' : 'task_overdue', {
        title: due === today() ? 'Task due today' : 'Task overdue',
        body: `${data.title} — due ${due}`,
        link: '/admin/growth-os/tasks',
        taskId: data.id,
      });
    }
    await logActivity(
      db,
      data.prospect_id,
      'task_created',
      `Task "${data.title}" → ${assigneeLabel(data.assignee)} (${data.priority} priority${
        data.due_date ? `, due ${data.due_date}` : ''
      })`,
    );
  } catch {
    // Never fail task creation on a notification/history problem.
  }

  revalidatePath('/admin/growth-os', 'layout');
  redirect('/admin/growth-os/tasks?notice=created');
}

export async function setTaskStatus(id: string, fields: FormData) {
  const db = await requireOwner();
  const next = status.safeParse(fields.get('status'));
  if (!uuid.safeParse(id).success || !next.success)
    redirect('/admin/growth-os/tasks?notice=invalid');
  const closing = next.data === 'done' || next.data === 'cancelled';
  const { data, error } = await db
    .from('growth_tasks')
    .update({
      status: next.data,
      closed_at: closing ? new Date().toISOString() : null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
    .select('id,prospect_id,title,status')
    .maybeSingle();
  if (error || !data) redirect('/admin/growth-os/tasks?notice=failed');

  try {
    await createNotification(db, 'task_status', {
      title: `Task ${taskStatusLabel(data.status).toLowerCase()}`,
      body: data.title,
      link: '/admin/growth-os/tasks',
      taskId: data.id,
    });
    await logActivity(
      db,
      data.prospect_id,
      'task_status_changed',
      `Task "${data.title}" → ${taskStatusLabel(data.status)}`,
    );
  } catch {
    // Never fail the status change on a notification problem.
  }

  revalidatePath('/admin/growth-os', 'layout');
  redirect('/admin/growth-os/tasks?notice=updated');
}

export async function assignTask(id: string, fields: FormData) {
  const db = await requireOwner();
  const next = assignee.safeParse(fields.get('assignee'));
  if (!uuid.safeParse(id).success || !next.success)
    redirect('/admin/growth-os/tasks?notice=invalid');
  const { data, error } = await db
    .from('growth_tasks')
    .update({ assignee: next.data, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select('id,prospect_id,title,assignee')
    .maybeSingle();
  if (error || !data) redirect('/admin/growth-os/tasks?notice=failed');

  try {
    const actor = await actorId(db);
    await recordAssignment(db, {
      taskId: data.id,
      assignee: data.assignee,
      assignedBy: actor,
      note: 'Reassigned',
    });
    await createNotification(db, 'task_assigned', {
      title: `Task assigned to ${assigneeLabel(data.assignee)}`,
      body: data.title,
      link: '/admin/growth-os/tasks',
      taskId: data.id,
    });
    await logActivity(
      db,
      data.prospect_id,
      'task_assigned',
      `Task "${data.title}" → ${assigneeLabel(data.assignee)}`,
    );
  } catch {
    // Never fail the reassignment on a notification problem.
  }

  revalidatePath('/admin/growth-os', 'layout');
  redirect('/admin/growth-os/tasks?notice=updated');
}

/** Kept for compatibility with existing forms; delegates to setTaskStatus. */
export async function toggleTask(id: string, fields: FormData) {
  const requested = z.enum(['open', 'done']).safeParse(fields.get('status'));
  const form = new FormData();
  form.set('status', requested.success ? requested.data : 'open');
  return setTaskStatus(id, form);
}

export async function generateDueNotifications() {
  const db = await requireOwner();
  const now = today();
  const preferences = await fetchNotificationPreferences(db);
  if (!preferences || !preferences.in_app_enabled)
    redirect('/admin/growth-os/notifications?notice=preferences-missing');

  const { data: dueTasks, error } = await db
    .from('growth_tasks')
    .select('id,title,due_date')
    .in('status', ['open', 'in_progress'])
    .not('due_date', 'is', null)
    .lte('due_date', now)
    .limit(100);
  if (error) redirect('/admin/growth-os/notifications?notice=sweep-failed');

  // De-duplicate: skip tasks that already carry an unread due/overdue notification.
  const { data: pending } = await db
    .from('growth_notifications')
    .select('task_id,kind')
    .in('kind', ['task_due', 'task_overdue'])
    .is('read_at', null)
    .not('task_id', 'is', null)
    .limit(500);
  const alreadyOpen = new Set(
    ((pending as Array<{ task_id: string; kind: string }> | null) ?? []).map(
      (row) => `${row.task_id}:${row.kind}`,
    ),
  );

  let recorded = 0;
  for (const task of (dueTasks ?? []) as Array<{ id: string; title: string; due_date: string }>) {
    const overdue = task.due_date < now;
    const kind = overdue ? 'task_overdue' : 'task_due';
    if (overdue ? !preferences.overdue_alert : !preferences.due_today_alert) continue;
    if (alreadyOpen.has(`${task.id}:${kind}`)) continue;
    const wrote = await createNotification(db, kind, {
      title: overdue ? 'Task overdue' : 'Task due today',
      body: `${task.title} — due ${task.due_date}`,
      link: '/admin/growth-os/tasks',
      taskId: task.id,
    });
    if (wrote) recorded += 1;
  }
  revalidatePath('/admin/growth-os/notifications');
  redirect(`/admin/growth-os/notifications?notice=due-recorded&count=${recorded}`);
}

export async function saveNotificationPreferences(fields: FormData) {
  const db = await requireOwner();
  const bool = (name: string) => fields.get(name) === 'on';
  // email_digest is intentionally NOT taken from the form: enabling any email
  // channel requires explicit owner approval (PR #35 review gate).
  const preferences = {
    in_app_enabled: bool('in_app_enabled'),
    assignment_alert: bool('assignment_alert'),
    due_today_alert: bool('due_today_alert'),
    overdue_alert: bool('overdue_alert'),
    email_digest: false,
    updated_at: new Date().toISOString(),
  };
  const { data: existing } = await db
    .from('growth_notification_preferences')
    .select('id')
    .eq('id', 1)
    .maybeSingle();
  const { error } = existing
    ? await db.from('growth_notification_preferences').update(preferences).eq('id', 1)
    : await db.from('growth_notification_preferences').insert({ id: 1, ...preferences });
  revalidatePath('/admin/growth-os/notifications');
  redirect(
    error
      ? '/admin/growth-os/notifications?notice=prefs-failed'
      : '/admin/growth-os/notifications?notice=prefs-saved',
  );
}

export async function markNotificationRead(id: string, fields: FormData) {
  const db = await requireOwner();
  const read = fields.get('read') === 'true';
  if (!uuid.safeParse(id).success) redirect('/admin/growth-os/notifications?notice=invalid');
  const { error } = await db
    .from('growth_notifications')
    .update({ read_at: read ? new Date().toISOString() : null })
    .eq('id', id);
  revalidatePath('/admin/growth-os/notifications');
  redirect(
    error
      ? '/admin/growth-os/notifications?notice=failed'
      : '/admin/growth-os/notifications?notice=updated',
  );
}

export async function markAllNotificationsRead() {
  const db = await requireOwner();
  const { error } = await db
    .from('growth_notifications')
    .update({ read_at: new Date().toISOString() })
    .is('read_at', null);
  revalidatePath('/admin/growth-os/notifications');
  redirect(
    error
      ? '/admin/growth-os/notifications?notice=failed'
      : '/admin/growth-os/notifications?notice=updated',
  );
}
