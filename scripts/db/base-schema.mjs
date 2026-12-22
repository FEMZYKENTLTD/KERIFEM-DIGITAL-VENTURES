/**
 * Shared Enquiries history fixture, read from the canonical migration chain.
 *
 * The production-created `public.enquiries` state is represented by five historical
 * migrations at the start of `supabase/migrations/`. Fixtures that need the completed
 * production base use those same migration files rather than a transcription or a
 * consolidated pseudo-migration. Fresh-install tests must instead start without this
 * fixture and replay the complete migration directory in order.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

const REPO_ROOT = new URL('../../', import.meta.url).pathname;

export const ENQUIRIES_HISTORY_MIGRATIONS = [
  'supabase/migrations/20261121150119_create_private_enquiries.sql',
  'supabase/migrations/20261121174336_enquiry_admin_and_metrics.sql',
  'supabase/migrations/20261122135550_enquiry_notification_diagnostics.sql',
  'supabase/migrations/20261123055948_enquiry_workflow_and_recycle_bin.sql',
  'supabase/migrations/20261123060651_enquiry_metrics_orders_months.sql',
];

const readMigration = (file) => readFileSync(path.join(REPO_ROOT, file), 'utf8');

/** Read the canonical five-file Enquiries history, in version order. */
export function enquiriesHistorySql() {
  return ENQUIRIES_HISTORY_MIGRATIONS.map(readMigration).join('\n\n');
}

/** @deprecated Use enquiriesHistorySql(); retained for compatibility with older fixtures. */
export function enquiriesBaselineSql() {
  return enquiriesHistorySql();
}

/**
 * Return only the initial table definition for fixtures that need the bare shape.
 * The full migration sequence remains the authoritative source for later columns,
 * constraints, indexes, RLS, privileges, and the final metrics function.
 */
export function enquiriesShapeSql() {
  const first = readMigration(ENQUIRIES_HISTORY_MIGRATIONS[0]);
  const start = first.indexOf('create table public.enquiries');
  if (start === -1) {
    throw new Error(
      `initial Enquiries migration no longer declares public.enquiries: ${ENQUIRIES_HISTORY_MIGRATIONS[0]}`,
    );
  }
  const end = first.indexOf(';', start);
  if (end === -1) throw new Error('initial Enquiries table definition is unterminated');
  return first.slice(start, end + 1);
}

/**
 * The full Enquiries history, including RLS and service_role privileges. This produces
 * the same schema as the first five canonical migration files when run on a fresh fixture.
 */
export function enquiriesFullSql() {
  return enquiriesHistorySql();
}
