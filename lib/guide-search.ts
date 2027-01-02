/**
 * Owned website knowledge search.
 *
 * Hybrid retrieval over the public site's own content: BM25 ranking with
 * title weighting, exact-phrase boosts, synonym-normalised tokens, one-edit
 * typo tolerance, document-level deduplication and a confidence threshold.
 * No external services, no paid APIs — fully deterministic and auditable.
 *
 * The index is rebuilt from source modules at build/boot time, so it never
 * drifts from the published content it represents.
 */
import { aboutContent, founderStudies } from './about-content';
import { cases } from './cases';
import { faq, processSteps } from './commercial';
import { ALL_LEGAL_DOCS } from './legal';
import { serviceDetails } from './service-details';
import { services } from './services';
import { BRAND, CONTACT } from './site';
import { guideTokensFor, isNearTypo, normalizeQuestion } from './guide-intent';

export type GuideResult = { title: string; answer: string; href: string; score?: number };

type DocEntry = GuideResult & { norm: string; titleTokens: string[]; bodyTokens: string[] };

const rawDocuments: GuideResult[] = [
  ...faq.map(([title, answer]) => ({ title, answer, href: '/' })),
  ...processSteps.map(([title, answer]) => ({ title, answer, href: '/' })),
  ...services.flatMap(([slug, name, title, summary, outcome, stack, examples]) => {
    const [, discovery, approach, deliverables, example] = serviceDetails[slug];
    const href = `/services/${slug}`;
    return [
      { title, href, answer: `${summary} ${outcome} ${examples.join('; ')}. Tools: ${stack}.` },
      { title: `${name}: planning and implementation`, href, answer: `${discovery} ${approach}` },
      {
        title: `${name}: deliverables and use cases`,
        href,
        answer: `${deliverables} Example: ${example}`,
      },
    ];
  }),
  ...cases.map(({ id, status, solution, problem, features, contribution }) => ({
    title: `${id.replaceAll('-', ' ')} case study`,
    href: `/portfolio/${id}`,
    answer: `${status}. ${problem} ${solution} ${features.join('; ')}. ${contribution}`,
  })),
  ...ALL_LEGAL_DOCS.flatMap(({ title, path, sections }) =>
    sections.map((section) => ({
      title: `${title}: ${section.heading}`,
      href: path,
      answer: `${[...(section.paragraphs || []), ...(section.bullets || [])].join(' ')}`,
    })),
  ),
  {
    title: 'Contact Kerifem: email, phone and WhatsApp',
    href: '/contact',
    answer: `Email ${CONTACT.email.primary} or message ${CONTACT.whatsapp.primary.display} on WhatsApp. For project details use Request a Quote.`,
  },
  ...Object.values(aboutContent).map((section) => ({ ...section, href: '/about' })),
  {
    title: 'Founder education, university and training',
    href: '/about',
    answer: founderStudies.join(' '),
  },
  {
    title: 'Official credentials, business registration certificates, CAC and SMEDAN',
    href: '/about',
    answer: `${aboutContent.identity.answer} The About page shows redacted public copies of the separately issued records.`,
  },
  {
    title: 'Services overview and capabilities',
    href: '/services',
    answer: `Explore ${services.map(([, name]) => name).join(', ')}. Each service page describes the approach and deliverables.`,
  },
  {
    title: 'Portfolio overview and selected work',
    href: '/portfolio',
    answer:
      'Browse case studies showing the problem, implementation, and real application screenshots. Each case study describes the project context and status.',
  },
  {
    title: 'New Year 2027: The Year We Made It experience',
    href: '/new-year-2027',
    answer:
      'An immersive interactive journey through the twelve months of 2026, one chapter at a time, ending in a Happy New Year 2027 celebration with the shared prayer and a dedication to the aunties and their families.',
  },
  { title: 'Home: Kerifem Digital Ventures', href: '/', answer: BRAND.description },
  {
    title: 'Request a Quote: submit a project enquiry',
    href: '/contact',
    answer:
      'Share the problem you want to solve, who will use the solution and any timeline you have in mind. Budget and a reference link are optional.',
  },
];

