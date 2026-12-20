/**
 * The single source of truth for the production base schema.
 *
 * `public.enquiries` used to be defined in FOUR places:
 *
 *   1. `supabase/enquiries.sql`                     — a loose file, not in the chain
 *   2. `scripts/db/migration-sequence-check.mjs`    — an inline stub
 *   3. `scripts/backup/lib/shaped-db.mjs`           — an inline stub
 *   4. production itself                            — the real thing
 *
 * Three definitions of one table, drifting independently. They had already diverged
 * (one declared `id` as `bigserial`, one omitted `notification` entirely), and the only
 * thing keeping them honest was `scripts/db/base-schema-parity.test.mjs` comparing them
 * after the fact. A parity test that compares copies is a symptom, not a cure.
 *
 * Now there is exactly one definition: `supabase/migrations/20261121000000_enquiries_baseline.sql`,
 * which is in the migration chain and therefore applied by every reconstruction path. This
 * module reads that file so fixtures can use the same bytes the chain uses, rather than a
 * transcription of them.
 *
 * Why a function and not an import of the SQL: PGlite's `exec` wants the text, and the tests
 * need it in two shapes — with or without the RLS/ACL tail, because some fixtures build the
 * table before the migration runs and some after.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

const REPO_ROOT = new URL('../../', import.meta.url).pathname;

/** The canonical baseline migration path, relative to the repo root. */
export const ENQUIRIES_BASELINE_MIGRATION =
  'supabase/migrations/20261121000000_enquiries_baseline.sql';

/** Read the canonical baseline migration text. */
export function enquiriesBaselineSql() {
  return readFileSync(path.join(REPO_ROOT, ENQUIRIES_BASELINE_MIGRATION), 'utf8');
}

/**
 * Only the `create table` + constraint + index portion of the baseline, with no
 * transaction wrapper and no privilege statements.
 *
 * For fixtures that need the *shape* of `enquiries` without the ACLs — typically because
 * they set up their own privilege model and would otherwise be measuring this file's
 * grants instead of their own.
 */
export function enquiriesShapeSql() {
  const sql = enquiriesBaselineSql();
  const start = sql.indexOf('create table if not exists public.enquiries');
  if (start === -1) {
    throw new Error(
      `baseline migration no longer contains the expected create table statement: ` +
        `${ENQUIRIES_BASELINE_MIGRATION}. Fix the fixture read, not the assertion.`,
    );
  }
  // Through the last `create index` line — everything before the RLS/ACL/enquiry_metrics tail.
  const endMarker = 'create index if not exists enquiries_workflow_status_idx';
  const end = sql.indexOf(endMarker);
  if (end === -1) throw new Error('baseline migration lost its workflow_status index');
  const endOfLine = sql.indexOf(';', end) + 1;
  return sql.slice(start, endOfLine);
}

/**
 * The same shape plus RLS enabled and service-role-only grants — the post-baseline state
 * that production is actually in.
 */
export function enquiriesFullSql() {
  return `${enquiriesShapeSql()}

  alter table public.enquiries enable row level security;
  revoke all on public.enquiries from public, anon, authenticated;
  grant select, insert, update, delete on public.enquiries to service_role;`;
}
