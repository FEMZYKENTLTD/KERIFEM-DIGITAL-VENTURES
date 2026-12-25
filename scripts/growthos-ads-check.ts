import assert from 'node:assert/strict';
import { randomBytes, createHash } from 'node:crypto';
import {
  createAdsOAuthState,
  adsManagementEnabled,
  decryptAdsCredential,
  encryptAdsCredential,
  googleAdsConfig,
  metaAdsConfig,
  normalizeGoogleCustomerId,
  normalizeMetaAccountId,
  validateAdsOAuthState,
} from '../lib/growth/ads-oauth';
import {
  AdsProviderError,
  createGooglePausedCampaign,
  createMetaPausedCampaign,
  decimalBudgetToMicros,
  exchangeGoogleAdsCode,
  exchangeMetaAdsCode,
  getGoogleAdsAccount,
  getMetaAdsAccount,
  listGoogleAdsCampaigns,
  listMetaAdsCampaigns,
  pauseGoogleAdsCampaign,
  pauseMetaAdsCampaign,
  refreshGoogleAdsAccessToken,
} from '../lib/growth/ads-platforms';

const OWNER = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const GOOGLE_ID = '1234567890';
const META_ID = '123456789012345';
const googleEnv = (key: Buffer) => ({
  GROWTHOS_ADS_MANAGEMENT_ENABLED: 'true',
  GROWTHOS_ADS_ENCRYPTION_KEY: key.toString('base64'),
  GROWTHOS_GOOGLE_ADS_CLIENT_ID: 'google-client.apps.googleusercontent.com',
  GROWTHOS_GOOGLE_ADS_CLIENT_SECRET: 'google-secret',
  GROWTHOS_GOOGLE_ADS_DEVELOPER_TOKEN: 'developer-token',
  GROWTHOS_GOOGLE_ADS_LOGIN_CUSTOMER_ID: '111-222-3333',
  GROWTHOS_GOOGLE_ADS_REDIRECT_URI: 'https://preview.example/admin/growth-os/ads/google/callback',
});
const metaEnv = (key: Buffer) => ({
  GROWTHOS_ADS_MANAGEMENT_ENABLED: 'true',
  GROWTHOS_ADS_ENCRYPTION_KEY: key.toString('base64'),
  GROWTHOS_META_ADS_APP_ID: '1234567890',
  GROWTHOS_META_ADS_APP_SECRET: 'meta-secret',
  GROWTHOS_META_ADS_REDIRECT_URI: 'https://preview.example/admin/growth-os/ads/meta/callback',
});
const requestUrl = (url: RequestInfo | URL) => String(url);

