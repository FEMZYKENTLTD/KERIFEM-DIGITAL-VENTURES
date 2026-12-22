/**
 * Fail-closed gate for lifecycle/CRM audit integrity.
 *
 * Migration 20261220130253_20261201000007_audit_event_integrity derives every CRM/project/task audit row from an
 * owner-session trigger. If that migration is not present, the business tables
 * would accept writes with NO audit row (the old client-side inserts were
 * silently dropped by the event constraint). Mutating server actions therefore
 * refuse to run until the database reports the audit triggers installed.
 *
 * A non-boolean answer or an RPC error is treated as "not ready".
 */
import 'server-only';
import type { requireOwner } from '@/lib/admin-auth';

type Db = Awaited<ReturnType<typeof requireOwner>>;

export async function lifecycleAuditReady(db: Db): Promise<boolean> {
  try {
    const { data, error } = await db.rpc('growth_lifecycle_audit_ready');
    return !error && data === true;
  } catch {
    return false;
  }
}
