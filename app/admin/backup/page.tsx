import type { Metadata } from 'next';
import Link from 'next/link';
import {
  Archive,
  CheckCircle2,
  Clock3,
  HelpCircle,
  Database,
  HardDrive,
  History,
  ListChecks,
  RefreshCw,
  ShieldCheck,
  TriangleAlert,
  XCircle,
} from 'lucide-react';
import { requireOwner } from '@/lib/admin-auth';
import { dispatchBackup } from './actions';
import './backup.css';

export const metadata: Metadata = {
  title: 'Backup & recovery',
  robots: { index: false, follow: false },
};
export const dynamic = 'force-dynamic';

const BACKUP_CRON = '30 2 * * *';
const BACKUP_CRON_LABEL = 'Daily at 02:30 UTC (.github/workflows/backup.yml)';

type RunRow = {
  id: number;
  kind: string;
  status: string;
  destination: string | null;
  started_at: string | null;
  finished_at: string | null;
  size_bytes: number | null;
  sha256: string | null;
  verify_detail: string | null;
};

function fmtBytes(bytes: number | null | undefined) {
  if (!bytes || !Number.isFinite(bytes)) return '—';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i += 1;
  }
  return `${value.toFixed(value >= 100 ? 0 : value >= 10 ? 1 : 2)} ${units[i]}`;
}

