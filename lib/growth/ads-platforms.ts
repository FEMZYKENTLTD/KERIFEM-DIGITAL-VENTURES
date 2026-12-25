import 'server-only';
import { z } from 'zod';
import {
  type GoogleAdsOAuthConfig,
  type MetaAdsOAuthConfig,
  normalizeGoogleCustomerId,
  normalizeMetaAccountId,
} from './ads-oauth';

export type AdsCampaign = {
  id: string;
  name: string;
  status: string;
  objective: string | null;
  channel: string | null;
};

export type AdsAccount = {
  id: string;
  name: string;
  currencyCode: string;
};

export type AdsProviderErrorCode =
  | 'authorization'
  | 'network'
  | 'not-found'
  | 'preflight'
  | 'preflight-network'
  | 'provider'
  | 'response'
  | 'unknown';

export class AdsProviderError extends Error {
  constructor(
    readonly code: AdsProviderErrorCode,
    readonly httpStatus?: number,
  ) {
    super(code);
    this.name = 'AdsProviderError';
  }
}

const GOOGLE_ADS_API = 'https://googleads.googleapis.com/v26';
const MAX_GOOGLE_DAILY_BUDGET_MICROS = 1_000_000_000_000n;
const META_GRAPH_API = 'https://graph.facebook.com/v27.0';
const META_REQUIRED_ADS_PERMISSIONS = ['ads_management', 'ads_read'] as const;
const fetchJsonSchema = z.record(z.string(), z.unknown());
const tokenResult = z.object({
  access_token: z.string().min(1).max(8192),
  expires_in: z.coerce.number().int().positive().optional(),
});
const googleCodeResult = z.object({
  access_token: z.string().min(1).max(8192),
  refresh_token: z.string().min(1).max(8192),
  expires_in: z.coerce.number().int().positive(),
  scope: z.string().max(4096),
});

export type GoogleAdsCodeExchange = {
  accessToken: string;
  refreshToken: string;
};

export type MetaAdsCodeExchange = {
  accessToken: string;
  expiresAt: string;
};

type Fetcher = typeof fetch;

type GoogleAccountRow = {
  customer?: {
    id?: string | number;
    descriptiveName?: string;
    currencyCode?: string;
  };
};

type GoogleCampaignRow = {
  campaign?: {
    id?: string | number;
    name?: string;
    status?: string;
    advertisingChannelType?: string;
  };
};

function flattenGoogleRows<T>(body: unknown): T[] {
  const chunks = Array.isArray(body) ? body : [body];
  const rows: T[] = [];
  for (const chunk of chunks) {
    if (
      !chunk ||
      typeof chunk !== 'object' ||
      !Array.isArray((chunk as { results?: unknown }).results)
    )
      continue;
    rows.push(...((chunk as { results: T[] }).results ?? []));
  }
  return rows;
}

