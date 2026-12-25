import Link from 'next/link';
import {
  AlertTriangle,
  ArrowUpRight,
  BadgeDollarSign,
  CheckCircle2,
  CircleHelp,
  ShieldCheck,
} from 'lucide-react';
import { requireOwner } from '@/lib/admin-auth';
import {
  decryptAdsCredential,
  googleAdsConfig,
  metaAdsConfig,
  normalizeGoogleCustomerId,
} from '@/lib/growth/ads-oauth';
import {
  AdsProviderError,
  listGoogleAdsCampaigns,
  listMetaAdsCampaigns,
  refreshGoogleAdsAccessToken,
  type AdsCampaign,
} from '@/lib/growth/ads-platforms';
import {
  createGoogleCampaign,
  createMetaCampaign,
  disconnectGoogleAds,
  disconnectMetaAds,
  pauseGoogleCampaign,
  pauseMetaCampaign,
} from './actions';

type Provider = 'google_ads' | 'meta_ads';
type AdsConnection = {
  provider: Provider;
  account_id: string;
  account_name: string;
  currency_code: string;
  credential_expires_at: string | null;
  updated_at: string;
};
type AdsEvent = {
  provider: Provider;
  account_id: string;
  action: string;
  campaign_id: string | null;
  created_at: string;
};
type LoadState = 'ready' | 'not-configured' | 'expired' | 'unavailable' | 'provider-error';
type CampaignsResult = { state: LoadState; campaigns: AdsCampaign[] };

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function connectionRows(value: unknown): AdsConnection[] {
  const rows = Array.isArray(value) ? value : value ? [value] : [];
  return rows.flatMap((item) => {
    if (!isRecord(item)) return [];
    if (
      (item.provider !== 'google_ads' && item.provider !== 'meta_ads') ||
      typeof item.account_id !== 'string' ||
      typeof item.account_name !== 'string' ||
      typeof item.currency_code !== 'string' ||
      typeof item.updated_at !== 'string'
    )
      return [];
    return [
      {
        provider: item.provider,
        account_id: item.account_id,
        account_name: item.account_name,
        currency_code: item.currency_code,
        credential_expires_at:
          typeof item.credential_expires_at === 'string' ? item.credential_expires_at : null,
        updated_at: item.updated_at,
      },
    ];
  });
}

function eventRows(value: unknown): AdsEvent[] {
  const rows = Array.isArray(value) ? value : value ? [value] : [];
  return rows.flatMap((item) => {
    if (!isRecord(item)) return [];
    if (
      (item.provider !== 'google_ads' && item.provider !== 'meta_ads') ||
      typeof item.account_id !== 'string' ||
      typeof item.action !== 'string' ||
      typeof item.created_at !== 'string'
    )
      return [];
    return [
      {
        provider: item.provider,
        account_id: item.account_id,
        action: item.action,
        campaign_id: typeof item.campaign_id === 'string' ? item.campaign_id : null,
        created_at: item.created_at,
      },
    ];
  });
}

function futureCredential(value: string | null) {
  if (!value) return false;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && timestamp > Date.now() + 60_000;
}

function genericLoadState(error: unknown): LoadState {
  if (error instanceof AdsProviderError && error.code === 'authorization') return 'expired';
  if (error instanceof AdsProviderError && error.code === 'network') return 'unavailable';
  return 'provider-error';
}

async function loadGoogleCampaigns(
  db: Awaited<ReturnType<typeof requireOwner>>,
  connection: AdsConnection | undefined,
  config: ReturnType<typeof googleAdsConfig>,
): Promise<CampaignsResult> {
  if (!connection) return { state: 'not-configured', campaigns: [] };
  if (!config) return { state: 'not-configured', campaigns: [] };
  try {
    const { data, error } = await db.rpc('growth_ads_credential', { p_provider: 'google_ads' });
    const row = Array.isArray(data) ? data[0] : data;
    if (error || !isRecord(row) || typeof row.encrypted_credential !== 'string')
      return { state: 'provider-error', campaigns: [] };
    const accountId = normalizeGoogleCustomerId(connection.account_id);
    if (!accountId || row.provider !== 'google_ads' || row.account_id !== accountId)
      return { state: 'provider-error', campaigns: [] };
    const refreshToken = decryptAdsCredential(
      'google_ads',
      row.encrypted_credential,
      config.encryptionKey,
    );
    const accessToken = await refreshGoogleAdsAccessToken(refreshToken, config);
    const campaigns = await listGoogleAdsCampaigns(accountId, accessToken, config);
    return { state: 'ready', campaigns };
  } catch (error) {
    return { state: genericLoadState(error), campaigns: [] };
  }
}