function fmtDate(iso: string | null | undefined) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return `${d.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

function shortHash(hash: string | null | undefined) {
  return hash ? `${hash.slice(0, 12)}…` : '—';
}

function StatusBadge({ status }: { status: string }) {
  const map: Record<string, { cls: string; label: string }> = {
    verified: { cls: 'ok', label: 'Verified' },
    uploaded: { cls: 'warn', label: 'Uploaded, not verified' },
    created: { cls: 'warn', label: 'Created, not uploaded' },
    failed: { cls: 'bad', label: 'Failed' },
    expired: { cls: 'unknown', label: 'Expired by retention' },
  };
  const entry = map[status] ?? { cls: 'unknown', label: status };
  return <span className={`backup-status ${entry.cls}`}>{entry.label}</span>;
}

export default async function BackupPage({
  searchParams,
}: {
  searchParams: Promise<{ dispatch?: string }>;
}) {
  const db = await requireOwner();
  const params = await searchParams;

  const { data: runs, error } = await db
    .from('growth_backup_runs')
    .select(
      'id, kind, status, destination, started_at, finished_at, size_bytes, sha256, verify_detail',
    )
    .order('finished_at', { ascending: false, nullsFirst: false })
    .limit(25);

  const ledgerReady = !error;
  const rows: RunRow[] = ledgerReady ? ((runs ?? []) as RunRow[]) : [];
  const latestDb = rows.find((r) => r.kind === 'database' || r.kind === 'full');
  const latestStorage = rows.find((r) => r.kind === 'storage' || r.kind === 'full');
  const latestVerified = rows.find((r) => r.status === 'verified');
  const latestFailed = rows.find((r) => r.status === 'failed');
  const latestAny = rows[0];
  const manualDispatchReady = Boolean(
    process.env.BACKUP_GITHUB_TOKEN && process.env.BACKUP_GITHUB_REPO,
  );

  const dispatchMessage: Record<string, string> = {
    ok: 'Backup workflow dispatched. Check GitHub Actions for the run; a verified backup only exists once the run finishes green.',
    error: 'GitHub rejected the dispatch. Check the Actions tab and the configured ref.',
    'bad-confirmation': 'Type RUN BACKUP to confirm you want to trigger the workflow.',
    'not-configured':
      'Backup dispatch is not configured on this deployment (BACKUP_GITHUB_REPO / BACKUP_GITHUB_TOKEN are unset). The owner can set them — or run the workflow from GitHub directly.',
  };
  const dispatchNotice = params.dispatch ? dispatchMessage[params.dispatch] : undefined;

  const restoreChecklist: Array<{ label: string; state: 'done' | 'pending' | 'unknown' }> = [
    {
      label:
        'Backup encryption key held in GitHub Secrets (this page cannot see GitHub secrets — the workflow config gate enforces it on every run)',
      state: 'unknown',
    },
    {
      label:
        'Backup pipeline implemented; local PG16 drill passed (encryption, checksums, restore into a second disposable database)',
      state: 'done',
    },
    { label: 'At least one verified backup exists', state: latestVerified ? 'done' : 'pending' },
    {
      label:
        'Off-site destination configured (GitHub Releases / B2 / R2 documented, owner must pick one and add secrets)',
      state: 'pending',
    },
    {
      label:
        'Disposable Supabase restore drill executed and reported (runbook pending owner sign-off)',
      state: 'pending',
    },
    {
      label:
        'Backup runs ledger migration applied (supabase/migrations/20261220130215_20261201000005_backup_runs.sql)',
      state: ledgerReady ? 'done' : 'pending',
    },
  ];
  const restoreScore = restoreChecklist.filter((c) => c.state === 'done').length;

  const retentionNote =
    'Policy: keep 7 daily, 4 weekly, 12 monthly recovery points; the newest VERIFIED backup can never be expired. Dry-run by default; applying deletion requires --retention-apply.';

  return (
    <div className="admin-wrap backup-wrap">
      <section>
        <p className="admin-eyebrow">OWNER WORKSPACE / DISASTER RECOVERY</p>
        <h1>
          Backup &amp; recovery<span style={{ color: '#facc15' }}>.</span>
        </h1>
        <p className="admin-hint">
          Snapshots of the database and Storage documents, encrypted before upload and verified by
          read-back. Created is not the same as verified — only a verified backup is a recovery
          point.
        </p>
      </section>

      <div className="backup-banner" role="status">
        <strong>Honest status:</strong> no off-site backup is configured yet, and no
        disposable-project restore drill has been run. Everything below reads from the backup ledger
        (<code>growth_backup_runs</code>) once migration{' '}
        <code>20261220130215_20261201000005_backup_runs.sql</code> is applied — until then this page
        reports what is missing rather than implying protection that does not exist.
      </div>

      {!ledgerReady && (
        <div className="admin-notice" role="alert">
          The backup ledger is not readable yet ({error?.message?.slice(0, 140)}). Apply the pending
          migration <code>supabase/migrations/20261220130215_20261201000005_backup_runs.sql</code>{' '}
          when the owner approves. Automated backup runs will still print their own evidence logs.
        </div>
      )}

      {dispatchNotice && (
        <div className="admin-notice" role="status">
          {dispatchNotice}
        </div>
      )}

      <div className="backup-grid">
        <article className="backup-card">
          <h3>
            <Database size={13} style={{ verticalAlign: '-2px' }} /> Database backup
          </h3>
          {latestDb ? (
            <>
              <div className="backup-value">
                {fmtDate(latestDb.finished_at ?? latestDb.started_at)}
              </div>
              <StatusBadge status={latestDb.status} />
              <p className="backup-note">
                Destination: {latestDb.destination ?? '—'} · Sections: CRM schema + Storage
                metadata. auth schema is excluded by design; re-onboarding steps are in the runbook.
              </p>
            </>
          ) : (
            <>
              <div className="backup-value">None recorded</div>
              <span className="backup-status unknown">Not backed up</span>
              <p className="backup-note">
                No database backup has been recorded. Configure the workflow secrets and
                destination, then run it once to establish the first recovery point.
              </p>
            </>
          )}
        </article>

        <article className="backup-card">
          <h3>
            <HardDrive size={13} style={{ verticalAlign: '-2px' }} /> Storage backup
          </h3>
          {latestStorage ? (
            <>
              <div className="backup-value">
                {fmtDate(latestStorage.finished_at ?? latestStorage.started_at)}
              </div>
              <StatusBadge status={latestStorage.status} />
            </>
          ) : (
            <>
              <div className="backup-value">None recorded</div>
              <span className="backup-status unknown">Not backed up</span>
            </>
          )}
          <p className="backup-note">
            Document bytes are archived alongside the database with their own checksums — a database
            dump alone is not a complete backup.
          </p>
        </article>

        <article className="backup-card">
          <h3>
            <TriangleAlert size={13} style={{ verticalAlign: '-2px' }} /> Last failed backup
          </h3>
          <div className="backup-value">
            {latestFailed
              ? fmtDate(latestFailed.finished_at ?? latestFailed.started_at)
              : 'None recorded'}
          </div>
          <p className="backup-note">
            {latestFailed
              ? `Failure detail: ${latestFailed.verify_detail ?? 'see Actions logs'}`
              : 'No failures are on record yet. Failed runs fail the workflow and are visible in GitHub Actions.'}
          </p>
        </article>

        <article className="backup-card">
          <h3>
            <Clock3 size={13} style={{ verticalAlign: '-2px' }} /> Next scheduled backup
          </h3>
          <div className="backup-value">{BACKUP_CRON}</div>
          <p className="backup-note">
            {BACKUP_CRON_LABEL}. Runs only once the required GitHub secrets exist; until then each
            scheduled run fails fast at its configuration gate and reports the missing secret.
          </p>
        </article>

        <article className="backup-card">
          <h3>
            <Archive size={13} style={{ verticalAlign: '-2px' }} /> Latest backup size
          </h3>
          <div className="backup-value">{fmtBytes(latestAny?.size_bytes)}</div>
          <p className="backup-note">Encrypted artifact size as recorded by the run ledger.</p>
        </article>

        <article className="backup-card">
          <h3>
            <ShieldCheck size={13} style={{ verticalAlign: '-2px' }} /> Integrity status
          </h3>
          <div className="backup-value">
            {latestVerified ? (
              <StatusBadge status="verified" />
            ) : (
              <span className="backup-status unknown">Unverified</span>
            )}
          </div>
          <p className="backup-note">
            {latestVerified
              ? `SHA-256 ${shortHash(latestVerified.sha256)} — read back and decrypted after upload.`
              : 'No backup has passed read-back verification. A checksum you cannot decrypt is not a recovery point.'}
          </p>
        </article>
      </div>

      <section className="admin-panel">
        <h2>
          <ListChecks size={17} style={{ verticalAlign: '-3px' }} /> Retention status
        </h2>
        <p className="admin-hint" style={{ marginBottom: 8 }}>
          {retentionNote}
        </p>
        <p className="backup-note">
          Tracked recovery points (latest 25 runs):{' '}
          {rows.filter((r) => r.status === 'verified').length} verified ·{' '}
          {rows.filter((r) => r.status === 'uploaded').length} uploaded-unverified ·{' '}
          {rows.filter((r) => r.status === 'failed').length} failed. Retention is computed and
          printed by every workflow run; nothing is deleted unless <code>--retention-apply</code> is
          set.
        </p>
      </section>

      <section className="admin-panel">
        <h2>
          <CheckCircle2 size={17} style={{ verticalAlign: '-3px' }} /> Restore readiness —{' '}
          {restoreScore}/{restoreChecklist.length} complete
        </h2>
        <ul className="backup-checklist" style={{ listStyle: 'none', padding: 0 }}>
          {restoreChecklist.map((item) => (
            <li key={item.label}>
              {item.state === 'done' ? (
                <CheckCircle2 size={17} className="done" aria-label="done" />
              ) : item.state === 'unknown' ? (
                <HelpCircle size={17} className="pending" aria-label="unknown to this page" />
              ) : (
                <XCircle size={17} className="pending" aria-label="pending" />
              )}
              <span>{item.label}</span>
            </li>
          ))}
        </ul>
        <p className="backup-note" style={{ marginTop: 10 }}>
          Recovery point objective today: <strong>none (0 recovery points)</strong>. Until the first
          verified off-site backup and a successful disposable-restore drill exist, KERIFEM Data /
          GrowthOS cannot honestly claim disaster recovery.
        </p>
      </section>

      <section className="admin-panel backup-actions">
        <h2>
          <RefreshCw size={17} style={{ verticalAlign: '-3px' }} /> Manual backup
        </h2>
        <p className="admin-hint" style={{ marginBottom: 12 }}>
          Triggers <code>.github/workflows/backup.yml</code> via GitHub&apos;s dispatch API using
          the deployment&apos;s configured GitHub credentials. Nothing runs unless GitHub holds the
          backup secrets. Type <code>RUN BACKUP</code> to confirm.
        </p>
        <form action={dispatchBackup}>
          <label htmlFor="confirmation" style={{ display: 'grid', gap: 6 }}>
            Confirmation
            <input
              id="confirmation"
              name="confirmation"
              type="text"
              autoComplete="off"
              placeholder="RUN BACKUP"
            />
          </label>
          <button type="submit" disabled={!manualDispatchReady}>
            {manualDispatchReady ? 'Dispatch backup workflow' : 'Dispatch not configured'}
          </button>
        </form>
        <p className="backup-note" style={{ marginTop: 10 }}>
          {manualDispatchReady
            ? 'Dispatch endpoint is configured on this deployment.'
            : 'Set BACKUP_GITHUB_REPO and a repo-scoped BACKUP_GITHUB_TOKEN in the deployment to enable manual dispatch. Running the workflow manually from GitHub Actions works regardless.'}
        </p>
      </section>

      <section className="admin-panel">
        <h2>
          <History size={17} style={{ verticalAlign: '-3px' }} /> Backup history
        </h2>
        <div className="admin-table">
          <table>
            <thead>
              <tr>
                <th>Finished (UTC)</th>
                <th>Kind</th>
                <th>Status</th>
                <th>Destination</th>
                <th>Size</th>
                <th>SHA-256</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td colSpan={6}>No backup runs recorded yet.</td>
                </tr>
              )}
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>{fmtDate(row.finished_at ?? row.started_at)}</td>
                  <td>{row.kind}</td>
                  <td>
                    <StatusBadge status={row.status} />
                  </td>
                  <td>{row.destination ?? '—'}</td>
                  <td>{fmtBytes(row.size_bytes)}</td>
                  <td className="backup-verify-tag">{shortHash(row.sha256)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="admin-panel">
        <h2>Recovery documentation &amp; restore runbook</h2>
        <ul>
          <li>
            <code>docs/backup-runbook-2026-12-01.md</code> — scheduled operation, configuration,
            retention, failure handling, restore procedure (summary).
          </li>
          <li>
            <code>docs/backup-recovery-runbook-2026-12-01.md</code> — full disposable-project
            restore drill: provisioning, secrets, execution, verification, cleanup, expected
            evidence. <strong>Status: PENDING owner authorisation.</strong>
          </li>
          <li>
            <code>docs/backup-destinations-2026-12-01.md</code> — destination options (GitHub
            Releases, Backblaze B2, Cloudflare R2) with limits and setup requirements.
          </li>
          <li>
            <code>docs/backup-acceptance-2026-12-01.md</code> — acceptance checklist for this
            workstream; currently mostly <strong>pending</strong>.
          </li>
        </ul>
        <p className="backup-note" style={{ marginTop: 10 }}>
          Auth caveat: the <code>auth</code> schema is intentionally excluded from backups. After a
          full restore, the owner account must be re-created — step-by-step in the runbook.
        </p>
      </section>

      <p className="admin-hint">
        KERIFEM Backup &amp; Recovery System · branch workflow{' '}
        <Link
          href="https://github.com/FEMZYKENTLTD/KERIFEM-DIGITAL-VENTURES/actions"
          target="_blank"
          rel="noreferrer"
        >
          GitHub Actions
        </Link>{' '}
        · <Link href="/admin/growth-os/settings">GrowthOS connections &amp; safety</Link>
      </p>
    </div>
  );
}
