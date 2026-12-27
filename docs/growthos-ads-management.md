# GrowthOS Ads management

> **Owner-only and disabled by default.** This is a narrowly scoped provider control panel, not an ads-automation or campaign-launch system. Do not enable it in production until the owner approves the provider app, scopes, developer access, account, budget policy, and exact deployment target.

## Scope and hard guardrails

- The Google integration validates a customer ID, reads at most 100 campaigns, validates a Google Search campaign + daily budget, then creates it with `PAUSED` status. The server accepts a daily budget up to **1,000,000.00 units of the selected account currency**. This is a technical ceiling, not an owner-approved budget policy or an account-level aggregate cap; do not enable campaign creation until the owner has separately approved the currency and daily-budget policy.
- The Meta integration validates an ad-account ID, reads at most 100 campaigns, and can create a campaign with `PAUSED` status. It requires the owner to choose a current special-ad category; selecting a category also requires a two-letter country code, as the provider API requires. Political/issue ads require appropriate country authorization; other special categories may constrain later audience settings.
- Both integrations can pause an active campaign after a separate confirmation. The application does **not** activate, resume, delete, or increase budgets; create Google ad groups/ads or Meta ad sets/ads; configure targeting, audiences, or creative; or send customer communications.
- Google campaign creation first issues a provider `validateOnly` request. The actual mutation is only made after the owner submits the form and types `CREATE PAUSED`. A separate `PAUSE CAMPAIGN` confirmation is required to pause a listed active campaign.
- An audit row must be written before a create or pause provider mutation starts. If the provider request times out, the result is marked **unknown**; inspect the provider account before retrying because the remote mutation may have completed.
- Campaign reads and mutations are never scheduled or automated: the owner must open the page to request a provider read, and must submit a confirmed form to create or pause. `GROWTHOS_ADS_MANAGEMENT_ENABLED=true` is an additional server-side opt-in; paid-provider controls for other GrowthOS features do not override this flag.

## Server settings

Set these as server-only environment variables in the specifically approved environment. Never use `NEXT_PUBLIC_` prefixes and never commit real values.

Shared:

- `GROWTHOS_ADS_MANAGEMENT_ENABLED=true`
- `GROWTHOS_ADS_ENCRYPTION_KEY`: base64 for 32 random bytes. Use a key unique to Ads and keep it in the environment secret manager. It must not be the Gmail key.

Google Ads:

- `GROWTHOS_GOOGLE_ADS_CLIENT_ID`
- `GROWTHOS_GOOGLE_ADS_CLIENT_SECRET`
- `GROWTHOS_GOOGLE_ADS_DEVELOPER_TOKEN` — mandatory for Google Ads API requests
- `GROWTHOS_GOOGLE_ADS_REDIRECT_URI` — the exact HTTPS URL ending in `/admin/growth-os/ads/google/callback`
- `GROWTHOS_GOOGLE_ADS_LOGIN_CUSTOMER_ID` — optional manager account ID; ten digits, hyphens accepted

Meta Marketing API:

- `GROWTHOS_META_ADS_APP_ID`
- `GROWTHOS_META_ADS_APP_SECRET`
- `GROWTHOS_META_ADS_REDIRECT_URI` — the exact HTTPS URL ending in `/admin/growth-os/ads/meta/callback`

Callbacks are required to be HTTPS, exact-path URLs with no query or fragment. Register each environment's callback with its corresponding provider application. For local tests, use mocks; do not weaken this production validation for localhost. Provider app review, account ownership/management access, API access levels and developer-token approval are external prerequisites and are not proven by a configured value.

Example key generation on a trusted machine: `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"`. Transfer the result directly to the approved secret manager and do not paste it into chat, tickets or logs.

## Database and credential design

`supabase/migrations/20261225181921_growthos_ads_campaign_management.sql` creates private connection and append-only event tables. RLS is enabled; direct table and sequence privileges are revoked from `PUBLIC`, `anon`, `authenticated` and `service_role`. Narrow `SECURITY DEFINER` RPCs pin an empty `search_path`, check `growth_is_owner()` and grant execute only to `authenticated`. The owner session is still required in the server application.

