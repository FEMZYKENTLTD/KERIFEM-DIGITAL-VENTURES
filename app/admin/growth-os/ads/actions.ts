'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireOwner } from '@/lib/admin-auth';
import {
  decryptAdsCredential,
  googleAdsConfig,
  metaAdsConfig,
  normalizeGoogleCustomerId,
  normalizeMetaAccountId,
} from '@/lib/growth/ads-oauth';
import {
  AdsProviderError,
  createGooglePausedCampaign,
  createMetaPausedCampaign,
  decimalBudgetToMicros,
  pauseGoogleAdsCampaign,
  pauseMetaAdsCampaign,
  refreshGoogleAdsAccessToken,
} from '@/lib/growth/ads-platforms';
import {
  persistAdsAuditEvent,
  recordAdsMutationFailure,
  runAdsMutationAfterAudit,
} from '@/lib/growth/ads-audit';

const googleCampaignName = z.string().trim().min(2).max(128);
const metaCampaignName = z.string().trim().min(2).max(120);
const googleDailyBudget = z
  .string()
  .trim()
  .max(16)
  .regex(/^(?:[1-9]\d{0,6})(?:\.\d{1,2})?$/);
const euPolitical = z.enum(['yes', 'no']);
const metaObjective = z.enum([
  'OUTCOME_AWARENESS',
  'OUTCOME_TRAFFIC',
  'OUTCOME_ENGAGEMENT',
  'OUTCOME_LEADS',
  'OUTCOME_APP_PROMOTION',
  'OUTCOME_SALES',
]);
const specialAdCategory = z.enum([
  'NONE',
  'HOUSING',
  'EMPLOYMENT',
  'FINANCIAL_PRODUCTS_SERVICES',
  'ISSUES_ELECTIONS_POLITICS',
]);
const metaCampaignForm = z
  .object({
    name: metaCampaignName,
    objective: metaObjective,
    special_ad_category: specialAdCategory,
    special_ad_category_country: z.string().trim().max(2).optional(),
  })
  .refine(
    (value) =>
      value.special_ad_category === 'NONE' ||
      /^[A-Za-z]{2}$/.test(value.special_ad_category_country ?? ''),
    { path: ['special_ad_category_country'], message: 'Choose a two-letter country code.' },
  );

type Provider = 'google_ads' | 'meta_ads';
type Database = Awaited<ReturnType<typeof requireOwner>>;

type StoredCredential = {
  accountId: string;
  credential: string;
  expiresAt: string | null;
};

function connectionRow(data: unknown) {
  if (Array.isArray(data)) return (data[0] as Record<string, unknown> | undefined) ?? null;
  return data && typeof data === 'object' ? (data as Record<string, unknown>) : null;
}

function futureCredential(value: string | null) {
  if (!value) return false;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && timestamp > Date.now() + 60_000;
}

async function credentialFor(
  db: Database,
  provider: Provider,
  encryptionKey: Buffer,
): Promise<StoredCredential | null> {
  const { data, error } = await db.rpc('growth_ads_credential', { p_provider: provider });
  const row = connectionRow(data);
  if (error || !row || row.provider !== provider) return null;
  const encrypted = typeof row.encrypted_credential === 'string' ? row.encrypted_credential : '';
  const rawAccountId = typeof row.account_id === 'string' ? row.account_id : '';
  const accountId =
    provider === 'google_ads'
      ? normalizeGoogleCustomerId(rawAccountId)
      : normalizeMetaAccountId(rawAccountId);
  if (!encrypted || !accountId) return null;
  return {
    accountId,
    credential: decryptAdsCredential(provider, encrypted, encryptionKey),
    expiresAt: typeof row.credential_expires_at === 'string' ? row.credential_expires_at : null,
  };
}

async function logAdEvent(
  db: Database,
  provider: Provider,
  action: string,
  campaignId: string | null,
) {
  return persistAdsAuditEvent(async () => {
    const { data, error } = await db.rpc('growth_ads_record_event', {
      p_provider: provider,
      p_action: action,
      p_campaign_id: campaignId,
    });
    return !error && data === true;
  });
}

const noticePath = (provider: 'google' | 'meta', notice: string) =>
  `/admin/growth-os/ads?${provider}=${notice}`;

function failureNotice(error: unknown, externalMutationStarted = true) {
  if (error instanceof AdsProviderError && error.code === 'preflight') return 'validation-failed';
  if (error instanceof AdsProviderError && error.code === 'preflight-network')
    return 'provider-unavailable';
  if (error instanceof AdsProviderError && error.code === 'unknown') return 'unknown';
  if (error instanceof AdsProviderError && error.code === 'network')
    return externalMutationStarted ? 'unknown' : 'provider-unavailable';
  if (error instanceof AdsProviderError && error.code === 'authorization') return 'reauthorize';
  return 'provider-failed';
}