export const indexedGuidePaths = [...new Set(rawDocuments.map(({ href }) => href))];

const STOP = new Set(
  'a an and are about any could did do does for from had has have how i if in is it me my of on or our please say should tell than that the their them these they this to use was we what when where which who why will with would you your'.split(
    ' ',
  ),
);

const documents: DocEntry[] = rawDocuments.map((document) => ({
  ...document,
  norm: normalizeQuestion(`${document.title} ${document.answer}`),
  titleTokens: guideTokensFor(document.title),
  bodyTokens: guideTokensFor(document.answer).filter((token) => !STOP.has(token)),
}));

const N = documents.length;
const documentFrequency = new Map<string, number>();
for (const doc of documents) {
  for (const token of new Set([...doc.titleTokens, ...doc.bodyTokens]))
    documentFrequency.set(token, (documentFrequency.get(token) ?? 0) + 1);
}
const idf = (token: string) => {
  const df = documentFrequency.get(token) ?? 0;
  return Math.log(1 + (N - df + 0.5) / (df + 0.5));
};
const avgBodyLength =
  documents.reduce((sum, doc) => sum + doc.bodyTokens.length, 0) / Math.max(1, N);

const K1 = 1.6;
const B = 0.75;

function termFrequency(tokens: string[], token: string) {
  let tf = 0;
  for (const value of tokens) if (value === token) tf += 1;
  return tf;
}

function fuzzyFrequency(tokens: string[], token: string) {
  let tf = 0;
  for (const value of tokens) if (value !== token && isNearTypo(value, token)) tf += 1;
  return tf;
}

function bm25(doc: DocEntry, token: string) {
  const bodyTf = termFrequency(doc.bodyTokens, token) + 0.6 * fuzzyFrequency(doc.bodyTokens, token);
  const titleTf =
    termFrequency(doc.titleTokens, token) + 0.6 * fuzzyFrequency(doc.titleTokens, token);
  const norm = K1 * (1 - B + (B * doc.bodyTokens.length) / Math.max(1, avgBodyLength));
  const bodyScore = (bodyTf * (K1 + 1)) / (bodyTf + norm);
  const titleScore = titleTf > 0 ? ((titleTf * (K1 + 1)) / (titleTf + K1)) * 2.6 : 0;
  return idf(token) * (bodyScore + titleScore);
}

export function searchGuide(question: string, limit = 3): GuideResult[] {
  const tokens = guideTokensFor(question).filter((token) => !STOP.has(token));
  if (!tokens.length) return [];
  const normalized = normalizeQuestion(question);
  const ranked = documents
    .map((doc) => {
      let score = 0;
      for (const token of tokens) score += bm25(doc, token);
      // Exact-phrase boost: the full question (or its two-word tail) appears in the doc.
      if (normalized.length >= 12 && doc.norm.includes(normalized)) score += 6;
      else {
        const words = normalized.split(' ');
        for (let width = Math.min(5, words.length); width >= 2; width -= 1) {
          const phrase = words.slice(-width).join(' ');
          if (phrase.length >= 8 && doc.norm.includes(phrase)) {
            score += width;
            break;
          }
        }
      }
      return { doc, score };
    })
    .filter(({ score }) => score >= 3.4)
    .sort((a, b) => b.score - a.score);

  const seenPaths = new Set<string>();
  const seenTitles = new Set<string>();
  const results: GuideResult[] = [];
  for (const { doc, score } of ranked) {
    // Dedupe: one document per path AND per title keeps answers distinct.
    if (seenPaths.has(doc.href) || seenTitles.has(doc.title)) continue;
    seenPaths.add(doc.href);
    seenTitles.add(doc.title);
    results.push({ title: doc.title, answer: doc.answer, href: doc.href, score });
    if (results.length >= limit) break;
  }
  return results;
}
