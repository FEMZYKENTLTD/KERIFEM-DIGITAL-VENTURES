// Fail closed: potentially chargeable provider calls are disabled by default.
// Turning this on is a separate owner decision and is not part of free-only mode.
export function paidProvidersAllowed(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return env.GROWTHOS_ALLOW_PAID_PROVIDERS === 'true';
}
