import { NextRequest } from 'next/server';
import { requireOwner } from '@/lib/admin-auth';
import { googleAdsConfig } from '@/lib/growth/ads-oauth';
import {
  completeGoogleAdsOAuthCallback,
  finishAdsOAuthCallback,
} from '@/lib/growth/ads-oauth-callback';

export async function GET(request: NextRequest) {
  const db = await requireOwner();
  const config = googleAdsConfig();
  if (!config)
    return new Response('Google Ads OAuth is disabled or not configured.', {
      status: 503,
      headers: { 'Cache-Control': 'no-store' },
    });

  try {
    const rawCookie = request.cookies.get('__Host-growthos-ads-google-oauth')?.value;
    const state = request.nextUrl.searchParams.get('state') ?? '';
    const code = request.nextUrl.searchParams.get('code') ?? '';
    const {
      data: { user },
    } = await db.auth.getUser();
    const status = await completeGoogleAdsOAuthCallback({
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
    return finishAdsOAuthCallback('google_ads', status, config.redirectUri);
  } catch {
    return finishAdsOAuthCallback('google_ads', 'failed', config.redirectUri);
  }
}
