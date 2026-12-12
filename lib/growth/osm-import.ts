import { z } from 'zod';
import { prospectSchema } from '../growthos';

// Accept a small, user-supplied Overpass JSON extract; never query public services here.
// Provider tags are claims, not verified facts. Unknown, invalid and social-only URLs
// remain candidates rather than proof that a business has no site.
const socialHosts = [
  'facebook.com',
  'instagram.com',
  'linkedin.com',
  'twitter.com',
  'x.com',
  'tiktok.com',
  'google.com',
  'business.site',
];
export function isSocialSite(value: string): boolean {
  try {
    const host = new URL(value).hostname.toLowerCase().replace(/^www\./, '');
    return socialHosts.some((name) => host === name || host.endsWith(`.${name}`));
  } catch {
    return false;
  }
}
const categories: Record<string, Record<string, string>> = {
  office: {
    estate_agent: 'Real estate',
    lawyer: 'Legal services',
    construction_company: 'Construction',
  },
  craft: {
    construction: 'Construction',
    builder: 'Construction',
    electrician: 'Construction',
    plumber: 'Construction',
  },
  amenity: { clinic: 'Medical', doctors: 'Medical', dentist: 'Medical', hospital: 'Medical' },
  healthcare: { clinic: 'Medical', doctor: 'Medical', dentist: 'Medical', hospital: 'Medical' },
};
const clean = (x: unknown, limit: number) =>
  typeof x === 'string'
    ? x
        .replace(/[\x00-\x1f\x7f]+/g, ' ')
        .trim()
        .slice(0, limit)
    : '';
const websiteFor = (value: unknown) => {
  const raw = clean(value, 500);
  if (!raw) return '';
  try {
    const url = new URL(/^[a-z]+:\/\//i.test(raw) ? raw : `https://${raw}`);
    if (
      !['https:', 'http:'].includes(url.protocol) ||
      !url.hostname.includes('.') ||
      url.username ||
      url.password ||
      url.port
    )
      return '';
    return url.toString().slice(0, 500);
  } catch {
    return '';
  }
};
export type OsmImport = {
  rows: z.infer<typeof prospectSchema>[];
  eligible: number;
  ignored: number;
};
export function parseOsmExtract(text: string): OsmImport {
  if (Buffer.byteLength(text, 'utf8') > 1048576) throw new Error('File too large');
  const parsed = z
    .object({ elements: z.array(z.unknown()).min(1).max(2000) })
    .parse(JSON.parse(text));
  const rows: OsmImport['rows'] = [];
  let eligible = 0;
  let ignored = 0;
  for (const item of parsed.elements) {
    const entry = z
      .object({
        type: z.enum(['node', 'way', 'relation']),
        id: z.number().int().positive().safe(),
        tags: z.record(z.string(), z.unknown()),
      })
      .safeParse(item);
    if (!entry.success) {
      ignored++;
      continue;
    }
    const tags = entry.data.tags;
    const name = clean(tags.name, 160);
    const sector = Object.entries(categories)
      .map(([key, choices]) => choices[clean(tags[key], 80)])
      .find(Boolean);
    const rawSite = tags.website || tags['contact:website'];
    const website = websiteFor(rawSite);
    if (!name || !sector || (website && !isSocialSite(website))) {
      ignored++;
      continue;
    }
    const source = `https://www.openstreetmap.org/${entry.data.type}/${entry.data.id}`;
    const email = clean(tags.email || tags['contact:email'], 254);
    const validEmail = z.string().email().safeParse(email).success ? email : '';
    const location = [clean(tags['addr:city'], 80), clean(tags['addr:state'], 60)]
      .filter(Boolean)
      .join(', ')
      .slice(0, 160);
    const phone = clean(tags.phone || tags['contact:phone'], 100);
    const notes = [
      `OpenStreetMap contributor-supplied record (unverified): ${source}`,
      website
        ? 'Only a social or listing URL was supplied; an independent website may exist.'
        : 'No usable website supplied in this record; an independent website may exist.',
      phone ? `Listing phone (unverified): ${phone}` : '',
      'Source: © OpenStreetMap contributors, ODbL. Review location, identity and rights independently.',
    ]
      .filter(Boolean)
      .join('\n');
    const row = prospectSchema.safeParse({
      name,
      website,
      industry: sector,
      location,
      email: validEmail,
      email_source: validEmail ? source : '',
      notes,
    });
    if (!row.success) {
      ignored++;
      continue;
    }
    eligible++;
    if (rows.length < 100) rows.push(row.data);
  }
  return { rows, eligible, ignored };
}