async function loadMetaCampaigns(
  db: Awaited<ReturnType<typeof requireOwner>>,
  connection: AdsConnection | undefined,
  config: ReturnType<typeof metaAdsConfig>,
): Promise<CampaignsResult> {
  if (!connection) return { state: 'not-configured', campaigns: [] };
  if (!config) return { state: 'not-configured', campaigns: [] };
  if (!futureCredential(connection.credential_expires_at))
    return { state: 'expired', campaigns: [] };
  try {
    const { data, error } = await db.rpc('growth_ads_credential', { p_provider: 'meta_ads' });
    const row = Array.isArray(data) ? data[0] : data;
    if (
      error ||
      !isRecord(row) ||
      typeof row.encrypted_credential !== 'string' ||
      row.provider !== 'meta_ads' ||
      row.account_id !== connection.account_id
    )
      return { state: 'provider-error', campaigns: [] };
    const accessToken = decryptAdsCredential(
      'meta_ads',
      row.encrypted_credential,
      config.encryptionKey,
    );
    const campaigns = await listMetaAdsCampaigns(connection.account_id, accessToken);
    return { state: 'ready', campaigns };
  } catch (error) {
    return { state: genericLoadState(error), campaigns: [] };
  }
}

const loadMessages: Record<LoadState, string> = {
  ready: 'Live provider read completed.',
  'not-configured': 'Provider credentials are disabled or incomplete.',
  expired: 'Access needs attention. Reconnect the provider and check its app/account permissions.',
  unavailable: 'The provider could not be reached. Retry later; no campaign change was requested.',
  'provider-error':
    'The provider rejected the request or returned an unexpected response. Review account access and app permissions.',
};

const eventLabels: Record<string, string> = {
  connected: 'Connection saved',
  disconnected: 'Connection removed',
  campaign_create_requested: 'Paused campaign creation requested',
  campaign_created_paused: 'Campaign created paused',
  campaign_pause_requested: 'Pause requested',
  campaign_paused: 'Campaign paused',
  campaign_action_failed: 'Campaign action failed',
  campaign_action_unknown: 'Campaign action outcome needs provider-side review',
};

const noticeMessages: Record<string, { text: string; success?: boolean }> = {
  connected: {
    text: 'The provider account was verified and its encrypted credential was stored.',
    success: true,
  },
  disconnected: {
    text: 'The local provider credential was removed. Revoke the app grant in Google or Meta account settings as well.',
    success: true,
  },
  created: {
    text: 'The campaign was created with PAUSED status. No ad group, ad set, or ad was created.',
    success: true,
  },
  paused: { text: 'The provider confirmed the campaign pause.', success: true },
  'created-audit-warning': {
    text: 'The provider created the campaign paused, but the local completion audit could not be confirmed. Check the provider account and audit storage.',
  },
  'paused-audit-warning': {
    text: 'The provider confirmed the pause, but the local completion audit could not be confirmed. Check the provider account and audit storage.',
  },
  'confirm-required': { text: 'Type the requested confirmation phrase and submit again.' },
  disabled: {
    text: 'This provider is disabled or its server-only settings are incomplete. No provider action was taken.',
  },
  invalid: {
    text: 'The submitted values are invalid. Check all required fields and account-currency budget limits.',
  },
  'not-connected': { text: 'Connect and verify an ad account before managing campaigns.' },
  'credential-error': {
    text: 'The stored credential could not be decrypted. No provider campaign action was taken; review the encryption-key configuration.',
  },
  'audit-unavailable': {
    text: 'A durable audit entry could not be recorded, so the provider action was not started.',
  },
  reauthorize: {
    text: 'The provider authorization is expired or insufficient. Reconnect the account and review app/account permissions.',
  },
  unknown: {
    text: 'The provider request timed out or lost its response. The campaign change may have completed; inspect the provider account before retrying.',
  },
  'provider-unavailable': {
    text: 'The provider could not be reached before the campaign operation started. No create or pause mutation was requested; retry later.',
  },
  'validation-failed': {
    text: 'Google rejected the validation-only preflight. No campaign mutation was sent; review account access, budget and campaign settings.',
  },
  'provider-failed': {
    text: 'The provider did not confirm the operation. Inspect the provider account before retrying; error details and credentials are not exposed.',
  },
  'disconnect-failed': {
    text: 'The local credential could not be removed. Check database availability and try again.',
  },
};

function eventDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? 'Unknown time' : date.toLocaleString('en-NG');
}

function providerCampaignsHint(result: CampaignsResult) {
  if (result.state === 'ready') return `${result.campaigns.length} campaigns returned (up to 100).`;
  return loadMessages[result.state];
}

function isActive(campaign: AdsCampaign) {
  return ['ACTIVE', 'ENABLED'].includes(campaign.status.toUpperCase());
}

function CampaignList({
  provider,
  campaigns,
}: {
  provider: 'google' | 'meta';
  campaigns: AdsCampaign[];
}) {
  if (!campaigns.length)
    return <p className="muted">No campaigns were returned for this account.</p>;
  return (
    <div className="ads-campaign-list">
      {campaigns.map((campaign) => (
        <article key={campaign.id} className="ads-campaign-row">
          <div className="ads-campaign-summary">
            <strong>{campaign.name}</strong>
            <small>
              ID {campaign.id}
              {campaign.objective ? ` · ${campaign.objective}` : ''}
              {campaign.channel ? ` · ${campaign.channel}` : ''}
            </small>
          </div>
          <span
            className={`badge ${isActive(campaign) ? 'campaign-status-live' : 'campaign-status-paused'}`}
          >
            {campaign.status.replaceAll('_', ' ')}
          </span>
          {isActive(campaign) ? (
            <details className="ads-pause-details">
              <summary>Pause campaign</summary>
              <form
                action={
                  provider === 'google'
                    ? pauseGoogleCampaign.bind(null, campaign.id)
                    : pauseMetaCampaign.bind(null, campaign.id)
                }
                className="profile-form"
              >
                <label>
                  Confirmation <span>*</span>
                  <input name="confirm" required pattern="PAUSE CAMPAIGN" autoComplete="off" />
                </label>
                <button className="outline-button" type="submit">
                  Confirm pause
                </button>
              </form>
            </details>
          ) : null}
        </article>
      ))}
    </div>
  );
}

function GoogleCreateForm() {
  return (
    <form action={createGoogleCampaign} className="profile-form ads-create-form">
      <label>
        Campaign name <span>*</span>
        <input name="name" required minLength={2} maxLength={128} />
      </label>
      <label>
        Daily budget, in the account currency <span>*</span>
        <input name="daily_budget" type="number" min="0.01" max="1000000" step="0.01" required />
        <small>
          Limit: 1,000,000.00 currency units per day. The new campaign and budget are created in a
          paused state.
        </small>
      </label>
      <label>
        EU political advertising <span>*</span>
        <select name="eu_political" defaultValue="" required>
          <option value="" disabled>
            Choose one
          </option>
          <option value="no">Does not contain EU political advertising</option>
          <option value="yes">Contains EU political advertising</option>
        </select>
      </label>
      <label>
        Type CREATE PAUSED to confirm <span>*</span>
        <input name="confirm" required pattern="CREATE PAUSED" autoComplete="off" />
      </label>
      <button className="gold-button" type="submit">
        Validate and create paused Search campaign
      </button>
    </form>
  );
}