async function main() {
  const key = randomBytes(32);
  const wrongKey = randomBytes(32);
  const google = googleAdsConfig(googleEnv(key));
  const meta = metaAdsConfig(metaEnv(key));
  assert.ok(google);
  assert.ok(meta);
  assert.equal(adsManagementEnabled(googleEnv(key)), true);
  assert.equal(
    adsManagementEnabled({ ...googleEnv(key), GROWTHOS_ADS_MANAGEMENT_ENABLED: 'false' }),
    false,
  );
  assert.equal(adsManagementEnabled({}), false);
  assert.equal(google.developerToken, 'developer-token');
  assert.equal(google.loginCustomerId, '1112223333');
  assert.equal(
    googleAdsConfig({ ...googleEnv(key), GROWTHOS_ADS_MANAGEMENT_ENABLED: 'false' }),
    null,
  );
  assert.equal(
    googleAdsConfig({ ...googleEnv(key), GROWTHOS_GOOGLE_ADS_DEVELOPER_TOKEN: '' }),
    null,
  );
  assert.equal(
    googleAdsConfig({
      ...googleEnv(key),
      GROWTHOS_GOOGLE_ADS_REDIRECT_URI:
        'http://preview.example/admin/growth-os/ads/google/callback',
    }),
    null,
  );
  assert.equal(metaAdsConfig({ ...metaEnv(key), GROWTHOS_META_ADS_APP_ID: 'app<script>' }), null);
  assert.equal(metaAdsConfig({ ...metaEnv(key), GROWTHOS_ADS_MANAGEMENT_ENABLED: 'false' }), null);
  assert.equal(
    metaAdsConfig({
      ...metaEnv(key),
      GROWTHOS_META_ADS_REDIRECT_URI: 'https://preview.example/callback?x=1',
    }),
    null,
  );

  assert.equal(normalizeGoogleCustomerId(' 123-456-7890 '), GOOGLE_ID);
  assert.equal(normalizeGoogleCustomerId('123456789'), null);
  assert.equal(normalizeGoogleCustomerId('123x4567890'), null);
  assert.equal(normalizeMetaAccountId('act_123456789012345'), META_ID);
  assert.equal(normalizeMetaAccountId('1'), null);

  const issuedAt = 1_700_000_000_000;
  const stateGoogle = createAdsOAuthState('google_ads', '123-456-7890', OWNER, key, issuedAt);
  assert.ok(stateGoogle.verifier);
  assert.deepEqual(
    validateAdsOAuthState(
      'google_ads',
      stateGoogle.cookie,
      stateGoogle.state,
      OWNER,
      key,
      issuedAt,
    ),
    { accountId: GOOGLE_ID, verifier: stateGoogle.verifier },
  );
  assert.equal(
    validateAdsOAuthState(
      'google_ads',
      stateGoogle.cookie,
      stateGoogle.state,
      OTHER,
      key,
      issuedAt,
    ),
    null,
  );
  assert.equal(
    validateAdsOAuthState('meta_ads', stateGoogle.cookie, stateGoogle.state, OWNER, key, issuedAt),
    null,
  );
  assert.equal(
    validateAdsOAuthState(
      'google_ads',
      stateGoogle.cookie,
      randomBytes(32).toString('base64url'),
      OWNER,
      key,
      issuedAt,
    ),
    null,
  );
  assert.equal(
    validateAdsOAuthState(
      'google_ads',
      stateGoogle.cookie,
      stateGoogle.state,
      OWNER,
      wrongKey,
      issuedAt,
    ),
    null,
  );
  assert.equal(
    validateAdsOAuthState(
      'google_ads',
      stateGoogle.cookie,
      stateGoogle.state,
      OWNER,
      key,
      issuedAt + 600_001,
    ),
    null,
  );
  assert.equal(
    validateAdsOAuthState(
      'google_ads',
      stateGoogle.cookie,
      stateGoogle.state,
      OWNER,
      key,
      issuedAt - 1,
    ),
    null,
  );
  assert.equal(
    validateAdsOAuthState('google_ads', 'bad.cookie', stateGoogle.state, OWNER, key, issuedAt),
    null,
  );
  assert.equal(
    validateAdsOAuthState('google_ads', undefined, stateGoogle.state, OWNER, key, issuedAt),
    null,
  );
  const stateMeta = createAdsOAuthState('meta_ads', `act_${META_ID}`, OWNER, key, issuedAt);
  assert.equal(stateMeta.verifier, null);
  assert.deepEqual(
    validateAdsOAuthState('meta_ads', stateMeta.cookie, stateMeta.state, OWNER, key, issuedAt),
    { accountId: META_ID, verifier: null },
  );
  assert.throws(() => createAdsOAuthState('google_ads', 'invalid', OWNER, key, issuedAt));

  const encryptedGoogle = encryptAdsCredential('google_ads', 'google-refresh-secret', key);
  assert.match(encryptedGoogle, /^v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]+$/);
  assert.ok(!encryptedGoogle.includes('google-refresh-secret'));
  assert.equal(decryptAdsCredential('google_ads', encryptedGoogle, key), 'google-refresh-secret');
  assert.throws(() => decryptAdsCredential('meta_ads', encryptedGoogle, key));
  assert.throws(() => decryptAdsCredential('google_ads', encryptedGoogle, wrongKey));
  assert.throws(() => decryptAdsCredential('google_ads', 'bad', key));
  assert.throws(() => encryptAdsCredential('google_ads', 'token', Buffer.alloc(16)));

  assert.equal(decimalBudgetToMicros('1'), '1000000');
  assert.equal(decimalBudgetToMicros('35.50'), '35500000');
  assert.equal(decimalBudgetToMicros('1000000.00'), '1000000000000');
  assert.equal(decimalBudgetToMicros('1000000.01'), null);
  assert.equal(decimalBudgetToMicros('0'), null);
  assert.equal(decimalBudgetToMicros('01.00'), null);
  assert.equal(decimalBudgetToMicros('1.001'), null);

  const verifier = randomBytes(32).toString('base64url');
  let exchangeCalled = false;
  const exchangedGoogle = await exchangeGoogleAdsCode(
    'oauth-code',
    verifier,
    google,
    async (url, options) => {
      exchangeCalled = true;
      assert.equal(requestUrl(url), 'https://oauth2.googleapis.com/token');
      assert.equal(options?.method, 'POST');
      assert.equal(options?.redirect, 'error');
      const form = options?.body as URLSearchParams;
      assert.equal(form.get('code_verifier'), verifier);
      assert.equal(form.get('client_secret'), 'google-secret');
      return Response.json({
        access_token: 'google-access',
        refresh_token: 'google-refresh',
        expires_in: 3600,
        scope: 'openid https://www.googleapis.com/auth/adwords',
      });
    },
  );
  assert.equal(exchangeCalled, true);
  assert.deepEqual(exchangedGoogle, {
    accessToken: 'google-access',
    refreshToken: 'google-refresh',
  });
  await assert.rejects(
    () =>
      exchangeGoogleAdsCode('oauth-code', 'short-verifier', google, async () => Response.json({})),
    (error: unknown) => error instanceof AdsProviderError && error.code === 'response',
  );
  await assert.rejects(
    () =>
      exchangeGoogleAdsCode('oauth-code', verifier, google, async () =>
        Response.json({ access_token: 'a', refresh_token: 'r', expires_in: 60, scope: 'openid' }),
      ),
    (error: unknown) => error instanceof AdsProviderError && error.code === 'authorization',
  );

  const refreshed = await refreshGoogleAdsAccessToken('refresh', google, async (_url, options) => {
    assert.equal(options?.method, 'POST');
    assert.equal(
      new URLSearchParams(options?.body as URLSearchParams).get('grant_type'),
      'refresh_token',
    );
    return Response.json({ access_token: 'fresh-access', expires_in: 3600 });
  });
  assert.equal(refreshed, 'fresh-access');

  let googleAccountHeaders: HeadersInit | undefined;
  const googleAccount = await getGoogleAdsAccount(
    GOOGLE_ID,
    'access',
    google,
    async (url, options) => {
      assert.match(
        requestUrl(url),
        /googleads\.googleapis\.com\/v26\/customers\/1234567890\/googleAds:searchStream$/,
      );
      googleAccountHeaders = options?.headers;
      assert.match(String(options?.body), /customer\.currency_code/);
      return Response.json([
        {
          results: [
            {
              customer: { id: GOOGLE_ID, descriptiveName: 'Example Account', currencyCode: 'NGN' },
            },
          ],
        },
      ]);
    },
  );
  assert.deepEqual(googleAccount, { id: GOOGLE_ID, name: 'Example Account', currencyCode: 'NGN' });
  assert.equal(new Headers(googleAccountHeaders).get('developer-token'), 'developer-token');
  assert.equal(new Headers(googleAccountHeaders).get('login-customer-id'), '1112223333');

  const googleCampaigns = await listGoogleAdsCampaigns(
    GOOGLE_ID,
    'access',
    google,
    async (_url, options) => {
      assert.match(String(options?.body), /campaign\.status != REMOVED/);
      return Response.json([
        {
          results: [
            {
              campaign: {
                id: '44',
                name: 'Search One',
                status: 'PAUSED',
                advertisingChannelType: 'SEARCH',
              },
            },
            {
              campaign: {
                id: '45',
                name: 'Search Two',
                status: 'ENABLED',
                advertisingChannelType: 'SEARCH',
              },
            },
            { campaign: { id: 'malformed', name: 'Bad' } },
          ],
        },
      ]);
    },
  );
  assert.deepEqual(googleCampaigns, [
    { id: '44', name: 'Search One', status: 'PAUSED', objective: null, channel: 'SEARCH' },
    { id: '45', name: 'Search Two', status: 'ENABLED', objective: null, channel: 'SEARCH' },
  ]);

  let googleMutations = 0;
  let validatedPaused = false;
  const createdGoogle = await createGooglePausedCampaign(
    {
      customerId: GOOGLE_ID,
      name: 'Paused search test',
      dailyBudgetMicros: '35500000',
      containsEuPoliticalAdvertising: false,
    },
    'access',
    google,
    async (_url, options) => {
      const request = JSON.parse(String(options?.body));
      googleMutations += 1;
      const operations = request.mutateOperations;
      const campaign = operations[1].campaignOperation.create;
      assert.equal(campaign.status, 'PAUSED');
      assert.equal(
        campaign.containsEuPoliticalAdvertising,
        'DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING',
      );
      if (request.validateOnly) {
        validatedPaused = true;
        return Response.json({});
      }
      return Response.json({
        mutateOperationResponses: [
          { campaignBudgetResult: { resourceName: `customers/${GOOGLE_ID}/campaignBudgets/99` } },
          { campaignResult: { resourceName: `customers/${GOOGLE_ID}/campaigns/55` } },
        ],
      });
    },
  );
  assert.equal(googleMutations, 2);
  assert.equal(validatedPaused, true);
  assert.deepEqual(createdGoogle, {
    id: '55',
    resourceName: `customers/${GOOGLE_ID}/campaigns/55`,
  });
  let preflightCalls = 0;
  await assert.rejects(
    () =>
      createGooglePausedCampaign(
        {
          customerId: GOOGLE_ID,
          name: 'Preflight rejected',
          dailyBudgetMicros: '1000000',
          containsEuPoliticalAdvertising: false,
        },
        'access',
        google,
        async () => {
          preflightCalls += 1;
          return Response.json({ error: { message: 'not exposed to the app' } }, { status: 400 });
        },
      ),
    (error: unknown) => error instanceof AdsProviderError && error.code === 'preflight',
  );
  assert.equal(preflightCalls, 1);
  let preflightNetworkCalls = 0;
  await assert.rejects(
    () =>
      createGooglePausedCampaign(
        {
          customerId: GOOGLE_ID,
          name: 'Preflight transport failure',
          dailyBudgetMicros: '1000000',
          containsEuPoliticalAdvertising: false,
        },
        'access',
        google,
        async () => {
          preflightNetworkCalls += 1;
          throw new Error('simulated validation-only transport failure');
        },
      ),
    (error: unknown) => error instanceof AdsProviderError && error.code === 'preflight-network',
  );
  assert.equal(preflightNetworkCalls, 1);
  let preflightServerErrors = 0;
  await assert.rejects(
    () =>
      createGooglePausedCampaign(
        {
          customerId: GOOGLE_ID,
          name: 'Preflight server error',
          dailyBudgetMicros: '1000000',
          containsEuPoliticalAdvertising: false,
        },
        'access',
        google,
        async () => {
          preflightServerErrors += 1;
          return Response.json({ error: { message: 'provider unavailable' } }, { status: 503 });
        },
      ),
    (error: unknown) =>
      error instanceof AdsProviderError && error.code === 'provider' && error.httpStatus === 503,
  );
  assert.equal(preflightServerErrors, 1);
  await assert.rejects(
    () =>
      createGooglePausedCampaign(
        {
          customerId: GOOGLE_ID,
          name: 'Over budget',
          dailyBudgetMicros: '1000000000001',
          containsEuPoliticalAdvertising: false,
        },
        'access',
        google,
        async () => Response.json({}),
      ),
    (error: unknown) => error instanceof AdsProviderError && error.code === 'response',
  );

  let googlePauseBody = '';
  await pauseGoogleAdsCampaign(GOOGLE_ID, '55', 'access', google, async (url, options) => {
    assert.match(requestUrl(url), /campaigns:mutate$/);
    googlePauseBody = String(options?.body);
    return Response.json({ results: [{}] });
  });
  assert.match(googlePauseBody, /"status":"PAUSED"/);

  const metaExchanges: string[] = [];
  const exchangedMeta = await exchangeMetaAdsCode('meta-code', meta, async (url, options) => {
    const parsed = new URL(requestUrl(url));
    metaExchanges.push(parsed.searchParams.get('grant_type') ?? 'short');
    assert.equal(options?.method, 'GET');
    assert.equal(options?.redirect, 'error');
    assert.equal(parsed.searchParams.get('client_secret'), 'meta-secret');
    if (parsed.searchParams.get('grant_type') === 'fb_exchange_token')
      return Response.json({ access_token: 'meta-long', expires_in: 5_184_000 });
    assert.equal(parsed.searchParams.get('code'), 'meta-code');
    return Response.json({ access_token: 'meta-short', expires_in: 3600 });
  });
  assert.deepEqual(metaExchanges, ['short', 'fb_exchange_token']);
  assert.equal(exchangedMeta.accessToken, 'meta-long');
  assert.ok(Date.parse(exchangedMeta.expiresAt) > Date.now());

  const metaAccount = await getMetaAdsAccount(META_ID, 'meta-token', async (url, options) => {
    const parsed = new URL(requestUrl(url));
    assert.equal(parsed.pathname, `/v27.0/act_${META_ID}`);
    assert.equal(parsed.searchParams.get('fields'), 'id,name,currency,account_status');
    assert.equal(new Headers(options?.headers).get('authorization'), 'Bearer meta-token');
    return Response.json({
      id: `act_${META_ID}`,
      name: 'Meta Example',
      currency: 'NGN',
      account_status: 1,
    });
  });
  assert.deepEqual(metaAccount, { id: META_ID, name: 'Meta Example', currencyCode: 'NGN' });

  const metaCampaigns = await listMetaAdsCampaigns(META_ID, 'meta-token', async (url) => {
    const parsed = new URL(requestUrl(url));
    assert.equal(parsed.pathname, `/v27.0/act_${META_ID}/campaigns`);
    assert.equal(parsed.searchParams.get('limit'), '100');
    return Response.json({
      data: [
        { id: '71', name: 'Meta paused', status: 'PAUSED', objective: 'OUTCOME_LEADS' },
        { id: '72', name: 'Meta active', effective_status: 'ACTIVE', objective: 'OUTCOME_TRAFFIC' },
        { id: {}, name: 'Bad record' },
      ],
    });
  });
  assert.deepEqual(metaCampaigns, [
    { id: '71', name: 'Meta paused', status: 'PAUSED', objective: 'OUTCOME_LEADS', channel: null },
    {
      id: '72',
      name: 'Meta active',
      status: 'ACTIVE',
      objective: 'OUTCOME_TRAFFIC',
      channel: null,
    },
  ]);

  let metaCreateBody = '';
  const metaCreated = await createMetaPausedCampaign(
    {
      accountId: META_ID,
      name: 'Meta paused test',
      objective: 'OUTCOME_LEADS',
      specialAdCategory: 'HOUSING',
      specialAdCategoryCountry: 'ng',
    },
    'meta-token',
    async (_url, options) => {
      metaCreateBody = String(options?.body);
      assert.equal(options?.method, 'POST');
      return Response.json({ id: '73' });
    },
  );
  assert.equal(metaCreated, '73');
  const metaCreateParams = new URLSearchParams(metaCreateBody);
  assert.equal(metaCreateParams.get('status'), 'PAUSED');
  assert.equal(metaCreateParams.get('special_ad_categories'), '["HOUSING"]');
  assert.equal(metaCreateParams.get('special_ad_category_country'), '["NG"]');
  await assert.rejects(
    () =>
      createMetaPausedCampaign(
        {
          accountId: META_ID,
          name: 'Missing category country',
          objective: 'OUTCOME_LEADS',
          specialAdCategory: 'HOUSING',
          specialAdCategoryCountry: '',
        },
        'meta-token',
        async () => Response.json({ id: '74' }),
      ),
    (error: unknown) => error instanceof AdsProviderError && error.code === 'response',
  );

  let metaPauseCalls = 0;
  await pauseMetaAdsCampaign(META_ID, '73', 'meta-token', async (url, options) => {
    metaPauseCalls += 1;
    const parsed = new URL(requestUrl(url));
    if (options?.method === 'GET') {
      assert.equal(parsed.pathname, '/v27.0/73');
      return Response.json({ id: '73', account_id: `act_${META_ID}` });
    }
    assert.equal(parsed.pathname, '/v27.0/73');
    assert.equal(new URLSearchParams(options?.body as URLSearchParams).get('status'), 'PAUSED');
    return Response.json({ success: true });
  });
  assert.equal(metaPauseCalls, 2);
  let attemptedMetaUpdate = false;
  await assert.rejects(
    () =>
      pauseMetaAdsCampaign(META_ID, '73', 'meta-token', async (_url, options) => {
        if (options?.method === 'GET') return Response.json({ id: '73', account_id: '999999' });
        attemptedMetaUpdate = true;
        return Response.json({ success: true });
      }),
    (error: unknown) => error instanceof AdsProviderError && error.code === 'not-found',
  );
  assert.equal(attemptedMetaUpdate, false);

  await assert.rejects(
    () => listMetaAdsCampaigns(META_ID, 'token', async () => new Response('{}', { status: 403 })),
    (error: unknown) => error instanceof AdsProviderError && error.code === 'authorization',
  );
  await assert.rejects(
    () =>
      listGoogleAdsCampaigns(GOOGLE_ID, 'token', google, async () => {
        throw new Error('network');
      }),
    (error: unknown) => error instanceof AdsProviderError && error.code === 'network',
  );
  assert.equal(createHash('sha256').update(verifier).digest('base64url').length, 43);

  console.log(
    'GrowthOS Ads OAuth, encryption, request validation and mocked-provider checks passed; no live Ads API was called.',
  );
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
