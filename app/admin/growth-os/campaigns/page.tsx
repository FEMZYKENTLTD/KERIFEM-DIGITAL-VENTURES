import Link from 'next/link';
import { Megaphone, Plus } from 'lucide-react';
import { requireOwner } from '@/lib/admin-auth';
import { enquiryStore } from '@/lib/enquiry-store';
import { SERVICES_FOR_CAMPAIGN } from '@/lib/campaign-services';
import { CAMPAIGN_STATUSES, campaignStatusLabel, type Campaign } from '@/lib/campaigns';
import { SITE_URL } from '@/lib/site';
import { changeCampaignStatus, saveCampaign } from './actions';

async function countAttributedEnquiries(campaignKey: string): Promise<number | null> {
  try {
    const response = await enquiryStore(
      `?select=id&deleted_at=is.null&payload->'attribution'->>campaign=eq.${encodeURIComponent(campaignKey)}`,
      { method: 'HEAD', headers: { Prefer: 'count=exact' } },
    );
    const total = response.headers.get('content-range')?.split('/').pop();
    return total && /^\d+$/.test(total) ? Number(total) : null;
  } catch {
    return null;
  }
}

export default async function CampaignsPage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string }>;
}) {
  const db = await requireOwner();
  const { notice } = await searchParams;
  const { data, error } = await db
    .from('growth_campaigns')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(100);
  const campaigns = (data ?? []) as Campaign[];
  const counts = await Promise.all(
    campaigns.map((campaign) => countAttributedEnquiries(campaign.utm_campaign || campaign.slug)),
  );

  return (
    <div className="growth-content">
      <div className="page-heading">
        <div>
          <div className="kicker">
            <span /> CAMPAIGN INTELLIGENCE
          </div>
          <h1>
            Campaigns<span className="gold">.</span>
          </h1>
          <p>
            Define campaigns once. The public site captures first-touch UTM data on every enquiry;
            matching happens here — never by rewriting public pages.
          </p>
        </div>
      </div>

      {notice && (
        <div role="status" className={notice === 'saved' ? 'success-alert' : 'alert'}>
          {notice === 'saved'
            ? 'Campaign saved.'
            : notice === 'invalid'
              ? 'Please check the entries. Slugs use lowercase letters, numbers and hyphens; landing pages start with /.'
              : notice === 'slug-taken'
                ? 'That slug is already in use. Choose a different one.'
                : notice === 'dates'
                  ? 'The end date cannot be before the start date.'
                  : 'Could not save. Check the database connection and try again.'}
        </div>
      )}

      <div className="profile-grid">
        <section className="growth-panel">
          <div className="panel-heading">
            <div>
              <div className="kicker">YOUR CAMPAIGNS</div>
              <h2>Active & planned work</h2>
            </div>
            <span className="muted">{error ? 'Unavailable' : `${campaigns.length} campaigns`}</span>
          </div>
          {error ? (
            <p className="alert">Campaigns are unavailable. Check the database connection.</p>
          ) : campaigns.length === 0 ? (
            <p className="muted">
              No campaigns yet. Define your first campaign on the right; it will appear here with a
              live count of attributed enquiries.
            </p>
          ) : (
            <div className="campaign-list">
              {campaigns.map((campaign, index) => {
                const matchKey = campaign.utm_campaign || campaign.slug;
                const utm = new URLSearchParams({
                  utm_source: campaign.utm_source || campaign.source || '',
                  utm_medium: campaign.utm_medium || campaign.medium || '',
                  utm_campaign: matchKey,
                });
                const landing = campaign.landing_page || '/services';
                const link = `${SITE_URL}${landing}?${utm}`;
                return (
                  <article key={campaign.id} className="campaign-card">
                    <div className="campaign-card-head">
                      <div>
                        <h3>{campaign.name}</h3>
                        <span className="muted">{matchKey}</span>
                      </div>
                      <span className={`badge campaign-status-${campaign.status}`}>
                        {campaignStatusLabel(campaign.status)}
                      </span>
                    </div>
                    <dl className="admin-dl campaign-facts">
                      <div>
                        <dt>Service</dt>
                        <dd>{campaign.service}</dd>
                      </div>
                      <div>
                        <dt>Audience</dt>
                        <dd>{campaign.audience || '—'}</dd>
                      </div>
                      <div>
                        <dt>Market</dt>
                        <dd>{campaign.market || '—'}</dd>
                      </div>
                      <div>
                        <dt>Attributed enquiries</dt>
                        <dd>{counts[index] === null ? '—' : counts[index]}</dd>
                      </div>
                    </dl>
                    {campaign.utm_source && (
                      <p className="field-hint campaign-link">
                        Share link: <code>{link}</code>
                      </p>
                    )}
                    <form
                      action={changeCampaignStatus.bind(null, campaign.id)}
                      className="stage-form"
                    >
                      <select
                        name="status"
                        defaultValue={campaign.status}
                        aria-label="Campaign status"
                      >
                        {CAMPAIGN_STATUSES.map((status) => (
                          <option key={status} value={status}>
                            {campaignStatusLabel(status)}
                          </option>
                        ))}
                      </select>
                      <button className="outline-button">Update status</button>
                    </form>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        <aside className="profile-aside">
          <section className="growth-panel">
            <div className="kicker">
              <Plus size={16} /> NEW CAMPAIGN
            </div>
            <h2>Define the campaign</h2>
            <p className="muted">
              Campaigns describe promotion you run elsewhere (search, social, newsletter, direct
              outreach). The public site only captures UTM parameters — it never reads this table.
            </p>
            <form action={saveCampaign} className="profile-form">
              <label>
                Campaign name <span>*</span>
                <input
                  name="name"
                  required
                  maxLength={160}
                  placeholder="e.g. AI integrations — Lagos retail"
                />
              </label>
              <label>
                Slug <span>*</span>
                <input
                  name="slug"
                  required
                  maxLength={62}
                  pattern="[a-z0-9][a-z0-9\-]{1,60}[a-z0-9]"
                  placeholder="e.g. ai-retail-q4"
                />
              </label>
              <label>
                Service <span>*</span>
                <select name="service" required defaultValue="">
                  <option value="" disabled>
                    Choose a service
                  </option>
                  {SERVICES_FOR_CAMPAIGN.map(([slug, label]) => (
                    <option key={slug} value={slug}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Target audience
                <input
                  name="audience"
                  maxLength={500}
                  placeholder="e.g. Independent retailers in Lagos"
                />
              </label>
              <label>
                Geographic market
                <input name="market" maxLength={120} placeholder="e.g. Lagos, Nigeria" />
              </label>
              <label>
                Source
                <input
                  name="source"
                  maxLength={120}
                  placeholder="e.g. google, newsletter, direct"
                />
              </label>
              <label>
                Medium
                <input name="medium" maxLength={120} placeholder="e.g. cpc, social, email" />
              </label>
              <label>
                Landing page
                <input
                  name="landing_page"
                  maxLength={500}
                  placeholder="/services/ai"
                  pattern="/.*"
                />
                <small>Site path only, e.g. /services/ai</small>
              </label>
              <label>
                Creative reference
                <input name="creative_ref" maxLength={500} placeholder="Asset or ad reference" />
              </label>
              <label>
                UTM source
                <input name="utm_source" maxLength={120} placeholder="Defaults to source" />
              </label>
              <label>
                UTM medium
                <input name="utm_medium" maxLength={120} placeholder="Defaults to medium" />
              </label>
              <label>
                UTM campaign
                <input name="utm_campaign" maxLength={160} placeholder="Defaults to slug" />
              </label>
              <label>
                Start date
                <input name="starts_on" type="date" />
              </label>
              <label>
                End date
                <input name="ends_on" type="date" />
              </label>
              <label>
                Owner notes
                <textarea
                  name="owner_notes"
                  maxLength={5000}
                  rows={4}
                  placeholder="Budget, intent, constraints, review dates"
                />
              </label>
              <button type="submit" className="gold-button">
                <Megaphone size={16} /> Save campaign
              </button>
            </form>
          </section>
        </aside>
      </div>
    </div>
  );
}
