import { createHash } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { requireOwner } from '@/lib/admin-auth';
import {
  createAdsOAuthState,
  googleAdsConfig,
  GOOGLE_ADS_SCOPE,
  normalizeGoogleCustomerId,
} from '@/lib/growth/ads-oauth';

export async function GET(request: NextRequest) {
  const db = await requireOwner();
  const {
    data: { user },
  } = await db.auth.getUser();
  const config = googleAdsConfig();
  const accountId = normalizeGoogleCustomerId(request.nextUrl.searchParams.get('account_id') ?? '');
  if (!config || !user || !accountId)
    return new Response('Google Ads connection is not configured or the account ID is invalid.', {
      status: 503,
      headers: { 'Cache-Control': 'no-store' },
    });

  const { state, verifier, cookie } = createAdsOAuthState(
    'google_ads',
    accountId,
    user.id,
    config.encryptionKey,
  );
  if (!verifier)
    return new Response('Google Ads OAuth state could not be created.', { status: 500 });
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const authorization = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  authorization.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: 'code',
    scope: GOOGLE_ADS_SCOPE,
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  }).toString();

  const response = NextResponse.redirect(authorization);
  response.cookies.set('__Host-growthos-ads-google-oauth', cookie, {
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
