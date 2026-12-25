import { NextRequest, NextResponse } from 'next/server';
import { requireOwner } from '@/lib/admin-auth';
import {
  encryptAdsCredential,
  googleAdsConfig,
  validateAdsOAuthState,
} from '@/lib/growth/ads-oauth';
import { exchangeGoogleAdsCode, getGoogleAdsAccount } from '@/lib/growth/ads-platforms';

export async function GET(request: NextRequest) {
  const db = await requireOwner();
  const config = googleAdsConfig();
  if (!config)
    return new Response('Google Ads OAuth is disabled or not configured.', {
      status: 503,
      headers: { 'Cache-Control': 'no-store' },
    });

  const done = (status: string) => {
    const destination = new URL('/admin/growth-os/ads', config.redirectUri);
    destination.searchParams.set('google', status);
    const response = NextResponse.redirect(destination);
    response.cookies.set('__Host-growthos-ads-google-oauth', '', {
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      path: '/',
      maxAge: 0,
    });
    response.headers.set('Cache-Control', 'no-store');
    response.headers.set('Referrer-Policy', 'no-referrer');
    return response;
  };

  try {
    const raw = request.cookies.get('__Host-growthos-ads-google-oauth')?.value;
    const state = request.nextUrl.searchParams.get('state') ?? '';
    const code = request.nextUrl.searchParams.get('code') ?? '';
    const {
      data: { user },
    } = await db.auth.getUser();
    const valid = validateAdsOAuthState('google_ads', raw, state, user?.id, config.encryptionKey);
    if (!valid?.verifier || !code || code.length > 4096) return done('failed');

    const exchanged = await exchangeGoogleAdsCode(code, valid.verifier, config);
    const account = await getGoogleAdsAccount(valid.accountId, exchanged.accessToken, config);
    const stored = await db.rpc('growth_ads_connect', {
      p_provider: 'google_ads',
      p_account_id: account.id,
      p_account_name: account.name,
      p_currency_code: account.currencyCode,
      p_encrypted_credential: encryptAdsCredential(
        'google_ads',
        exchanged.refreshToken,
        config.encryptionKey,
      ),
      p_expires_at: null,
    });
    return done(!stored.error && stored.data === true ? 'connected' : 'failed');
  } catch {
    return done('failed');
  }
}
