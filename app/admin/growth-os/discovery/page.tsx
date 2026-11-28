import Link from 'next/link';
import { requireOwner } from '@/lib/admin-auth';
import { DiscoveryForm } from './DiscoveryForm';

export default async function DiscoveryPage() {
  await requireOwner();
  const configured =
    !!process.env.HUNTER_API_KEY && process.env.HUNTER_FREE_DISCOVERY_ENABLED === 'true';
  return (
    <div className="growth-content">
      <div className="page-heading">
        <div>
          <div className="kicker">
            <span /> COMPANY DISCOVERY
          </div>
          <h1>
            Find a starting point<span className="gold">.</span>
          </h1>
          <p>Discover companies, then independently review their fit and sources.</p>
        </div>
      </div>
      <section className="growth-panel">
        <h2>Hunter Discover</h2>
        <p className="muted">
          {configured
            ? 'Server configuration detected; provider and database access are not verified until a search succeeds.'
            : 'Not configured. Add the server-only Hunter key and enable free discovery after verifying the plan.'}{' '}
          The application also requires the reviewed discovery audit and rate-limit database
          function.
        </p>
        <p className="field-hint">
          Each successful search automatically saves new names, websites and the search context as
          unverified prospects. Possible duplicates are skipped, not overwritten. Email lookup is
          separate on each saved prospect; nothing is sent. Only an owner can request a search.
          Limit: one request per minute and twenty in any rolling 31 days. Hunter may impose its own
          limits, including usage from outside GrowthOS.
        </p>
        <DiscoveryForm configured={configured} />
        <p>
          <Link href="/admin/growth-os/prospects">Open saved prospects →</Link>
        </p>
      </section>
    </div>
  );
}
