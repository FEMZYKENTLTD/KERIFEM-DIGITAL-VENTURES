/**
 * Public-data allowlists for the KERIFEM MCP endpoint.
 *
 * Every value exposed here is read-only marketing/catalogue content that is
 * already published on the public website. The allowlists are explicit: tools
 * can only ever return these fields, and there is no database, URL, filesystem
 * or arbitrary-query access anywhere in this module. No Supabase dependency.
 */
import { cases } from '@/lib/cases';
import { services } from '@/lib/services';
import { serviceFunnel } from '@/lib/service-funnel';
import { BRAND, CONTACT, SITE_URL } from '@/lib/site';
import { z } from 'zod';

export const SERVICE_SLUGS = services.map(([slug]) => slug) as [
  string,
  ...string[],
];

export const serviceSummarySchema = z.object({
  slug: z.string(),
  name: z.string(),
  title: z.string(),
  summary: z.string(),
  url: z.string().url(),
});

export const serviceDetailsSchema = z.object({
  slug: z.string(),
  name: z.string(),
  title: z.string(),
  description: z.string(),
  value: z.string(),
  tools: z.string(),
  items: z.array(z.string()),
  headline: z.string(),
  audience: z.string(),
  offer: z.string(),
  deliverables: z.array(z.string()),
  process: z.array(
    z.object({
      title: z.string(),
      description: z.string(),
    }),
  ),
  timeline: z.object({
    range: z.string(),
    context: z.string(),
  }),
  budgetBand: z.string(),
  faqs: z.array(
    z.object({
      q: z.string(),
      a: z.string(),
    }),
  ),
  url: z.string().url(),
});

export const portfolioEntrySchema = z.object({
  id: z.string(),
  status: z.string(),
  problem: z.string(),
  solution: z.string(),
  features: z.array(z.string()),
  url: z.string().url(),
});

export const businessProfileSchema = z.object({
  brand: z.object({
    name: z.string(),
    wordmark: z.string(),
    tagline: z.string(),
    description: z.string(),
    foundedYear: z.number().int(),
    registration: z.string(),
  }),
  contact: z.object({
    email: z.object({
      primary: z.string().email(),
      secondary: z.string().email(),
    }),
    whatsapp: z.object({
      primary: z.object({ display: z.string(), href: z.string().url() }),
      secondary: z.object({ display: z.string(), href: z.string().url() }),
    }),
    social: z.object({
      github: z.string().url(),
      x: z.string().url(),
    }),
    deliveryModel: z.string(),
  }),
  services: z.array(serviceSummarySchema),
  siteUrl: z.string().url(),
});

export const searchServicesSchema = z.object({
  query: z.string().max(200).optional(),
});

export const getServiceDetailsSchema = z.object({
  slug: z.enum(SERVICE_SLUGS),
});

export const searchPortfolioSchema = z.object({
  query: z.string().max(200).optional(),
});

function serviceUrl(slug: string) {
  return `${SITE_URL}/services/${slug}`;
}

function portfolioUrl(id: string) {
  return `${SITE_URL}/portfolio/${id}`;
}

/** Public service catalogue summaries (allowlisted fields only). */
export function listServiceSummaries() {
  return services.map(([slug, name, title, copy]) =>
    serviceSummarySchema.parse({
      slug,
      name,
      title,
      summary: copy,
      url: serviceUrl(slug),
    }),
  );
}

/** Full public detail for one service, from the existing service funnel copy. */
export function getServiceDetail(slug: string) {
  const service = services.find(([id]) => id === slug);
  if (!service) return null;
  const [id, name, title, copy, value, tools, items] = service;
  const funnel = serviceFunnel[id];
  if (!funnel) return null;
  return serviceDetailsSchema.parse({
    slug: id,
    name,
    title,
    description: copy,
    value,
    tools,
    items: [...items],
    headline: funnel.headline,
    audience: funnel.audience,
    offer: funnel.offer,
    deliverables: [...funnel.deliverables],
    process: funnel.process.map((step) => ({
      title: step.title,
      description: step.description,
    })),
    timeline: { range: funnel.timeline.range, context: funnel.timeline.context },
    budgetBand: funnel.budgetBand,
    faqs: funnel.faqs.map((faq) => ({ q: faq.q, a: faq.a })),
    url: serviceUrl(id),
  });
}

/** Verified public business profile — no ratings, reviews or invented facts. */
export function getBusinessProfile() {
  return businessProfileSchema.parse({
    brand: {
      name: BRAND.name,
      wordmark: BRAND.wordmark,
      tagline: BRAND.tagline,
      description: BRAND.description,
      foundedYear: BRAND.foundedYear,
      registration: BRAND.registration,
    },
    contact: {
      email: { ...CONTACT.email },
      whatsapp: {
        primary: { ...CONTACT.whatsapp.primary },
        secondary: { ...CONTACT.whatsapp.secondary },
      },
      social: { ...CONTACT.social },
      deliveryModel: CONTACT.deliveryModel,
    },
    services: listServiceSummaries(),
    siteUrl: SITE_URL,
  });
}

/** Public portfolio entries (allowlisted fields only). */
export function listPortfolioEntries() {
  return cases.map((entry) =>
    portfolioEntrySchema.parse({
      id: entry.id,
      status: entry.status,
      problem: entry.problem,
      solution: entry.solution,
      features: [...entry.features],
      url: portfolioUrl(entry.id),
    }),
  );
}

function matches(query: string, ...fields: string[]) {
  const needle = query.toLowerCase();
  return fields.some((field) => field.toLowerCase().includes(needle));
}

export function searchServices(query?: string) {
  const all = listServiceSummaries();
  if (!query?.trim()) return all;
  return all.filter((service) =>
    matches(
      query,
      service.name,
      service.title,
      service.summary,
      service.slug,
    ),
  );
}

export function searchPortfolio(query?: string) {
  const all = listPortfolioEntries();
  if (!query?.trim()) return all;
  return all.filter((entry) =>
    matches(
      query,
      entry.id,
      entry.status,
      entry.problem,
      entry.solution,
      entry.features.join(' '),
    ),
  );
}
