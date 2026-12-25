import 'server-only';
import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import { z } from 'zod';

export type AdsProvider = 'google_ads' | 'meta_ads';

export const GOOGLE_ADS_SCOPE = 'https://www.googleapis.com/auth/adwords';
export const GOOGLE_ADS_CALLBACK_PATH = '/admin/growth-os/ads/google/callback';
export const META_ADS_CALLBACK_PATH = '/admin/growth-os/ads/meta/callback';

const googleCustomerId = z.string().regex(/^\d{10}$/);
const metaAccountId = z.string().regex(/^\d{5,20}$/);
const stateValue = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const statePayload = z.object({
  provider: z.enum(['google_ads', 'meta_ads']),
  state: stateValue,
  verifier: stateValue.nullable(),
  accountId: z.string().regex(/^\d{5,20}$/),
  userId: z.string().uuid(),
  issuedAt: z.number().int().nonnegative(),
});

export type GoogleAdsOAuthConfig = {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  encryptionKey: Buffer;
  developerToken?: string;
  loginCustomerId?: string;
};

export type MetaAdsOAuthConfig = {
  appId: string;
  appSecret: string;
  redirectUri: string;
  encryptionKey: Buffer;
};

function encryptionKeyFrom(env: Record<string, string | undefined>): Buffer | null {
  const encoded = env.GROWTHOS_ADS_ENCRYPTION_KEY;
  if (!encoded || !/^[A-Za-z0-9+/]{43}=$/.test(encoded)) return null;
  const key = Buffer.from(encoded, 'base64');
  return key.length === 32 && key.toString('base64') === encoded ? key : null;
}

function validCallback(value: string | undefined, expectedPath: string): value is string {
  if (!value) return false;
  try {
    const url = new URL(value);
    return (
      url.protocol === 'https:' &&
      url.pathname === expectedPath &&
      !url.search &&
      !url.hash &&
      !url.username &&
      !url.password
    );
  } catch {
    return false;
  }
}

export function adsManagementEnabled(env: Record<string, string | undefined> = process.env) {
  return env.GROWTHOS_ADS_MANAGEMENT_ENABLED === 'true';
}

export function googleAdsConfig(
  env: Record<string, string | undefined> = process.env,
): GoogleAdsOAuthConfig | null {
  if (!adsManagementEnabled(env)) return null;
  const clientId = env.GROWTHOS_GOOGLE_ADS_CLIENT_ID;
  const clientSecret = env.GROWTHOS_GOOGLE_ADS_CLIENT_SECRET;
  const redirectUri = env.GROWTHOS_GOOGLE_ADS_REDIRECT_URI;
  const encryptionKey = encryptionKeyFrom(env);
  const rawLoginCustomerId = env.GROWTHOS_GOOGLE_ADS_LOGIN_CUSTOMER_ID;
  const loginCustomerId = rawLoginCustomerId ? normalizeGoogleCustomerId(rawLoginCustomerId) : null;
  if (
    !clientId ||
    clientId.length > 512 ||
    !clientSecret ||
    clientSecret.length > 512 ||
    !validCallback(redirectUri, GOOGLE_ADS_CALLBACK_PATH) ||
    !encryptionKey ||
    (rawLoginCustomerId && !loginCustomerId)
  )
    return null;
  const developerToken = env.GROWTHOS_GOOGLE_ADS_DEVELOPER_TOKEN;
  if (!developerToken || developerToken.length > 256) return null;
  return {
    clientId,
    clientSecret,
    redirectUri,
    encryptionKey,
    developerToken,
    ...(loginCustomerId ? { loginCustomerId } : {}),
  };
}

export function metaAdsConfig(
  env: Record<string, string | undefined> = process.env,
): MetaAdsOAuthConfig | null {
  if (!adsManagementEnabled(env)) return null;
  const appId = env.GROWTHOS_META_ADS_APP_ID;
  const appSecret = env.GROWTHOS_META_ADS_APP_SECRET;
  const redirectUri = env.GROWTHOS_META_ADS_REDIRECT_URI;
  const encryptionKey = encryptionKeyFrom(env);
  if (
    !appId ||
    !/^\d{1,30}$/.test(appId) ||
    !appSecret ||
    appSecret.length > 512 ||
    !validCallback(redirectUri, META_ADS_CALLBACK_PATH) ||
    !encryptionKey
  )
    return null;
  return { appId, appSecret, redirectUri, encryptionKey };
}

export function normalizeGoogleCustomerId(value: string) {
  const normalized = value.trim().replace(/-/g, '');
  return googleCustomerId.safeParse(normalized).success ? normalized : null;
}

