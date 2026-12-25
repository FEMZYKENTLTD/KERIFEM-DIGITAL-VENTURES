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
  completeGoogleAdsOAuthCallback,
  completeMetaAdsOAuthCallback,
  finishAdsOAuthCallback,
} from '../lib/growth/ads-oauth-callback';
import {
  persistAdsAuditEvent,
  recordAdsMutationFailure,
  runAdsMutationAfterAudit,
} from '../lib/growth/ads-audit';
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

  const callbackGoogleState = createAdsOAuthState('google_ads', GOOGLE_ID, OWNER, key);
  let googleCallbackProviderCalls = 0;
  const googleCallbackSaves: Array<Record<string, unknown>> = [];
  const googleCallbackDependencies = {
    exchangeCode: async (code: string, callbackVerifier: string) => {
      googleCallbackProviderCalls += 1;
      assert.equal(code, 'google-callback-code');
      assert.equal(callbackVerifier, callbackGoogleState.verifier);
      return { accessToken: 'callback-google-access', refreshToken: 'callback-google-refresh' };
    },
    getAccount: async (accountId: string) => {
      googleCallbackProviderCalls += 1;
      assert.equal(accountId, GOOGLE_ID);
      return { id: GOOGLE_ID, name: 'Callback Google', currencyCode: 'NGN' };
    },
  };
  const googleCallbackStatus = await completeGoogleAdsOAuthCallback(
    {
      rawCookie: callbackGoogleState.cookie,
      state: callbackGoogleState.state,
      code: 'google-callback-code',
      userId: OWNER,
      config: google,
      saveCredential: async (value) => {
        googleCallbackSaves.push(value);
        return { data: true, error: null };
      },
    },
    googleCallbackDependencies,
  );
  assert.equal(googleCallbackStatus, 'connected');
  assert.equal(googleCallbackProviderCalls, 2);
  assert.equal(googleCallbackSaves.length, 1);
  const savedGoogleCallback = googleCallbackSaves[0];
  assert.equal(savedGoogleCallback.provider, 'google_ads');
  assert.equal(savedGoogleCallback.accountId, GOOGLE_ID);
  assert.equal(
    decryptAdsCredential('google_ads', String(savedGoogleCallback.encryptedCredential), key),
    'callback-google-refresh',
  );
  const invalidGoogleCallbacks = [
    { rawCookie: undefined, state: callbackGoogleState.state, userId: OWNER },
    { rawCookie: 'malformed-cookie', state: callbackGoogleState.state, userId: OWNER },
    {
      rawCookie: callbackGoogleState.cookie,
      state: randomBytes(32).toString('base64url'),
      userId: OWNER,
    },
    { rawCookie: callbackGoogleState.cookie, state: callbackGoogleState.state, userId: OTHER },
  ];
  for (const invalid of invalidGoogleCallbacks) {
    const status = await completeGoogleAdsOAuthCallback(
      {
        ...invalid,
        code: 'google-callback-code',
        config: google,
        saveCredential: async () => {
          throw new Error('invalid OAuth state must not persist a credential');
        },
      },
      googleCallbackDependencies,
    );
    assert.equal(status, 'failed');
  }
  assert.equal(googleCallbackProviderCalls, 2, 'invalid cookie/state never reaches the provider');
  const googleExchangeFailure = await completeGoogleAdsOAuthCallback(
    {
      rawCookie: callbackGoogleState.cookie,
      state: callbackGoogleState.state,
      code: 'google-callback-code',
      userId: OWNER,
      config: google,
      saveCredential: async () => {
        throw new Error('failed exchange must not persist a credential');
      },
    },
    { exchangeCode: async () => Promise.reject(new Error('mock OAuth exchange failure')) },
  );
  assert.equal(googleExchangeFailure, 'failed');
  const googlePersistenceFailure = await completeGoogleAdsOAuthCallback(
    {
      rawCookie: callbackGoogleState.cookie,
      state: callbackGoogleState.state,
      code: 'google-callback-code',
      userId: OWNER,
      config: google,
      saveCredential: async () => ({ data: false, error: new Error('mock RPC failure') }),
    },
    googleCallbackDependencies,
  );
  assert.equal(googlePersistenceFailure, 'failed');

  const callbackMetaState = createAdsOAuthState('meta_ads', META_ID, OWNER, key);
  let metaCallbackSaves = 0;
  const metaCallbackStatus = await completeMetaAdsOAuthCallback(
    {
      rawCookie: callbackMetaState.cookie,
      state: callbackMetaState.state,
      code: 'meta-callback-code',
      userId: OWNER,
      config: meta,
      saveCredential: async (value) => {
        metaCallbackSaves += 1;
        assert.equal(value.provider, 'meta_ads');
        assert.equal(value.accountId, META_ID);
        assert.equal(
          decryptAdsCredential('meta_ads', value.encryptedCredential, key),
          'callback-meta-access',
        );
        return { data: true, error: null };
      },
    },
    {
      exchangeCode: async () => ({
        accessToken: 'callback-meta-access',
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      }),
      getAccount: async (accountId) => ({
        id: accountId,
        name: 'Callback Meta',
        currencyCode: 'NGN',
      }),
    },
  );
  assert.equal(metaCallbackStatus, 'connected');
  assert.equal(metaCallbackSaves, 1);
  let invalidMetaProviderCalls = 0;
  const invalidMetaCallback = await completeMetaAdsOAuthCallback(
    {
      rawCookie: callbackMetaState.cookie,
      state: randomBytes(32).toString('base64url'),
      code: 'meta-callback-code',
      userId: OWNER,
      config: meta,
      saveCredential: async () => {
        throw new Error('invalid Meta state must not persist a credential');
      },
    },
    {
      exchangeCode: async () => {
        invalidMetaProviderCalls += 1;
        throw new Error('invalid Meta state reached provider');
      },
    },
  );
  assert.equal(invalidMetaCallback, 'failed');
  assert.equal(invalidMetaProviderCalls, 0, 'invalid Meta state never reaches the provider');

  let failedMetaSaves = 0;
  const metaExchangeFailure = await completeMetaAdsOAuthCallback(
    {
      rawCookie: callbackMetaState.cookie,
      state: callbackMetaState.state,
      code: 'meta-callback-code',
      userId: OWNER,
      config: meta,
      saveCredential: async () => {
        failedMetaSaves += 1;
        return { data: true, error: null };
      },
    },
    { exchangeCode: async () => Promise.reject(new Error('mock Meta permission error')) },
  );
  assert.equal(metaExchangeFailure, 'failed');
  assert.equal(failedMetaSaves, 0, 'Meta OAuth failures never persist a credential');

  const failedCallbackResponse = finishAdsOAuthCallback('google_ads', 'failed', google.redirectUri);
  assert.equal(failedCallbackResponse.status, 307);
  assert.equal(
    new URL(failedCallbackResponse.headers.get('location') ?? '').searchParams.get('google'),
    'failed',
  );
  assert.equal(failedCallbackResponse.headers.get('cache-control'), 'no-store');
  assert.equal(failedCallbackResponse.headers.get('referrer-policy'), 'no-referrer');
  const clearedGoogleCookie = failedCallbackResponse.headers.get('set-cookie') ?? '';
  assert.match(clearedGoogleCookie, /__Host-growthos-ads-google-oauth=;/);
  assert.match(clearedGoogleCookie, /Path=\//i);
  assert.match(clearedGoogleCookie, /Max-Age=0/i);
  assert.match(clearedGoogleCookie, /HttpOnly/i);
  assert.match(clearedGoogleCookie, /Secure/i);
  assert.match(clearedGoogleCookie, /SameSite=Lax/i);
  const failedMetaResponse = finishAdsOAuthCallback('meta_ads', 'failed', meta.redirectUri);
  assert.equal(
    new URL(failedMetaResponse.headers.get('location') ?? '').searchParams.get('meta'),
    'failed',
  );
  assert.match(
    failedMetaResponse.headers.get('set-cookie') ?? '',
    /__Host-growthos-ads-meta-oauth=;.*Max-Age=0/i,
  );

  let auditGatedMutationCalls = 0;
  const auditUnavailable = await runAdsMutationAfterAudit(
    async () => {
      throw new Error('mock audit persistence failure');
    },
    async () => {
      auditGatedMutationCalls += 1;
      return 'should-not-run';
    },
  );
  assert.deepEqual(auditUnavailable, { started: false });
  assert.equal(
    auditGatedMutationCalls,
    0,
    'mutation is blocked when the requested audit is not durable',
  );
  const auditAvailable = await runAdsMutationAfterAudit(
    async () => true,
    async () => {
      auditGatedMutationCalls += 1;
      return 'single-attempt';
    },
  );
  assert.deepEqual(auditAvailable, { started: true, value: 'single-attempt' });
  assert.equal(auditGatedMutationCalls, 1);
  assert.equal(
    await persistAdsAuditEvent(async () => {
      throw new Error('mock outcome audit persistence failure');
    }),
    false,
  );
  const attemptedFailureActions: string[] = [];
  const ambiguousAuditFailure = await recordAdsMutationFailure(async (action) => {
    attemptedFailureActions.push(action);
    throw new Error('mock audit store unavailable');
  }, new AdsProviderError('unknown'));
  assert.deepEqual(ambiguousAuditFailure, {
    action: 'campaign_action_unknown',
    recorded: false,
  });
  const definiteAudit = await recordAdsMutationFailure(
    async (action) => {
      attemptedFailureActions.push(action);
      return true;
    },
    new AdsProviderError('provider', 400),
  );
  assert.deepEqual(definiteAudit, { action: 'campaign_action_failed', recorded: true });
  const preMutationNetworkAudit = await recordAdsMutationFailure(
    async (action) => {
      attemptedFailureActions.push(action);
      return true;
    },
    new AdsProviderError('network'),
    false,
  );
  assert.deepEqual(preMutationNetworkAudit, { action: 'campaign_action_failed', recorded: true });
  const mutationNetworkAudit = await recordAdsMutationFailure(
    async (action) => {
      attemptedFailureActions.push(action);
      return true;
    },
    new AdsProviderError('network'),
    true,
  );
  assert.deepEqual(mutationNetworkAudit, { action: 'campaign_action_unknown', recorded: true });
  assert.deepEqual(attemptedFailureActions, [
    'campaign_action_unknown',
    'campaign_action_failed',
    'campaign_action_failed',
    'campaign_action_unknown',
  ]);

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

  const googleMutationInput = {
    customerId: GOOGLE_ID,
    name: 'Mutation outcome test',
    dailyBudgetMicros: '1000000',
    containsEuPoliticalAdvertising: false,
  };
  let definiteGoogleMutationCalls = 0;
  await assert.rejects(
    () =>
      createGooglePausedCampaign(googleMutationInput, 'access', google, async (_url, options) => {
        definiteGoogleMutationCalls += 1;
        const payload = JSON.parse(String(options?.body));
        return payload.validateOnly
          ? Response.json({})
          : Response.json({ error: { message: 'rejected before mutation' } }, { status: 400 });
      }),
    (error: unknown) =>
      error instanceof AdsProviderError && error.code === 'provider' && error.httpStatus === 400,
  );
  assert.equal(
    definiteGoogleMutationCalls,
    2,
    'one validateOnly request and one definite mutation',
  );

  let ambiguousGoogleMutationCalls = 0;
  await assert.rejects(
    () =>
      createGooglePausedCampaign(googleMutationInput, 'access', google, async (_url, options) => {
        ambiguousGoogleMutationCalls += 1;
        const payload = JSON.parse(String(options?.body));
        return payload.validateOnly
          ? Response.json({})
          : Response.json({ error: { message: 'upstream timed out' } }, { status: 503 });
      }),
    (error: unknown) =>
      error instanceof AdsProviderError && error.code === 'unknown' && error.httpStatus === 503,
  );
  assert.equal(
    ambiguousGoogleMutationCalls,
    2,
    'a 503 after validation is ambiguous and is never retried',
  );

  let networkGoogleMutationCalls = 0;
  await assert.rejects(
    () =>
      createGooglePausedCampaign(googleMutationInput, 'access', google, async (_url, options) => {
        networkGoogleMutationCalls += 1;
        const payload = JSON.parse(String(options?.body));
        if (payload.validateOnly) return Response.json({});
        throw new Error('simulated lost response after possible creation');
      }),
    (error: unknown) => error instanceof AdsProviderError && error.code === 'unknown',
  );
  assert.equal(networkGoogleMutationCalls, 2, 'the ambiguous real mutation is sent exactly once');

  let malformedGoogleMutationCalls = 0;
  await assert.rejects(
    () =>
      createGooglePausedCampaign(googleMutationInput, 'access', google, async (_url, options) => {
        malformedGoogleMutationCalls += 1;
        const payload = JSON.parse(String(options?.body));
        return payload.validateOnly ? Response.json({}) : Response.json({ unexpected: true });
      }),
    (error: unknown) => error instanceof AdsProviderError && error.code === 'unknown',
  );
  assert.equal(malformedGoogleMutationCalls, 2, 'malformed success data is not retried');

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
  let definiteGooglePauseCalls = 0;
  await assert.rejects(
    () =>
      pauseGoogleAdsCampaign(GOOGLE_ID, '55', 'access', google, async () => {
        definiteGooglePauseCalls += 1;
        return Response.json({ error: { message: 'campaign not mutable' } }, { status: 400 });
      }),
    (error: unknown) =>
      error instanceof AdsProviderError && error.code === 'provider' && error.httpStatus === 400,
  );
  assert.equal(definiteGooglePauseCalls, 1);
  let ambiguousGooglePauseCalls = 0;
  await assert.rejects(
    () =>
      pauseGoogleAdsCampaign(GOOGLE_ID, '55', 'access', google, async () => {
        ambiguousGooglePauseCalls += 1;
        return Response.json({ error: { message: 'provider unavailable' } }, { status: 503 });
      }),
    (error: unknown) => error instanceof AdsProviderError && error.code === 'unknown',
  );
  assert.equal(ambiguousGooglePauseCalls, 1, 'ambiguous Google pause mutation is never retried');

  const metaExchanges: string[] = [];
  const exchangedMeta = await exchangeMetaAdsCode('meta-code', meta, async (url, options) => {
    const parsed = new URL(requestUrl(url));
    assert.equal(options?.method, 'GET');
    assert.equal(options?.redirect, 'error');
    if (parsed.pathname.endsWith('/permissions')) {
      metaExchanges.push('permissions');
      assert.equal(parsed.searchParams.get('fields'), 'permission,status');
      assert.equal(new Headers(options?.headers).get('authorization'), 'Bearer meta-long');
      return Response.json({
        data: [
          { permission: 'ads_management', status: 'granted' },
          { permission: 'ads_read', status: 'granted' },
        ],
      });
    }
    assert.equal(parsed.searchParams.get('client_secret'), 'meta-secret');
    if (parsed.searchParams.get('grant_type') === 'fb_exchange_token') {
      metaExchanges.push('fb_exchange_token');
      return Response.json({ access_token: 'meta-long', expires_in: 5_184_000 });
    }
    metaExchanges.push('short');
    assert.equal(parsed.searchParams.get('code'), 'meta-code');
    return Response.json({ access_token: 'meta-short', expires_in: 3600 });
  });
  assert.deepEqual(metaExchanges, ['short', 'fb_exchange_token', 'permissions']);
  assert.equal(exchangedMeta.accessToken, 'meta-long');
  assert.ok(Date.parse(exchangedMeta.expiresAt) > Date.now());

  for (const grantedPermissions of [
    [{ permission: 'ads_management', status: 'granted' }],
    [{ permission: 'ads_read', status: 'granted' }],
    [
      { permission: 'ads_management', status: 'granted' },
      { permission: 'ads_read', status: 'declined' },
    ],
  ]) {
    let permissionCalls = 0;
    await assert.rejects(
      () =>
        exchangeMetaAdsCode('partial-grant-code', meta, async (url) => {
          const parsed = new URL(requestUrl(url));
          if (parsed.pathname.endsWith('/permissions')) {
            permissionCalls += 1;
            return Response.json({ data: grantedPermissions });
          }
          if (parsed.searchParams.get('grant_type') === 'fb_exchange_token')
            return Response.json({ access_token: 'meta-long-partial', expires_in: 3600 });
          return Response.json({ access_token: 'meta-short-partial', expires_in: 3600 });
        }),
      (error: unknown) => error instanceof AdsProviderError && error.code === 'authorization',
    );
    assert.equal(permissionCalls, 1, 'each partial grant is checked before callback persistence');
  }
  await assert.rejects(
    () =>
      exchangeMetaAdsCode('permission-error-code', meta, async (url) => {
        const parsed = new URL(requestUrl(url));
        if (parsed.pathname.endsWith('/permissions'))
          return Response.json(
            { error: { code: 10, message: 'Permissions error' } },
            { status: 400 },
          );
        if (parsed.searchParams.get('grant_type') === 'fb_exchange_token')
          return Response.json({ access_token: 'meta-long-error', expires_in: 3600 });
        return Response.json({ access_token: 'meta-short-error', expires_in: 3600 });
      }),
    (error: unknown) => error instanceof AdsProviderError && error.code === 'authorization',
  );
  const partialPermissionState = createAdsOAuthState('meta_ads', META_ID, OWNER, key);
  let partialPermissionPersistenceCalls = 0;
  const partialPermissionCallback = await completeMetaAdsOAuthCallback(
    {
      rawCookie: partialPermissionState.cookie,
      state: partialPermissionState.state,
      code: 'partial-grant-code',
      userId: OWNER,
      config: meta,
      saveCredential: async () => {
        partialPermissionPersistenceCalls += 1;
        return { data: true, error: null };
      },
    },
    {
      exchangeCode: (code, config) =>
        exchangeMetaAdsCode(code, config, async (url) => {
          const parsed = new URL(requestUrl(url));
          if (parsed.pathname.endsWith('/permissions'))
            return Response.json({ data: [{ permission: 'ads_read', status: 'granted' }] });
          if (parsed.searchParams.get('grant_type') === 'fb_exchange_token')
            return Response.json({ access_token: 'partial-long-token', expires_in: 3600 });
          return Response.json({ access_token: 'partial-short-token', expires_in: 3600 });
        }),
      getAccount: async (accountId) => ({
        id: accountId,
        name: 'Partial Meta',
        currencyCode: 'NGN',
      }),
    },
  );
  assert.equal(partialPermissionCallback, 'failed');
  assert.equal(
    partialPermissionPersistenceCalls,
    0,
    'partial Meta permission grants are not stored',
  );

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

  const metaMutationInput = {
    accountId: META_ID,
    name: 'Meta mutation outcome',
    objective: 'OUTCOME_LEADS',
    specialAdCategory: 'NONE',
    specialAdCategoryCountry: '',
  };
  let definiteMetaMutationCalls = 0;
  await assert.rejects(
    () =>
      createMetaPausedCampaign(metaMutationInput, 'meta-token', async () => {
        definiteMetaMutationCalls += 1;
        return Response.json({ error: { code: 100, message: 'invalid request' } }, { status: 400 });
      }),
    (error: unknown) =>
      error instanceof AdsProviderError && error.code === 'provider' && error.httpStatus === 400,
  );
  assert.equal(definiteMetaMutationCalls, 1, 'definite Meta rejection is not retried');

  let ambiguousMetaMutationCalls = 0;
  await assert.rejects(
    () =>
      createMetaPausedCampaign(metaMutationInput, 'meta-token', async () => {
        ambiguousMetaMutationCalls += 1;
        return Response.json(
          { error: { code: 1, message: 'temporary provider failure' } },
          {
            status: 500,
          },
        );
      }),
    (error: unknown) =>
      error instanceof AdsProviderError && error.code === 'unknown' && error.httpStatus === 500,
  );
  assert.equal(ambiguousMetaMutationCalls, 1, 'ambiguous Meta create is sent exactly once');

  let networkMetaMutationCalls = 0;
  await assert.rejects(
    () =>
      createMetaPausedCampaign(metaMutationInput, 'meta-token', async () => {
        networkMetaMutationCalls += 1;
        throw new Error('simulated lost Meta create response');
      }),
    (error: unknown) => error instanceof AdsProviderError && error.code === 'unknown',
  );
  assert.equal(networkMetaMutationCalls, 1, 'ambiguous Meta network failure is never retried');

  let malformedMetaMutationCalls = 0;
  await assert.rejects(
    () =>
      createMetaPausedCampaign(metaMutationInput, 'meta-token', async () => {
        malformedMetaMutationCalls += 1;
        return Response.json({ success: true });
      }),
    (error: unknown) => error instanceof AdsProviderError && error.code === 'unknown',
  );
  assert.equal(malformedMetaMutationCalls, 1, 'malformed Meta create success is never retried');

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
  let definiteMetaPauseCalls = 0;
  await assert.rejects(
    () =>
      pauseMetaAdsCampaign(META_ID, '73', 'meta-token', async (_url, options) => {
        definiteMetaPauseCalls += 1;
        if (options?.method === 'GET')
          return Response.json({ id: '73', account_id: `act_${META_ID}` });
        return Response.json(
          { error: { code: 100, message: 'invalid status update' } },
          { status: 400 },
        );
      }),
    (error: unknown) =>
      error instanceof AdsProviderError && error.code === 'provider' && error.httpStatus === 400,
  );
  assert.equal(definiteMetaPauseCalls, 2, 'owner lookup followed by one definite Meta update');
  let ambiguousMetaPauseCalls = 0;
  await assert.rejects(
    () =>
      pauseMetaAdsCampaign(META_ID, '73', 'meta-token', async (_url, options) => {
        ambiguousMetaPauseCalls += 1;
        if (options?.method === 'GET')
          return Response.json({ id: '73', account_id: `act_${META_ID}` });
        return Response.json(
          { error: { code: 1, message: 'lost update result' } },
          { status: 500 },
        );
      }),
    (error: unknown) => error instanceof AdsProviderError && error.code === 'unknown',
  );
  assert.equal(ambiguousMetaPauseCalls, 2, 'ambiguous Meta pause update is never retried');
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
    'GrowthOS Ads OAuth callback/state/cookie, permission, mutation outcome and audit checks passed; no live Ads API was called.',
  );
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
