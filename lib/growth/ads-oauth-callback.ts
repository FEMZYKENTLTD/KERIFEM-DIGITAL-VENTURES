import 'server-only';
import { NextResponse } from 'next/server';
import {
  type AdsProvider,
  encryptAdsCredential,
  type GoogleAdsOAuthConfig,
  type MetaAdsOAuthConfig,
  validateAdsOAuthState,
} from './ads-oauth';
import {
  type AdsAccount,
  exchangeGoogleAdsCode,
  type GoogleAdsCodeExchange,
  exchangeMetaAdsCode,
  type MetaAdsCodeExchange,
  getGoogleAdsAccount,
  getMetaAdsAccount,
} from './ads-platforms';

type CallbackStatus = 'connected' | 'failed';
type SavedCredential = {
  provider: AdsProvider;
  accountId: string;
  accountName: string;
  currencyCode: string;
  encryptedCredential: string;
  expiresAt: string | null;
};
type SaveCredential = (value: SavedCredential) => PromiseLike<{ data: unknown; error: unknown }>;

type GoogleCallbackDependencies = {
  exchangeCode?: (
    code: string,
    verifier: string,
    config: GoogleAdsOAuthConfig,
  ) => Promise<GoogleAdsCodeExchange>;
  getAccount?: (
    accountId: string,
    accessToken: string,
    config: GoogleAdsOAuthConfig,
  ) => Promise<AdsAccount>;
};

type MetaCallbackDependencies = {
  exchangeCode?: (code: string, config: MetaAdsOAuthConfig) => Promise<MetaAdsCodeExchange>;
  getAccount?: (accountId: string, accessToken: string) => Promise<AdsAccount>;
};

export async function completeGoogleAdsOAuthCallback(
  input: {
    rawCookie?: string;
    state: string;
    code: string;
    userId?: string;
    config: GoogleAdsOAuthConfig;
    saveCredential: SaveCredential;
  },
  dependencies: GoogleCallbackDependencies = {},
): Promise<CallbackStatus> {
  try {
    const valid = validateAdsOAuthState(
      'google_ads',
      input.rawCookie,
      input.state,
      input.userId,
      input.config.encryptionKey,
    );
    if (!valid?.verifier || !input.code || input.code.length > 4096) return 'failed';

    const exchanged = await (dependencies.exchangeCode ?? exchangeGoogleAdsCode)(
      input.code,
      valid.verifier,
      input.config,
    );
    const account = await (dependencies.getAccount ?? getGoogleAdsAccount)(
      valid.accountId,
      exchanged.accessToken,
      input.config,
    );
    const saved = await input.saveCredential({
      provider: 'google_ads',
      accountId: account.id,
      accountName: account.name,
      currencyCode: account.currencyCode,
      encryptedCredential: encryptAdsCredential(
        'google_ads',
        exchanged.refreshToken,
        input.config.encryptionKey,
      ),
      expiresAt: null,
    });
    return !saved.error && saved.data === true ? 'connected' : 'failed';
  } catch {
    return 'failed';
  }
}

export async function completeMetaAdsOAuthCallback(
  input: {
    rawCookie?: string;
    state: string;
    code: string;
    userId?: string;
    config: MetaAdsOAuthConfig;
    saveCredential: SaveCredential;
  },
  dependencies: MetaCallbackDependencies = {},
): Promise<CallbackStatus> {
  try {
    const valid = validateAdsOAuthState(
      'meta_ads',
      input.rawCookie,
      input.state,
      input.userId,
      input.config.encryptionKey,
    );
    if (!valid || !input.code || input.code.length > 4096) return 'failed';

    const exchanged = await (dependencies.exchangeCode ?? exchangeMetaAdsCode)(
      input.code,
      input.config,
    );
    const account = await (dependencies.getAccount ?? getMetaAdsAccount)(
      valid.accountId,
      exchanged.accessToken,
    );
    const saved = await input.saveCredential({
      provider: 'meta_ads',
      accountId: account.id,
      accountName: account.name,
      currencyCode: account.currencyCode,
      encryptedCredential: encryptAdsCredential(
        'meta_ads',
        exchanged.accessToken,
        input.config.encryptionKey,
      ),
      expiresAt: exchanged.expiresAt,
    });
    return !saved.error && saved.data === true ? 'connected' : 'failed';
  } catch {
    return 'failed';
  }
}

export function finishAdsOAuthCallback(
  provider: AdsProvider,
  status: CallbackStatus,
  redirectUri: string,
) {
  const isGoogle = provider === 'google_ads';
  const destination = new URL('/admin/growth-os/ads', redirectUri);
  destination.searchParams.set(isGoogle ? 'google' : 'meta', status);
  const response = NextResponse.redirect(destination);
  response.cookies.set(
    isGoogle ? '__Host-growthos-ads-google-oauth' : '__Host-growthos-ads-meta-oauth',
    '',
    {
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      path: '/',
      maxAge: 0,
    },
  );
  response.headers.set('Cache-Control', 'no-store');
  response.headers.set('Referrer-Policy', 'no-referrer');
  return response;
}