The forward-only `20261225181922_ads_credential_pattern_repair.sql` repairs the stored credential-shape check and `growth_ads_connect` RPC without replaying the already-recorded migration. Production's stored expressions had a doubled regex escape and rejected valid `v1` credentials; the repair constructs literal dots with `pg_catalog.chr(92)` to avoid transport re-escaping. This has not been applied to production, and no provider credentials or API calls are involved.

OAuth state is signed with a key derived from the Ads encryption key and bound to provider, account ID, owner ID and a ten-minute timestamp. Both flows use an HttpOnly, Secure, SameSite=Lax `__Host-` cookie; Google additionally uses S256 PKCE. Meta currently uses the signed state/cookie but not PKCE: Meta documents a PKCE flow for manually built OIDC login as still in testing, and its compatibility with Marketing API scopes is not verified here. Do not claim Meta PKCE coverage or enable live OAuth until that flow is confirmed against an approved test app. OAuth redirects are fixed to the configured callback. Google access is scoped to the Ads API; Meta requests `ads_management` and `ads_read`.

Google refresh tokens and Meta long-lived access tokens are encrypted server-side with AES-256-GCM and provider-specific AAD before they reach the database. Postgres stores ciphertext only. Decryption and provider API calls happen on the server; token values and provider error bodies are not rendered. Google refreshes short-lived access tokens using its long-lived refresh token; Meta token expiry is stored and reconnect is required when it expires. Removing the local credential does not revoke the provider grant: remote revocation is not implemented. Revoke it separately in Google/Meta account settings when desired. The local audit records successful connections/disconnections and campaign requests/results, but OAuth failures before connection are not durably recorded.

## Preview-first deployment and verification

1. Keep the feature flag unset/false and do not configure real provider credentials in a shared or production environment during development.
2. Apply and inspect the migration only on an owner-approved disposable preview database first. The current real-integration policy in `docs/integration-testing.md` still applies; the production database is not a test sandbox.
3. Run `npm run test:ads`, `npm run test:migrations`, `npm run typecheck`, `npm run lint`, and the mocked E2E suite. The Ads tests use fake provider responses and a disposable PGlite instance; they make no real OAuth or Ads API calls and do not prove the hosted Supabase configuration or provider access.
4. Test OAuth and a paused create only against owner-approved provider test accounts after explicit approval. Inspect the exact account, scope, budget, special-ad category and audit entries. Do not launch the resulting campaign as part of a test.
5. Before any production enablement, independently verify the migration, provider app review/developer token, least-privilege scopes, callback domains, environment separation, credential backup/rotation process, API version support, and owner authorization. Production changes remain subject to the repository's release guard and owner approval; no deployment is performed by these tests.

Pinned provider API versions in the adapter are Google Ads API v26 and Meta Graph API v27.0. Recheck the providers' current supported versions and endpoint/object requirements before enabling an environment or upgrading these pins.

## Provider references

- [Google Ads API release notes](https://developers.google.com/google-ads/api/docs/release-notes), [campaign creation and paused status](https://developers.google.com/google-ads/api/docs/campaigns/create-campaigns), [multi-resource mutate](https://developers.google.com/google-ads/api/rest/common/mutate), and [Google OAuth web-server flow, refresh, and revocation](https://developers.google.com/identity/protocols/oauth2/web-server)
- [Meta Marketing API versioning](https://developers.facebook.com/documentation/ads-commerce/marketing-api/overview/versioning), [campaign creation](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-campaign-group/), and [Special Ad Categories](https://developers.facebook.com/documentation/ads-commerce/marketing-api/audiences/special-ad-category)
- [Meta manual OAuth flow](https://developers.facebook.com/documentation/facebook-login/guides/advanced/manual-flow), [OIDC PKCE flow (currently marked as testing)](https://developers.facebook.com/documentation/facebook-login/guides/advanced/oidc-token), [long-lived token exchange](https://developers.facebook.com/documentation/facebook-login/guides/access-tokens/get-long-lived), and [permission revocation](https://developers.facebook.com/documentation/facebook-login/guides/permissions/request-revoke)