export function normalizeMetaAccountId(value: string) {
  const normalized = value.trim().replace(/^act_/i, '');
  return metaAccountId.safeParse(normalized).success ? normalized : null;
}

function stateSigningKey(provider: AdsProvider, key: Buffer) {
  return createHmac('sha256', key).update(`growthos:ads:${provider}:oauth-state:v1`).digest();
}

function signState(provider: AdsProvider, payload: string, key: Buffer) {
  return createHmac('sha256', stateSigningKey(provider, key)).update(payload).digest('base64url');
}

export function createAdsOAuthState(
  provider: AdsProvider,
  accountId: string,
  userId: string,
  key: Buffer,
  now = Date.now(),
) {
  const normalizedAccountId =
    provider === 'google_ads'
      ? normalizeGoogleCustomerId(accountId)
      : normalizeMetaAccountId(accountId);
  if (!normalizedAccountId || !z.string().uuid().safeParse(userId).success) {
    throw new Error('invalid_oauth_state_input');
  }
  const state = randomBytes(32).toString('base64url');
  const verifier = provider === 'google_ads' ? randomBytes(32).toString('base64url') : null;
  const payload = Buffer.from(
    JSON.stringify({
      provider,
      state,
      verifier,
      accountId: normalizedAccountId,
      userId,
      issuedAt: now,
    }),
  ).toString('base64url');
  return {
    state,
    verifier,
    cookie: `${payload}.${signState(provider, payload, key)}`,
  };
}

export function validateAdsOAuthState(
  provider: AdsProvider,
  raw: string | undefined,
  returnedState: string,
  userId: string | undefined,
  key: Buffer,
  now = Date.now(),
): { accountId: string; verifier: string | null } | null {
  try {
    if (!raw || raw.length > 2048 || !stateValue.safeParse(returnedState).success) return null;
    const [payload, signature, extra] = raw.split('.');
    if (extra || !payload || !stateValue.safeParse(signature).success) return null;
    const expected = signState(provider, payload, key);
    const suppliedBytes = Buffer.from(signature);
    const expectedBytes = Buffer.from(expected);
    if (
      suppliedBytes.length !== expectedBytes.length ||
      !timingSafeEqual(suppliedBytes, expectedBytes)
    )
      return null;
    const parsed = statePayload.safeParse(
      JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')),
    );
    if (!parsed.success) return null;
    const value = parsed.data;
    if (
      value.provider !== provider ||
      !userId ||
      value.userId !== userId ||
      !timingSafeEqual(Buffer.from(returnedState), Buffer.from(value.state)) ||
      value.issuedAt > now ||
      now - value.issuedAt > 600_000 ||
      (provider === 'google_ads' &&
        (!value.verifier || !stateValue.safeParse(value.verifier).success)) ||
      (provider === 'meta_ads' && value.verifier !== null)
    )
      return null;
    return { accountId: value.accountId, verifier: value.verifier };
  } catch {
    return null;
  }
}

export function encryptAdsCredential(provider: AdsProvider, token: string, key: Buffer) {
  if (!token || token.length > 8192 || key.length !== 32) throw new Error('invalid_credential');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(`growthos:ads:${provider}:credential:v1`));
  const ciphertext = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  return `v1.${iv.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}.${ciphertext.toString('base64url')}`;
}

export function decryptAdsCredential(provider: AdsProvider, encrypted: string, key: Buffer) {
  if (key.length !== 32 || encrypted.length > 16_000) throw new Error('invalid_credential');
  const parts = encrypted.split('.');
  if (
    parts.length !== 4 ||
    parts[0] !== 'v1' ||
    !/^[A-Za-z0-9_-]{16}$/.test(parts[1]) ||
    !/^[A-Za-z0-9_-]{22}$/.test(parts[2]) ||
    !/^[A-Za-z0-9_-]+$/.test(parts[3])
  )
    throw new Error('invalid_credential');
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(parts[1], 'base64url'));
    decipher.setAAD(Buffer.from(`growthos:ads:${provider}:credential:v1`));
    decipher.setAuthTag(Buffer.from(parts[2], 'base64url'));
    const plaintext = Buffer.concat([
      decipher.update(Buffer.from(parts[3], 'base64url')),
      decipher.final(),
    ]).toString('utf8');
    if (!plaintext || plaintext.length > 8192) throw new Error('invalid_credential');
    return plaintext;
  } catch {
    throw new Error('invalid_credential');
  }
}
