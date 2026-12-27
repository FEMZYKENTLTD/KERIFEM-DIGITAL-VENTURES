export const BRAND = {
  name: 'KERIFEM DIGITAL VENTURES',
  wordmark: 'KERIFEM',
  tagline: 'Digital Solutions. Intelligent Systems. Real-World Impact.',
  registration: 'CAC registered business name',
  registrationShort: 'CAC registered business name',
  foundedYear: 2023,
  description:
    'KERIFEM DIGITAL VENTURES builds software, websites and connected workflows for businesses and teams worldwide.',
} as const;

/** Keep the established canonical domain on Vercel production, but never index previews. */
const productionOrigin =
  process.env.VERCEL_ENV === 'production' ? 'https://kerifem-digital-ventures.vercel.app' : '';
// SITE_URL (server-side, not inlined at build time) takes precedence for
// runtime configuration; NEXT_PUBLIC_SITE_URL is the inlined build-time
// fallback for client-side consumers.
const configuredOrigin =
  process.env.SITE_URL || process.env.NEXT_PUBLIC_SITE_URL || productionOrigin;
export const SITE_URL = (configuredOrigin || 'http://localhost:3000').replace(/\/$/, '');
// Indexable when an explicit origin is configured (SITE_URL or
// NEXT_PUBLIC_SITE_URL) — this opts in for local runs and any deployment
// that sets the origin. On Vercel, the production domain is only used in
// production, so previews without an explicit origin stay unindexed.
export const INDEXABLE = Boolean(configuredOrigin) && configuredOrigin !== 'http://localhost:3000';

export const CONTACT = {
  email: {
    primary: 'femzykenterprisesltd@gmail.com',
    secondary: 'femzykentltd@gmail.com',
  },
  whatsapp: {
    primary: {
      display: '+234 902 115 6310',
      href: 'https://wa.me/2349021156310',
    },
    secondary: {
      display: '+234 904 990 3679',
      href: 'https://wa.me/2349049903679',
    },
  },
  social: {
    github: 'https://github.com/FEMZYKENTLTD',
    x: 'https://x.com/KeripeOluf1604',
  },
  deliveryModel: 'Remote-First, Serving Clients Globally',
} as const;
