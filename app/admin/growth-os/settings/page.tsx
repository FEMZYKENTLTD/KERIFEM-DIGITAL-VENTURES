import Link from 'next/link';
import { Database, Mail, Sparkles, ShieldCheck, HeartPulse } from 'lucide-react';
import { requireOwner } from '@/lib/admin-auth';
import { gmailConfig } from '@/lib/growth/gmail-oauth';
import { disconnectGmail } from '../gmail/actions';
export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ gmail?: string }>;
}) {
  const db = await requireOwner();
  const { gmail: notice } = await searchParams;
  const [foundation, intelligence, gmail] = await Promise.all([
    db.from('growth_prospects').select('id', { count: 'exact', head: true }),
    db.from('growth_evidence').select('id', { count: 'exact', head: true }),
    db.rpc('growth_gmail_status'),
  ]);
  const gmailReady = !!gmailConfig() && !gmail.error;
  const error = foundation.error || intelligence.error;
  // Presence booleans only — values are never rendered.
  const integrations: Array<{ name: string; configured: boolean; note: string }> = [
    {
      name: 'Supabase (service role)',
      configured: Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SECRET_KEY),
      note: 'Server-only database access for owner actions.',
    },
    {
      name: 'Supabase (public URL + publishable key)',
      configured: Boolean(
        process.env.NEXT_PUBLIC_SUPABASE_URL &&
        (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
          process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY),
      ),
      note: 'Browser-safe keys for the sign-in session only.',
    },
    {
      name: 'Brevo transactional email',
      configured: Boolean(process.env.BREVO_API_KEY && process.env.BREVO_SENDER_EMAIL),
      note: 'Owner enquiry notifications. Unset = enquiries stored, no email sent.',
    },
    {
      name: 'Enquiry recipient override',
      configured: Boolean(process.env.ENQUIRY_TO_EMAIL),
      note: 'Optional override for the owner notification recipient.',
    },
    {
      name: 'OpenAI (GrowthOS matching)',
      configured: Boolean(process.env.OPENAI_API_KEY),
      note: 'Optional. Disabled in free-only mode; manual review always available.',
    },
    {
      name: 'Hunter discovery',
      configured: Boolean(process.env.HUNTER_API_KEY && process.env.HUNTER_FREE_DISCOVERY_ENABLED),
      note: 'Optional. Free-tier limited; explicit opt-in required.',
    },
    {
      name: 'Gmail OAuth (GrowthOS)',
      configured: Boolean(
        process.env.GROWTHOS_GOOGLE_CLIENT_ID &&
        process.env.GROWTHOS_GOOGLE_CLIENT_SECRET &&
        process.env.GROWTHOS_GMAIL_ENCRYPTION_KEY,
      ),
      note: 'Optional. Sending remains disabled regardless of this being set.',
    },
    {
      name: 'Google Ads API',
      configured: Boolean(
        process.env.GROWTHOS_ADS_MANAGEMENT_ENABLED === 'true' &&
        process.env.GROWTHOS_GOOGLE_ADS_CLIENT_ID &&
        process.env.GROWTHOS_GOOGLE_ADS_CLIENT_SECRET &&
        process.env.GROWTHOS_GOOGLE_ADS_REDIRECT_URI &&
        process.env.GROWTHOS_GOOGLE_ADS_DEVELOPER_TOKEN &&
        process.env.GROWTHOS_ADS_ENCRYPTION_KEY,
      ),
      note: 'Server-only OAuth, developer token and encryption key; creates paused Search campaigns only.',
    },
    {
      name: 'Meta Marketing API',
      configured: Boolean(
        process.env.GROWTHOS_ADS_MANAGEMENT_ENABLED === 'true' &&
        process.env.GROWTHOS_META_ADS_APP_ID &&
        process.env.GROWTHOS_META_ADS_APP_SECRET &&
        process.env.GROWTHOS_META_ADS_REDIRECT_URI &&
        process.env.GROWTHOS_ADS_ENCRYPTION_KEY,
      ),
      note: 'Server-only app credentials and encryption key; creates paused campaigns only.',
    },
    {
      name: 'Public site URL',
      configured: Boolean(process.env.NEXT_PUBLIC_SITE_URL),
      note: 'Used for absolute links and canonical metadata.',
    },
  ];
  return (
    <div className="growth-content">
      <div className="page-heading">
        <div>
          <div className="kicker">
            <span /> CONFIGURATION
          </div>
          <h1>
            Connections & safety<span className="gold">.</span>
          </h1>
          <p>Know what is connected, what is not, and what needs attention.</p>
        </div>
      </div>
      {notice && (
        <div
          role="status"
          className={
            notice === 'connected' || notice === 'disconnected' ? 'success-alert' : 'alert'
          }
        >
          {notice === 'connected'
            ? 'Gmail authorization stored. Sending is not implemented.'
            : notice === 'disconnected'
              ? 'The local Gmail credential was removed. Revoke access in Google account security to revoke the provider grant.'
              : 'Gmail authorization could not be completed. Check setup and try again.'}
        </div>
      )}
      <div className="settings-grid">
        <section className="growth-panel setting-card">
          <Database className="gold" size={22} />
          <div>
            <h2>GrowthOS database</h2>
            <span className={error ? 'status-warning' : 'status-good'}>
              {error ? 'Unavailable or migration needed' : 'Connected'}
            </span>
            <p>
              Uses the existing owner session and dedicated, row-level secured GrowthOS tables.
              Apply all GrowthOS migrations in a safe preview database first. This check does not
              verify the import function.
            </p>
          </div>
        </section>
        <section className="growth-panel setting-card">
          <Mail className="gold" size={22} />
          <div>
            <h2>Gmail for GrowthOS</h2>
            <span
              className={
                gmail.error ? 'status-warning' : gmail.data ? 'status-good' : 'status-warning'
              }
            >
              {gmail.error
                ? 'Connection storage unavailable'
                : gmail.data
                  ? 'Authorization stored; sending disabled'
                  : 'Not connected'}
            </span>
            <p>
              Connect only kerifemdigitalventures@gmail.com. Google consent requests email identity
              and Gmail send permission; it does not grant inbox reading. The application cannot
              send yet: approval, suppression and delivery controls must come first. The Arena Gmail
              connector and Brevo are separate.
            </p>
            {gmailReady ? (
              <Link className="gold-button" prefetch={false} href="/admin/growth-os/gmail/connect">
                {gmail.data ? 'Reconnect Gmail' : 'Connect Gmail'}
              </Link>
            ) : (
              <p className="field-hint">
                Google OAuth server settings and the reviewed database storage are required before
                connecting.
              </p>
            )}
            {!gmail.error && gmail.data && (
              <form action={disconnectGmail}>
                <button className="outline-button">Remove local credential</button>
              </form>
            )}
            <p className="field-hint">
              Removing the local credential does not revoke Google’s grant; revoke it in your Google
              account security settings too.
            </p>
          </div>
        </section>
        <section className="growth-panel setting-card">
          <Sparkles className="gold" size={22} />
          <div>
            <h2>AI & discovery</h2>
            <span className="status-warning">
              {process.env.OPENAI_API_KEY
                ? 'Key configured; connection untested'
                : 'OpenAI key not configured'}
            </span>
            <p>
              Potentially chargeable Hunter contact searches and OpenAI matching are disabled by
              default in free-only mode. Hunter company discovery requires its server key, explicit
              enablement and a reviewed database limiter; access remains unverified until tested.
              The local review checklist does not call a provider. Fresh email verification and
              reply classification are not implemented.
            </p>
          </div>
        </section>
        <section className="growth-panel setting-card">
          <HeartPulse className="gold" size={22} />
          <div>
            <h2>Integration health</h2>
            <span className="status-good">Server-side presence check</span>
            <ul className="integration-list">
              {integrations.map((item) => (
                <li key={item.name}>
                  <span
                    className={item.configured ? 'dot dot-good' : 'dot dot-warn'}
                    aria-hidden="true"
                  />
                  <div>
                    <b>{item.name}</b>
                    <p>
                      {item.configured ? 'Configured' : 'Not configured'} · {item.note}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
            <p className="field-hint">
              Shows configuration presence only — no secret values are ever rendered or logged.
              “Configured” does not prove the integration works end to end.
            </p>
          </div>
        </section>
        <section className="growth-panel setting-card">
          <ShieldCheck className="gold" size={22} />
          <div>
            <h2>Responsible outreach</h2>
            <span className="status-warning">Sending disabled</span>
            <p>
              Before enabling outbound email, implement approvals, opt-outs, suppression, bounce
              handling and a dedicated domain with SPF, DKIM and DMARC. Review local laws and
              provider policies.
            </p>
          </div>
        </section>
      </div>
      <p className="muted setup-note">
        See <code>docs/growthos-foundation.md</code> for deployment and limitations.{' '}
        <Link href="/admin/enquiries">Return to the existing enquiry workspace →</Link>
      </p>
    </div>
  );
}