function MetaCreateForm() {
  return (
    <form action={createMetaCampaign} className="profile-form ads-create-form">
      <label>
        Campaign name <span>*</span>
        <input name="name" required minLength={2} maxLength={120} />
      </label>
      <label>
        Campaign objective <span>*</span>
        <select name="objective" defaultValue="" required>
          <option value="" disabled>
            Choose an objective
          </option>
          <option value="OUTCOME_AWARENESS">Awareness</option>
          <option value="OUTCOME_TRAFFIC">Traffic</option>
          <option value="OUTCOME_ENGAGEMENT">Engagement</option>
          <option value="OUTCOME_LEADS">Leads</option>
          <option value="OUTCOME_APP_PROMOTION">App promotion</option>
          <option value="OUTCOME_SALES">Sales</option>
        </select>
      </label>
      <label>
        Special ad category <span>*</span>
        <select name="special_ad_category" defaultValue="" required>
          <option value="" disabled>
            Choose one
          </option>
          <option value="NONE">No special category</option>
          <option value="HOUSING">Housing</option>
          <option value="EMPLOYMENT">Employment</option>
          <option value="FINANCIAL_PRODUCTS_SERVICES">Financial products or services</option>
          <option value="ISSUES_ELECTIONS_POLITICS">Issues, elections or politics</option>
        </select>
      </label>
      <label>
        Special-category country code
        <input
          name="special_ad_category_country"
          maxLength={2}
          pattern="[A-Za-z]{2}"
          autoCapitalize="characters"
          placeholder="NG"
        />
        <small>
          Required for a selected special category; leave blank for no special category. For
          political ads, select the country where you are authorized to advertise.
        </small>
      </label>
      <label>
        Type CREATE PAUSED to confirm <span>*</span>
        <input name="confirm" required pattern="CREATE PAUSED" autoComplete="off" />
      </label>
      <button className="gold-button" type="submit">
        Create paused Meta campaign
      </button>
    </form>
  );
}

