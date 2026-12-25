import { NextRequest } from 'next/server';
import { requireOwner } from '@/lib/admin-auth';
import { metaAdsConfig } from '@/lib/growth/ads-oauth';
import {
  completeMetaAdsOAuthCallback,
  finishAdsOAuthCallback,
} from '@/lib/growth/ads-oauth-callback';

export async function GET(request: NextRequest) {
  const db = await requireOwner();
  const config = metaAdsConfig();
  if (!config)
    return new Response('Meta Ads OAuth is disabled or not configured.', {
      status: 503,
      headers: { 'Cache-Control': 'no-store' },
    });

  try {
    const rawCookie = request.cookies.get('__Host-growthos-ads-meta-oauth')?.value;
    const state = request.nextUrl.searchParams.get('state') ?? '';
    const code = request.nextUrl.searchParams.get('code') ?? '';
    const {
      data: { user },
    } = await db.auth.getUser();
    const status = await completeMetaAdsOAuthCallback({
      rawCookie,
      state,
      code,
      userId: user?.id,
      config,
      saveCredential: (credential) =>
        db.rpc('growth_ads_connect', {
          p_provider: credential.provider,
          p_account_id: credential.accountId,
          p_account_name: credential.accountName,
          p_currency_code: credential.currencyCode,
          p_encrypted_credential: credential.encryptedCredential,
          p_expires_at: credential.expiresAt,
        }),
    });
    return finishAdsOAuthCallback('meta_ads', status, config.redirectUri);
  } catch {
    return finishAdsOAuthCallback('meta_ads', 'failed', config.redirectUri);
  }
}
