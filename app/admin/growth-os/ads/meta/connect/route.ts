import { NextRequest, NextResponse } from 'next/server';
import { requireOwner } from '@/lib/admin-auth';
import { createAdsOAuthState, metaAdsConfig, normalizeMetaAccountId } from '@/lib/growth/ads-oauth';

const META_GRAPH_VERSION = 'v27.0';

export async function GET(request: NextRequest) {
  const db = await requireOwner();
  const {
    data: { user },
  } = await db.auth.getUser();
  const config = metaAdsConfig();
  const accountId = normalizeMetaAccountId(request.nextUrl.searchParams.get('account_id') ?? '');
  if (!config || !user || !accountId)
    return new Response('Meta Ads connection is not configured or the account ID is invalid.', {
      status: 503,
      headers: { 'Cache-Control': 'no-store' },
    });

  const { state, cookie } = createAdsOAuthState(
    'meta_ads',
    accountId,
    user.id,
    config.encryptionKey,
  );
  const authorization = new URL(`https://www.facebook.com/${META_GRAPH_VERSION}/dialog/oauth`);
  authorization.search = new URLSearchParams({
    client_id: config.appId,
    redirect_uri: config.redirectUri,
    response_type: 'code',
    scope: 'ads_management,ads_read',
    state,
  }).toString();

  const response = NextResponse.redirect(authorization);
  response.cookies.set('__Host-growthos-ads-meta-oauth', cookie, {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 600,
  });
  response.headers.set('Cache-Control', 'no-store');
  response.headers.set('Referrer-Policy', 'no-referrer');
  return response;
}