export default async function AdsPage({
  searchParams,
}: {
  searchParams: Promise<{ google?: string; meta?: string }>;
}) {
  const db = await requireOwner();
  const params = await searchParams;
  const [statusResult, eventResult] = await Promise.all([
    db.rpc('growth_ads_connection_status'),
    db.rpc('growth_ads_recent_events'),
  ]);
  const storageReady = !statusResult.error && !eventResult.error;
  const connections = storageReady ? connectionRows(statusResult.data) : [];
  const events = storageReady ? eventRows(eventResult.data) : [];
  const connection = (provider: Provider) => connections.find((item) => item.provider === provider);
  const google = connection('google_ads');
  const meta = connection('meta_ads');
  const googleConfig = googleAdsConfig();
  const metaConfig = metaAdsConfig();
  const [googleCampaigns, metaCampaigns] = storageReady
    ? await Promise.all([
        loadGoogleCampaigns(db, google, googleConfig),
        loadMetaCampaigns(db, meta, metaConfig),
      ])
    : [
        { state: 'provider-error', campaigns: [] } as CampaignsResult,
        { state: 'provider-error', campaigns: [] } as CampaignsResult,
      ];

  const providerNotices = [
    ['Google Ads', params.google],
    ['Meta Ads', params.meta],
  ].flatMap(([provider, code]) => {
    const message = typeof code === 'string' ? noticeMessages[code] : undefined;
    return message ? [{ provider, ...message }] : [];
  });

  return (
    <div className="growth-content">
      <div className="page-heading">
        <div>
          <div className="kicker">
            <span /> PAID MEDIA · OWNER CONTROL
          </div>
          <h1>
            Ads management<span className="gold">.</span>
          </h1>
          <p>
            Review account campaigns and create campaigns that remain paused until you configure and
            launch them directly in the provider account.
          </p>
        </div>
      </div>

      {providerNotices.map((notice) => (
        <div
          key={`${notice.provider}-${notice.text}`}
          role="status"
          className={notice.success ? 'success-alert' : 'alert'}
        >
          <strong>{notice.provider}:</strong> {notice.text}
        </div>
      ))}

      <div className="safety-banner ads-safety-banner">
        <ShieldCheck size={22} aria-hidden="true" />
        <div>
          <b>Creation is paused by design; this is not an ad-launch tool.</b>
          <p>
            The app can create Google Search or Meta campaigns in PAUSED status and pause an active
            campaign. It does not create ads, ad groups/ad sets, targeting, creatives, or audiences;
            it cannot activate, resume, delete, or raise a budget. Review all settings and policies
            in the provider account before any manual launch.
          </p>
        </div>
      </div>

      {!storageReady ? (
        <div role="alert" className="alert ads-storage-alert">
          <AlertTriangle size={18} aria-hidden="true" />
          <span>
            Ads connection storage is unavailable. Apply and verify the GrowthOS ads migration in an
            approved preview before connecting a provider.
          </span>
        </div>
      ) : null}

      <div className="ads-provider-grid">
        <section className="growth-panel ads-provider-card">
          <div className="panel-heading">
            <div>
              <div className="kicker">GOOGLE ADS</div>
              <h2>Search campaigns</h2>
            </div>
            <BadgeDollarSign size={22} className="gold" aria-hidden="true" />
          </div>
          {google ? (
            <>
              <div className="ads-account-status">
                <CheckCircle2 size={17} aria-hidden="true" />
                <div>
                  <strong>{google.account_name}</strong>
                  <small>
                    Customer {google.account_id}
                    {google.currency_code ? ` · ${google.currency_code}` : ''}
                  </small>
                </div>
              </div>
              <p className="field-hint">{providerCampaignsHint(googleCampaigns)}</p>
              {googleCampaigns.state === 'ready' ? (
                <CampaignList provider="google" campaigns={googleCampaigns.campaigns} />
              ) : null}
              {googleCampaigns.state === 'expired' ? (
                <Link
                  className="gold-button"
                  prefetch={false}
                  href={`/admin/growth-os/ads/google/connect?account_id=${encodeURIComponent(google.account_id)}`}
                >
                  Reconnect Google Ads
                </Link>
              ) : null}
              {googleCampaigns.state === 'ready' ? <GoogleCreateForm /> : null}
              <details className="ads-disconnect-details">
                <summary>Remove local Google credential</summary>
                <p className="field-hint">
                  This does not revoke Google&apos;s authorization grant. Type DISCONNECT GOOGLE to
                  confirm.
                </p>
                <form action={disconnectGoogleAds} className="profile-form">
                  <label>
                    Confirmation <span>*</span>
                    <input name="confirm" required pattern="DISCONNECT GOOGLE" autoComplete="off" />
                  </label>
                  <button className="outline-button" type="submit">
                    Remove connection
                  </button>
                </form>
              </details>
            </>
          ) : (
            <>
              <p className="muted">
                {googleConfig
                  ? 'Not connected. The account ID is checked against your Google Ads access before a credential is stored.'
                  : 'Disabled or incomplete. Enable ads management, register the exact callback, and configure the OAuth client, developer token, and encryption key.'}
              </p>
              {storageReady && googleConfig ? (
                <form
                  action="/admin/growth-os/ads/google/connect"
                  method="get"
                  className="profile-form"
                >
                  <label>
                    Google Ads customer ID <span>*</span>
                    <input
                      name="account_id"
                      inputMode="numeric"
                      maxLength={12}
                      placeholder="123-456-7890"
                      required
                    />
                  </label>
                  <button className="gold-button" type="submit">
                    Continue to Google consent
                  </button>
                </form>
              ) : null}
            </>
          )}
          <p className="field-hint">
            Google Ads API access requires an approved developer token and sufficient account
            permissions. No token values are rendered here.
          </p>
        </section>

        <section className="growth-panel ads-provider-card">
          <div className="panel-heading">
            <div>
              <div className="kicker">META MARKETING API</div>
              <h2>Meta campaigns</h2>
            </div>
            <BadgeDollarSign size={22} className="gold" aria-hidden="true" />
          </div>
          {meta ? (
            <>
              <div className="ads-account-status">
                <CheckCircle2 size={17} aria-hidden="true" />
                <div>
                  <strong>{meta.account_name}</strong>
                  <small>
                    Ad account act_{meta.account_id}
                    {meta.currency_code ? ` · ${meta.currency_code}` : ''}
                  </small>
                </div>
              </div>
              <p className="field-hint">
                {providerCampaignsHint(metaCampaigns)}
                {meta.credential_expires_at
                  ? ` Token expiry: ${eventDate(meta.credential_expires_at)}.`
                  : ''}
              </p>
              {metaCampaigns.state === 'ready' ? (
                <CampaignList provider="meta" campaigns={metaCampaigns.campaigns} />
              ) : null}
              {metaCampaigns.state === 'expired' ? (
                <Link
                  className="gold-button"
                  prefetch={false}
                  href={`/admin/growth-os/ads/meta/connect?account_id=${encodeURIComponent(meta.account_id)}`}
                >
                  Reconnect Meta Ads
                </Link>
              ) : null}
              {metaCampaigns.state === 'ready' ? <MetaCreateForm /> : null}
              <details className="ads-disconnect-details">
                <summary>Remove local Meta credential</summary>
                <p className="field-hint">
                  This does not revoke Meta&apos;s app grant. Type DISCONNECT META to confirm.
                </p>
                <form action={disconnectMetaAds} className="profile-form">
                  <label>
                    Confirmation <span>*</span>
                    <input name="confirm" required pattern="DISCONNECT META" autoComplete="off" />
                  </label>
                  <button className="outline-button" type="submit">
                    Remove connection
                  </button>
                </form>
              </details>
            </>
          ) : (
            <>
              <p className="muted">
                {metaConfig
                  ? 'Not connected. The account ID is checked against the Meta Marketing API before a credential is stored.'
                  : 'Disabled or incomplete. Enable ads management, register the exact callback, and configure the Meta app credentials and encryption key.'}
              </p>
              {storageReady && metaConfig ? (
                <form
                  action="/admin/growth-os/ads/meta/connect"
                  method="get"
                  className="profile-form"
                >
                  <label>
                    Meta ad account ID <span>*</span>
                    <input
                      name="account_id"
                      inputMode="numeric"
                      maxLength={24}
                      placeholder="act_123456789"
                      required
                    />
                  </label>
                  <button className="gold-button" type="submit">
                    Continue to Meta consent
                  </button>
                </form>
              ) : null}
            </>
          )}
          <p className="field-hint">
            Meta app review and asset access may be required. This page requests only the configured
            Ads scopes; credentials remain encrypted at rest.
          </p>
        </section>
      </div>

      <section className="growth-panel ads-audit-panel">
        <div className="panel-heading">
          <div>
            <div className="kicker">OWNER AUDIT</div>
            <h2>Recent Ads connection & action events</h2>
          </div>
          <CircleHelp size={20} aria-hidden="true" />
        </div>
        {!storageReady ? (
          <p className="muted">Events are unavailable until the ads migration has been applied.</p>
        ) : events.length ? (
          <div className="ads-event-list">
            {events.map((event, index) => (
              <div key={`${event.provider}-${event.created_at}-${event.action}-${index}`}>
                <span className="timeline-dot" aria-hidden="true" />
                <div>
                  <strong>{eventLabels[event.action] ?? 'Ads event'}</strong>
                  <small>
                    {event.provider === 'google_ads' ? 'Google Ads' : 'Meta Ads'} ·{' '}
                    {event.account_id}
                    {event.campaign_id ? ` · campaign ${event.campaign_id}` : ''} ·{' '}
                    {eventDate(event.created_at)}
                  </small>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="muted">No local Ads events recorded yet.</p>
        )}
        <p className="field-hint">
          This local log is an operational audit aid, not a substitute for Google or Meta&apos;s
          account-level activity history.
        </p>
      </section>

      <p className="muted ads-footer-note">
        Campaign status is read directly from the provider when this owner page loads. Provider
        permissions, policies, billing and delivery settings remain managed in the provider account.{' '}
        <Link href="/admin/growth-os/settings">Review server integration settings</Link> ·{' '}
        <a href="https://ads.google.com/" target="_blank" rel="noreferrer">
          Google Ads <ArrowUpRight size={12} aria-hidden="true" />
        </a>{' '}
        ·{' '}
        <a href="https://www.facebook.com/adsmanager/" target="_blank" rel="noreferrer">
          Meta Ads Manager <ArrowUpRight size={12} aria-hidden="true" />
        </a>
      </p>
    </div>
  );
}