async function recordFailedAttempt(
  db: Database,
  provider: Provider,
  campaignId: string | null,
  error: unknown,
  externalActionStarted = true,
) {
  await recordAdsMutationFailure(
    (action) => logAdEvent(db, provider, action, campaignId),
    error,
    externalActionStarted,
  );
}

export async function createGoogleCampaign(fields: FormData) {
  const db = await requireOwner();
  if (fields.get('confirm') !== 'CREATE PAUSED') redirect(noticePath('google', 'confirm-required'));
  const config = googleAdsConfig();
  if (!config) redirect(noticePath('google', 'disabled'));
  const parsed = z
    .object({
      name: googleCampaignName,
      daily_budget: googleDailyBudget,
      eu_political: euPolitical,
    })
    .safeParse(Object.fromEntries(fields));
  if (!parsed.success) redirect(noticePath('google', 'invalid'));
  const dailyBudgetMicros = decimalBudgetToMicros(parsed.data.daily_budget);
  if (!dailyBudgetMicros) redirect(noticePath('google', 'invalid'));

  let stored: StoredCredential | null;
  try {
    stored = await credentialFor(db, 'google_ads', config.encryptionKey);
  } catch {
    redirect(noticePath('google', 'credential-error'));
  }
  if (!stored) redirect(noticePath('google', 'not-connected'));
  let externalMutationStarted = false;
  let requestAudited = true;
  let campaign: { id: string; resourceName: string } | null = null;
  try {
    const attempt = await runAdsMutationAfterAudit(
      () => logAdEvent(db, 'google_ads', 'campaign_create_requested', null),
      async () => {
        const accessToken = await refreshGoogleAdsAccessToken(stored.credential, config);
        externalMutationStarted = true;
        return createGooglePausedCampaign(
          {
            customerId: stored.accountId,
            name: parsed.data.name,
            dailyBudgetMicros,
            containsEuPoliticalAdvertising: parsed.data.eu_political === 'yes',
          },
          accessToken,
          config,
        );
      },
    );
    if (!attempt.started) requestAudited = false;
    else campaign = attempt.value;
  } catch (error) {
    await recordFailedAttempt(db, 'google_ads', null, error, externalMutationStarted);
    redirect(noticePath('google', failureNotice(error, externalMutationStarted)));
  }
  if (!requestAudited || !campaign) redirect(noticePath('google', 'audit-unavailable'));
  const audited = await logAdEvent(db, 'google_ads', 'campaign_created_paused', campaign.id);
  revalidatePath('/admin/growth-os/ads');
  redirect(noticePath('google', audited ? 'created' : 'created-audit-warning'));
}

export async function createMetaCampaign(fields: FormData) {
  const db = await requireOwner();
  if (fields.get('confirm') !== 'CREATE PAUSED') redirect(noticePath('meta', 'confirm-required'));
  const config = metaAdsConfig();
  if (!config) redirect(noticePath('meta', 'disabled'));
  const parsed = metaCampaignForm.safeParse(Object.fromEntries(fields));
  if (!parsed.success) redirect(noticePath('meta', 'invalid'));

  let stored: StoredCredential | null;
  try {
    stored = await credentialFor(db, 'meta_ads', config.encryptionKey);
  } catch {
    redirect(noticePath('meta', 'credential-error'));
  }
  if (!stored) redirect(noticePath('meta', 'not-connected'));
  if (!futureCredential(stored.expiresAt)) redirect(noticePath('meta', 'reauthorize'));
  let externalMutationStarted = false;
  let requestAudited = true;
  let campaignId: string | null = null;
  try {
    const attempt = await runAdsMutationAfterAudit(
      () => logAdEvent(db, 'meta_ads', 'campaign_create_requested', null),
      () => {
        externalMutationStarted = true;
        return createMetaPausedCampaign(
          {
            accountId: stored.accountId,
            name: parsed.data.name,
            objective: parsed.data.objective,
            specialAdCategory: parsed.data.special_ad_category,
            specialAdCategoryCountry: parsed.data.special_ad_category_country?.toUpperCase() ?? '',
          },
          stored.credential,
        );
      },
    );
    if (!attempt.started) requestAudited = false;
    else campaignId = attempt.value;
  } catch (error) {
    await recordFailedAttempt(db, 'meta_ads', null, error, externalMutationStarted);
    redirect(noticePath('meta', failureNotice(error, externalMutationStarted)));
  }
  if (!requestAudited || !campaignId) redirect(noticePath('meta', 'audit-unavailable'));
  const audited = await logAdEvent(db, 'meta_ads', 'campaign_created_paused', campaignId);
  revalidatePath('/admin/growth-os/ads');
  redirect(noticePath('meta', audited ? 'created' : 'created-audit-warning'));
}

