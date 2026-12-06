'use server';

import { redirect } from 'next/navigation';
import { requireOwner } from '@/lib/admin-auth';

/**
 * Manual backup dispatch — triggers the GitHub Actions workflow that runs the
 * backup. It uses whatever secrets the owner configured in GitHub Actions
 * (BACKUP_DATABASE_URL, BACKUP_ENCRYPTION_KEY, destination adapter secrets).
 * If those are not configured, the workflow fails at its configuration gate
 * without touching production — and reports that failure honestly.
 * Owners only. Never runs automatically.
 */
export async function dispatchBackup(formData: FormData) {
  await requireOwner();
  const confirmation = String(formData.get('confirmation') ?? '');
  if (confirmation !== 'RUN BACKUP') {
    redirect('/admin/backup?dispatch=bad-confirmation');
  }
  const repo = process.env.BACKUP_GITHUB_REPO;
  const token = process.env.BACKUP_GITHUB_TOKEN;
  if (!repo || !token) {
    redirect('/admin/backup?dispatch=not-configured');
  }
  const ref = process.env.BACKUP_WORKFLOW_REF || 'arena/5c8774ef-kerifem-digital-ventures';
  const res = await fetch(
    `https://api.github.com/repos/${repo}/actions/workflows/backup.yml/dispatches`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ref }),
      signal: AbortSignal.timeout(15000),
    },
  );
  redirect(`/admin/backup?dispatch=${res.status === 204 ? 'ok' : 'error'}`);
}