function googleHeaders(accessToken: string, config: GoogleAdsOAuthConfig) {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${accessToken}`,
    'Content-Type': 'application/json',
  };
  if (config.developerToken) headers['developer-token'] = config.developerToken;
  if (config.loginCustomerId) headers['login-customer-id'] = config.loginCustomerId;
  return headers;
}

async function requestGoogle(
  url: string,
  accessToken: string,
  config: GoogleAdsOAuthConfig,
  init: RequestInit,
  request: Fetcher,
) {
  let response: Response;
  try {
    response = await request(url, {
      ...init,
      headers: {
        ...googleHeaders(accessToken, config),
        ...(init.headers as Record<string, string>),
      },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new AdsProviderError('network');
  }
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new AdsProviderError('response');
  }
  if (!response.ok) {
    if (response.status === 401 || response.status === 403)
      throw new AdsProviderError('authorization', response.status);
    if (response.status === 404) throw new AdsProviderError('not-found', response.status);
    throw new AdsProviderError('provider', response.status);
  }
  return body;
}

async function requestMeta(url: string, accessToken: string, init: RequestInit, request: Fetcher) {
  let response: Response;
  try {
    response = await request(url, {
      ...init,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        ...(init.headers as Record<string, string>),
      },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new AdsProviderError('network');
  }
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new AdsProviderError('response');
  }
  if (!response.ok) {
    const parsed = fetchJsonSchema.safeParse(body);
    const error = parsed.success ? parsed.data.error : null;
    const graphCode =
      error && typeof error === 'object' && 'code' in error
        ? Number((error as { code?: unknown }).code)
        : null;
    if (
      response.status === 401 ||
      response.status === 403 ||
      graphCode === 10 ||
      graphCode === 190 ||
      graphCode === 200
    )
      throw new AdsProviderError('authorization', response.status);
    if (response.status === 404) throw new AdsProviderError('not-found', response.status);
    throw new AdsProviderError('provider', response.status);
  }
  return body;
}

function ambiguousMutationOutcome(error: unknown) {
  if (
    error instanceof AdsProviderError &&
    (error.code === 'network' ||
      error.code === 'response' ||
      (error.code === 'provider' && (error.httpStatus ?? 0) >= 500))
  )
    return new AdsProviderError('unknown', error.httpStatus);
  return error;
}

async function mutateOnce<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    throw ambiguousMutationOutcome(error);
  }
}

export async function exchangeGoogleAdsCode(
  code: string,
  verifier: string,
  config: GoogleAdsOAuthConfig,
  request: Fetcher = fetch,
): Promise<GoogleAdsCodeExchange> {
  if (!code || code.length > 4096 || !/^[A-Za-z0-9_-]{43}$/.test(verifier))
    throw new AdsProviderError('response');
  let response: Response;
  try {
    response = await request('https://oauth2.googleapis.com/token', {
      method: 'POST',
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: config.clientId,
        client_secret: config.clientSecret,
        redirect_uri: config.redirectUri,
        grant_type: 'authorization_code',
        code_verifier: verifier,
      }),
    });
  } catch {
    throw new AdsProviderError('network');
  }
  if (!response.ok) throw new AdsProviderError('authorization');
  let raw: unknown;
  try {
    raw = await response.json();
  } catch {
    throw new AdsProviderError('response');
  }
  const parsed = googleCodeResult.safeParse(raw);
  if (
    !parsed.success ||
    !parsed.data.scope.split(/\s+/).includes('https://www.googleapis.com/auth/adwords')
  )
    throw new AdsProviderError('authorization');
  return { accessToken: parsed.data.access_token, refreshToken: parsed.data.refresh_token };
}

export async function refreshGoogleAdsAccessToken(
  refreshToken: string,
  config: GoogleAdsOAuthConfig,
  request: Fetcher = fetch,
) {
  let response: Response;
  try {
    response = await request('https://oauth2.googleapis.com/token', {
      method: 'POST',
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        refresh_token: refreshToken,
        grant_type: 'refresh_token',
      }),
    });
  } catch {
    throw new AdsProviderError('network');
  }
  if (!response.ok) throw new AdsProviderError('authorization');
  let raw: unknown;
  try {
    raw = await response.json();
  } catch {
    throw new AdsProviderError('response');
  }
  const parsed = tokenResult.safeParse(raw);
  if (!parsed.success) throw new AdsProviderError('response');
  return parsed.data.access_token;
}

export async function getGoogleAdsAccount(
  customerId: string,
  accessToken: string,
  config: GoogleAdsOAuthConfig,
  request: Fetcher = fetch,
): Promise<AdsAccount> {
  const normalized = normalizeGoogleCustomerId(customerId);
  if (!normalized) throw new AdsProviderError('not-found');
  const body = await requestGoogle(
    `${GOOGLE_ADS_API}/customers/${normalized}/googleAds:searchStream`,
    accessToken,
    config,
    {
      method: 'POST',
      body: JSON.stringify({
        query:
          'SELECT customer.id, customer.descriptive_name, customer.currency_code FROM customer LIMIT 1',
      }),
    },
    request,
  );
  const row = flattenGoogleRows<GoogleAccountRow>(body).find((item) => item.customer);
  const customer = row?.customer;
  if (!customer?.id || String(customer.id) !== normalized) throw new AdsProviderError('not-found');
  const currencyCode = String(customer.currencyCode ?? '').toUpperCase();
  return {
    id: normalized,
    name: String(customer.descriptiveName ?? `Google Ads ${normalized}`).slice(0, 200),
    currencyCode: /^[A-Z]{3}$/.test(currencyCode) ? currencyCode : '',
  };
}

export async function listGoogleAdsCampaigns(
  customerId: string,
  accessToken: string,
  config: GoogleAdsOAuthConfig,
  request: Fetcher = fetch,
): Promise<AdsCampaign[]> {
  const normalized = normalizeGoogleCustomerId(customerId);
  if (!normalized) throw new AdsProviderError('not-found');
  const body = await requestGoogle(
    `${GOOGLE_ADS_API}/customers/${normalized}/googleAds:searchStream`,
    accessToken,
    config,
    {
      method: 'POST',
      body: JSON.stringify({
        query:
          'SELECT campaign.id, campaign.name, campaign.status, campaign.advertising_channel_type FROM campaign WHERE campaign.status != REMOVED ORDER BY campaign.id DESC LIMIT 100',
      }),
    },
    request,
  );
  return flattenGoogleRows<GoogleCampaignRow>(body).flatMap(({ campaign }) => {
    const id = String(campaign?.id ?? '');
    if (!/^\d+$/.test(id)) return [];
    return [
      {
        id,
        name: String(campaign?.name ?? 'Unnamed campaign').slice(0, 256),
        status: String(campaign?.status ?? 'UNKNOWN'),
        objective: null,
        channel: String(campaign?.advertisingChannelType ?? '') || null,
      } satisfies AdsCampaign,
    ];
  });
}

export function decimalBudgetToMicros(value: string) {
  if (!/^(?:[1-9]\d{0,6})(?:\.\d{1,2})?$/.test(value)) return null;
  const [whole, fraction = ''] = value.split('.');
  const micros = BigInt(whole) * 1_000_000n + BigInt((fraction + '000000').slice(0, 6));
  return micros > 0n && micros <= MAX_GOOGLE_DAILY_BUDGET_MICROS ? micros.toString() : null;
}

export async function createGooglePausedCampaign(
  input: {
    customerId: string;
    name: string;
    dailyBudgetMicros: string;
    containsEuPoliticalAdvertising: boolean;
  },
  accessToken: string,
  config: GoogleAdsOAuthConfig,
  request: Fetcher = fetch,
): Promise<{ id: string; resourceName: string }> {
  const customerId = normalizeGoogleCustomerId(input.customerId);
  const micros = /^\d{1,13}$/.test(input.dailyBudgetMicros) ? input.dailyBudgetMicros : null;
  const name = input.name.trim();
  if (
    !customerId ||
    !micros ||
    BigInt(micros) <= 0n ||
    BigInt(micros) > MAX_GOOGLE_DAILY_BUDGET_MICROS ||
    name.length < 2 ||
    name.length > 128
  )
    throw new AdsProviderError('response');
  const stamp = new Date()
    .toISOString()
    .replace(/[^0-9]/g, '')
    .slice(0, 14);
  const budgetResourceName = `customers/${customerId}/campaignBudgets/-1`;
  const operations = [
    {
      campaignBudgetOperation: {
        create: {
          resourceName: budgetResourceName,
          name: `${name} Budget ${stamp}`.slice(0, 128),
          deliveryMethod: 'STANDARD',
          amountMicros: micros,
          explicitlyShared: false,
        },
      },
    },
    {
      campaignOperation: {
        create: {
          resourceName: `customers/${customerId}/campaigns/-2`,
          name,
          status: 'PAUSED',
          advertisingChannelType: 'SEARCH',
          campaignBudget: budgetResourceName,
          containsEuPoliticalAdvertising: input.containsEuPoliticalAdvertising
            ? 'CONTAINS_EU_POLITICAL_ADVERTISING'
            : 'DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING',
          networkSettings: {
            targetGoogleSearch: true,
            targetSearchNetwork: false,
            targetContentNetwork: false,
            targetPartnerSearchNetwork: false,
          },
          manualCpc: {},
        },
      },
    },
  ];
  const endpoint = `${GOOGLE_ADS_API}/customers/${customerId}/googleAds:mutate`;
  try {
    await requestGoogle(
      endpoint,
      accessToken,
      config,
      {
        method: 'POST',
        body: JSON.stringify({ mutateOperations: operations, validateOnly: true }),
      },
      request,
    );
  } catch (error) {
    if (error instanceof AdsProviderError && error.code === 'authorization') throw error;
    if (error instanceof AdsProviderError && error.code === 'network') {
      // A validateOnly transport failure cannot have created a campaign. Keep it
      // distinct from a timeout on the subsequent real mutate request.
      throw new AdsProviderError('preflight-network');
    }
    if (
      error instanceof AdsProviderError &&
      error.code === 'provider' &&
      (error.httpStatus === 400 || error.httpStatus === 422)
    ) {
      throw new AdsProviderError('preflight');
    }
    throw error;
  }
  const created = await mutateOnce(() =>
    requestGoogle(
      endpoint,
      accessToken,
      config,
      { method: 'POST', body: JSON.stringify({ mutateOperations: operations }) },
      request,
    ),
  );
  const parsed = fetchJsonSchema.safeParse(created);
  const results = parsed.success ? parsed.data.mutateOperationResponses : null;
  const resultArray = Array.isArray(results) ? results : [];
  const campaignResult = resultArray.find((item) => {
    if (!item || typeof item !== 'object') return false;
    const operation = (item as { campaignResult?: { resourceName?: unknown } }).campaignResult;
    return typeof operation?.resourceName === 'string';
  }) as { campaignResult?: { resourceName?: string } } | undefined;
  const resourceName = campaignResult?.campaignResult?.resourceName ?? '';
  const id = /\/campaigns\/(\d+)$/.exec(resourceName)?.[1];
  if (!id || !resourceName.startsWith(`customers/${customerId}/campaigns/`))
    throw new AdsProviderError('unknown');
  return { id, resourceName };
}

export async function pauseGoogleAdsCampaign(
  customerId: string,
  campaignId: string,
  accessToken: string,
  config: GoogleAdsOAuthConfig,
  request: Fetcher = fetch,
) {
  const customer = normalizeGoogleCustomerId(customerId);
  if (!customer || !/^\d+$/.test(campaignId)) throw new AdsProviderError('not-found');
  await mutateOnce(() =>
    requestGoogle(
      `${GOOGLE_ADS_API}/customers/${customer}/campaigns:mutate`,
      accessToken,
      config,
      {
        method: 'POST',
        body: JSON.stringify({
          operations: [
            {
              update: {
                resourceName: `customers/${customer}/campaigns/${campaignId}`,
                status: 'PAUSED',
              },
              updateMask: 'status',
            },
          ],
        }),
      },
      request,
    ),
  );
}

export async function exchangeMetaAdsCode(
  code: string,
  config: MetaAdsOAuthConfig,
  request: Fetcher = fetch,
): Promise<MetaAdsCodeExchange> {
  if (!code || code.length > 4096) throw new AdsProviderError('response');
  const shortLivedUrl = new URL(`${META_GRAPH_API}/oauth/access_token`);
  shortLivedUrl.search = new URLSearchParams({
    client_id: config.appId,
    client_secret: config.appSecret,
    redirect_uri: config.redirectUri,
    code,
  }).toString();
  let shortResponse: Response;
  try {
    shortResponse = await request(shortLivedUrl, {
      method: 'GET',
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new AdsProviderError('network');
  }
  if (!shortResponse.ok) throw new AdsProviderError('authorization');
  let shortRaw: unknown;
  try {
    shortRaw = await shortResponse.json();
  } catch {
    throw new AdsProviderError('response');
  }
  const shortToken = tokenResult.safeParse(shortRaw);
  if (!shortToken.success) throw new AdsProviderError('authorization');

  const longLivedUrl = new URL(`${META_GRAPH_API}/oauth/access_token`);
  longLivedUrl.search = new URLSearchParams({
    grant_type: 'fb_exchange_token',
    client_id: config.appId,
    client_secret: config.appSecret,
    fb_exchange_token: shortToken.data.access_token,
  }).toString();
  let longResponse: Response;
  try {
    longResponse = await request(longLivedUrl, {
      method: 'GET',
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new AdsProviderError('network');
  }
  if (!longResponse.ok) throw new AdsProviderError('authorization');
  let longRaw: unknown;
  try {
    longRaw = await longResponse.json();
  } catch {
    throw new AdsProviderError('response');
  }
  const longToken = tokenResult.safeParse(longRaw);
  if (!longToken.success || !longToken.data.expires_in) throw new AdsProviderError('authorization');

  const permissionsUrl = new URL(`${META_GRAPH_API}/me/permissions`);
  permissionsUrl.searchParams.set('fields', 'permission,status');
  const permissionsBody = await requestMeta(
    permissionsUrl.toString(),
    longToken.data.access_token,
    { method: 'GET' },
    request,
  );
  const parsedPermissions = fetchJsonSchema.safeParse(permissionsBody);
  const rows = parsedPermissions.success ? parsedPermissions.data.data : null;
  const granted = new Set(
    Array.isArray(rows)
      ? rows.flatMap((item) => {
          const row = fetchJsonSchema.safeParse(item);
          return row.success &&
            typeof row.data.permission === 'string' &&
            row.data.status === 'granted'
            ? [row.data.permission]
            : [];
        })
      : [],
  );
  if (!META_REQUIRED_ADS_PERMISSIONS.every((permission) => granted.has(permission)))
    throw new AdsProviderError('authorization');

  return {
    accessToken: longToken.data.access_token,
    expiresAt: new Date(Date.now() + longToken.data.expires_in * 1000).toISOString(),
  };
}

function metaAccountIdFromResult(value: unknown) {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  return normalizeMetaAccountId(String(value));
}

export async function getMetaAdsAccount(
  accountId: string,
  accessToken: string,
  request: Fetcher = fetch,
): Promise<AdsAccount> {
  const id = normalizeMetaAccountId(accountId);
  if (!id) throw new AdsProviderError('not-found');
  const url = new URL(`${META_GRAPH_API}/act_${id}`);
  url.searchParams.set('fields', 'id,name,currency,account_status');
  const body = await requestMeta(url.toString(), accessToken, { method: 'GET' }, request);
  const parsed = fetchJsonSchema.safeParse(body);
  const result = parsed.success ? parsed.data : null;
  if (!result || metaAccountIdFromResult(result.id) !== id) throw new AdsProviderError('not-found');
  const currency = String(result.currency ?? '').toUpperCase();
  return {
    id,
    name: String(result.name ?? `Meta Ads ${id}`).slice(0, 200),
    currencyCode: /^[A-Z]{3}$/.test(currency) ? currency : '',
  };
}

export async function listMetaAdsCampaigns(
  accountId: string,
  accessToken: string,
  request: Fetcher = fetch,
): Promise<AdsCampaign[]> {
  const id = normalizeMetaAccountId(accountId);
  if (!id) throw new AdsProviderError('not-found');
  const url = new URL(`${META_GRAPH_API}/act_${id}/campaigns`);
  url.search = new URLSearchParams({
    fields: 'id,name,status,objective,effective_status',
    limit: '100',
  }).toString();
  const body = await requestMeta(url.toString(), accessToken, { method: 'GET' }, request);
  const parsed = fetchJsonSchema.safeParse(body);
  const data = parsed.success ? parsed.data.data : null;
  if (!Array.isArray(data)) throw new AdsProviderError('response');
  return data.flatMap((item) => {
    const row = fetchJsonSchema.safeParse(item);
    if (!row.success || typeof row.data.id !== 'string' || !/^\d+$/.test(row.data.id)) return [];
    return [
      {
        id: row.data.id,
        name: String(row.data.name ?? 'Unnamed campaign').slice(0, 256),
        status: String(row.data.status ?? row.data.effective_status ?? 'UNKNOWN'),
        objective: typeof row.data.objective === 'string' ? row.data.objective : null,
        channel: null,
      } satisfies AdsCampaign,
    ];
  });
}

export async function createMetaPausedCampaign(
  input: {
    accountId: string;
    name: string;
    objective: string;
    specialAdCategory: string;
    specialAdCategoryCountry: string;
  },
  accessToken: string,
  request: Fetcher = fetch,
): Promise<string> {
  const accountId = normalizeMetaAccountId(input.accountId);
  const name = input.name.trim();
  const specialAdCategoryCountry = input.specialAdCategoryCountry.trim().toUpperCase();
  const allowedObjectives = [
    'OUTCOME_AWARENESS',
    'OUTCOME_TRAFFIC',
    'OUTCOME_ENGAGEMENT',
    'OUTCOME_LEADS',
    'OUTCOME_APP_PROMOTION',
    'OUTCOME_SALES',
  ];
  const allowedCategories = [
    'NONE',
    'HOUSING',
    'EMPLOYMENT',
    'FINANCIAL_PRODUCTS_SERVICES',
    'ISSUES_ELECTIONS_POLITICS',
  ];
  if (
    !accountId ||
    name.length < 2 ||
    name.length > 120 ||
    !allowedObjectives.includes(input.objective) ||
    !allowedCategories.includes(input.specialAdCategory) ||
    (input.specialAdCategory !== 'NONE' && !/^[A-Z]{2}$/.test(specialAdCategoryCountry))
  )
    throw new AdsProviderError('response');
  const url = new URL(`${META_GRAPH_API}/act_${accountId}/campaigns`);
  const body = new URLSearchParams({
    name,
    objective: input.objective,
    status: 'PAUSED',
    special_ad_categories:
      input.specialAdCategory === 'NONE' ? '[]' : JSON.stringify([input.specialAdCategory]),
  });
  if (input.specialAdCategory !== 'NONE') {
    body.set('special_ad_category_country', JSON.stringify([specialAdCategoryCountry]));
  }
  const result = await mutateOnce(() =>
    requestMeta(
      url.toString(),
      accessToken,
      { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body },
      request,
    ),
  );
  const parsed = fetchJsonSchema.safeParse(result);
  const id = parsed.success ? parsed.data.id : null;
  if (typeof id !== 'string' || !/^\d+$/.test(id)) throw new AdsProviderError('unknown');
  return id;
}

export async function pauseMetaAdsCampaign(
  accountId: string,
  campaignId: string,
  accessToken: string,
  request: Fetcher = fetch,
) {
  const normalizedAccountId = normalizeMetaAccountId(accountId);
  if (!normalizedAccountId || !/^\d+$/.test(campaignId)) throw new AdsProviderError('not-found');
  const lookup = new URL(`${META_GRAPH_API}/${campaignId}`);
  lookup.searchParams.set('fields', 'id,account_id');
  const owner = await requestMeta(lookup.toString(), accessToken, { method: 'GET' }, request);
  const parsedOwner = fetchJsonSchema.safeParse(owner);
  if (
    !parsedOwner.success ||
    metaAccountIdFromResult(parsedOwner.data.account_id) !== normalizedAccountId
  )
    throw new AdsProviderError('not-found');
  const update = new URL(`${META_GRAPH_API}/${campaignId}`);
  const body = new URLSearchParams({ status: 'PAUSED' });
  const result = await mutateOnce(() =>
    requestMeta(
      update.toString(),
      accessToken,
      { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body },
      request,
    ),
  );
  const parsedResult = fetchJsonSchema.safeParse(result);
  if (!parsedResult.success || parsedResult.data.success !== true)
    throw new AdsProviderError('unknown');
}