export async function pauseGoogleCampaign(campaignId: string, fields: FormData) {
  const db = await requireOwner();
  if (fields.get('confirm') !== 'PAUSE CAMPAIGN')
    redirect(noticePath('google', 'confirm-required'));
  if (!/^\d{1,40}$/.test(campaignId)) redirect(noticePath('google', 'invalid'));
  const config = googleAdsConfig();
  if (!config) redirect(noticePath('google', 'disabled'));
  let stored: StoredCredential | null;
  try {
    stored = await credentialFor(db, 'google_ads', config.encryptionKey);
  } catch {
    redirect(noticePath('google', 'credential-error'));
  }
  if (!stored) redirect(noticePath('google', 'not-connected'));
  let externalMutationStarted = false;
  let requestAudited = true;
  try {
    const attempt = await runAdsMutationAfterAudit(
      () => logAdEvent(db, 'google_ads', 'campaign_pause_requested', campaignId),
      async () => {
        const accessToken = await refreshGoogleAdsAccessToken(stored.credential, config);
        externalMutationStarted = true;
        await pauseGoogleAdsCampaign(stored.accountId, campaignId, accessToken, config);
      },
    );
    if (!attempt.started) requestAudited = false;
  } catch (error) {
    await recordFailedAttempt(db, 'google_ads', campaignId, error, externalMutationStarted);
    redirect(noticePath('google', failureNotice(error, externalMutationStarted)));
  }
  if (!requestAudited) redirect(noticePath('google', 'audit-unavailable'));
  const audited = await logAdEvent(db, 'google_ads', 'campaign_paused', campaignId);
  revalidatePath('/admin/growth-os/ads');
  redirect(noticePath('google', audited ? 'paused' : 'paused-audit-warning'));
}

export async function pauseMetaCampaign(campaignId: string, fields: FormData) {
  const db = await requireOwner();
  if (fields.get('confirm') !== 'PAUSE CAMPAIGN') redirect(noticePath('meta', 'confirm-required'));
  if (!/^\d{1,40}$/.test(campaignId)) redirect(noticePath('meta', 'invalid'));
  const config = metaAdsConfig();
  if (!config) redirect(noticePath('meta', 'disabled'));
  let stored: StoredCredential | null;
  try {
    stored = await credentialFor(db, 'meta_ads', config.encryptionKey);
  } catch {
    redirect(noticePath('meta', 'credential-error'));
  }
  if (!stored) redirect(noticePath('meta', 'not-connected'));
  if (!futureCredential(stored.expiresAt)) redirect(noticePath('meta', 'reauthorize'));
  let externalMutationStarted = false;
  let requestAudited = true;
  try {
    const attempt = await runAdsMutationAfterAudit(
      () => logAdEvent(db, 'meta_ads', 'campaign_pause_requested', campaignId),
      async () => {
        externalMutationStarted = true;
        await pauseMetaAdsCampaign(stored.accountId, campaignId, stored.credential);
      },
    );
    if (!attempt.started) requestAudited = false;
  } catch (error) {
    await recordFailedAttempt(db, 'meta_ads', campaignId, error, externalMutationStarted);
    redirect(noticePath('meta', failureNotice(error, externalMutationStarted)));
  }
  if (!requestAudited) redirect(noticePath('meta', 'audit-unavailable'));
  const audited = await logAdEvent(db, 'meta_ads', 'campaign_paused', campaignId);
  revalidatePath('/admin/growth-os/ads');
  redirect(noticePath('meta', audited ? 'paused' : 'paused-audit-warning'));
}

async function disconnectAds(provider: Provider, fields: FormData) {
  const db = await requireOwner();
  const prefix = provider === 'google_ads' ? 'GOOGLE' : 'META';
  const queryProvider = provider === 'google_ads' ? 'google' : 'meta';
  if (fields.get('confirm') !== `DISCONNECT ${prefix}`)
    redirect(noticePath(queryProvider, 'confirm-required'));
  let removed = false;
  try {
    const { data, error } = await db.rpc('growth_ads_disconnect', { p_provider: provider });
    removed = !error && data === true;
  } catch {
    removed = false;
  }
  if (!removed) redirect(noticePath(queryProvider, 'disconnect-failed'));
  revalidatePath('/admin/growth-os/ads');
  redirect(noticePath(queryProvider, 'disconnected'));
}

export async function disconnectGoogleAds(fields: FormData) {
  await disconnectAds('google_ads', fields);
}

export async function disconnectMetaAds(fields: FormData) {
  await disconnectAds('meta_ads', fields);
}
