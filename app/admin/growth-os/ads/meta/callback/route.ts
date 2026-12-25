import { NextRequest, NextResponse } from 'next/server';
import { requireOwner } from '@/lib/admin-auth';
import { encryptAdsCredential, metaAdsConfig, validateAdsOAuthState } from '@/lib/growth/ads-oauth';
import { exchangeMetaAdsCode, getMetaAdsAccount } from '@/lib/growth/ads-platforms';

export async function GET(request: NextRequest) {
  const db = await requireOwner();
  const config = metaAdsConfig();
  if (!config)
    return new Response('Meta Ads OAuth is disabled or not configured.', {
      status: 503,
      headers: { 'Cache-Control': 'no-store' },
    });

  const done = (status: string) => {
    const destination = new URL('/admin/growth-os/ads', config.redirectUri);
    destination.searchParams.set('meta', status);
    const response = NextResponse.redirect(destination);
    response.cookies.set('__Host-growthos-ads-meta-oauth', '', {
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
    const raw = request.cookies.get('__Host-growthos-ads-meta-oauth')?.value;
    const state = request.nextUrl.searchParams.get('state') ?? '';
    const code = request.nextUrl.searchParams.get('code') ?? '';
    const {
      data: { user },
    } = await db.auth.getUser();
    const valid = validateAdsOAuthState('meta_ads', raw, state, user?.id, config.encryptionKey);
    if (!valid || !code || code.length > 4096) return done('failed');

    const exchanged = await exchangeMetaAdsCode(code, config);
    const account = await getMetaAdsAccount(valid.accountId, exchanged.accessToken);
    const stored = await db.rpc('growth_ads_connect', {
      p_provider: 'meta_ads',
      p_account_id: account.id,
      p_account_name: account.name,
      p_currency_code: account.currencyCode,
      p_encrypted_credential: encryptAdsCredential(
        'meta_ads',
        exchanged.accessToken,
        config.encryptionKey,
      ),
      p_expires_at: exchanged.expiresAt,
    });
    return done(!stored.error && stored.data === true ? 'connected' : 'failed');
  } catch {
    return done('failed');
  }
}
