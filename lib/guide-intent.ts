/**
 * Local intent classification for the website guide.
 *
 * Deterministic, offline and explainable: every intent lists its phrases and
 * weighted keywords. The classifier normalises (accent/case/punctuation
 * insensitive, light typo tolerance), scores each intent and accepts the
 * winner only when it clears a threshold with a margin — otherwise the guide
 * falls back to BM25-style search, then to an honest "I don't know".
 *
 * Never fabricate answers: each intent answer is grounded in published site
 * content and links to the source page.
 */
import { CONTACT } from './site';

export type GuideIntentDefinition = {
  id: string;
  answer: string;
  href: string;
  label: string;
  /** Multi-word phrases — a hit is a strong signal. */
  phrases: readonly string[];
  /** Single-word signals with weights. */
  keywords: Readonly<Record<string, number>>;
  /** Minimum score to accept. */
  minScore: number;
};

export function normalizeQuestion(text: string) {
  return text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const PHRASE_STOP = new Set(['of', 'the', 'a', 'an', 'is', 's', 'to', 'in', 'on', 'and', 'who']);

const aliases: Record<string, string> = {
  // pricing language
  fee: 'cost',
  fees: 'cost',
  pay: 'cost',
  payment: 'cost',
  payable: 'cost',
  price: 'cost',
  pricing: 'cost',
  charge: 'cost',
  charges: 'cost',
  rate: 'cost',
  rates: 'cost',
  spend: 'cost',
  invoice: 'cost',
  quotation: 'quote',
  quotations: 'quote',
  estimate: 'quote',
  prices: 'cost',
  // ownership language
  proprietor: 'owner',
  ownership: 'owner',
  boss: 'owner',
  ceo: 'founder',
  cofounder: 'founder',
  established: 'founded',
  origin: 'history',
  originated: 'history',
  began: 'history',
  started: 'history',
  commenced: 'founded',
  beginnings: 'history',
  // web
  website: 'web',
  websites: 'web',
  wordpress: 'web',
  site: 'web',
  sites: 'web',
  storefront: 'web',
  ecommerce: 'web',
  'e-commerce': 'web',
  pages: 'page',
  // software
  app: 'software',
  apps: 'software',
  application: 'software',
  applications: 'software',
  desktop: 'software',
  softwares: 'software',
  // ai
  artificial: 'ai',
  llm: 'ai',
  chatgpt: 'ai',
  gpt: 'ai',
  gpt4: 'ai',
  machinelearning: 'ai',
  ml: 'ai',
  chatbot: 'ai',
  model: 'ai',
  models: 'ai',
  learning: 'ai',
  intelligence: 'ai',
  // automation / api
  apis: 'api',
  webhooks: 'webhook',
  integrations: 'integration',
  sync: 'integration',
  // design
  graphic: 'design',
  graphics: 'design',
  branding: 'design',
  flyer: 'design',
  banners: 'design',
  // writing
  ghostwriting: 'writing',
  copywriting: 'writing',
  editing: 'writing',
  proofreading: 'writing',
  // training
  tutoring: 'training',
  tutor: 'training',
  lessons: 'training',
  coaching: 'training',
  // location / reach
  abroad: 'international',
  overseas: 'international',
  global: 'international',
  based: 'where',
  located: 'where',
  headquarters: 'where',
  hq: 'where',
  services: 'service',
  onwer: 'owner',
  owmer: 'owner',
  webiste: 'web',
  serivces: 'service',
  owns: 'owner',
  own: 'owner',
  created: 'founder',
  creator: 'founder',
  creators: 'founder',
  built: 'founder',
  made: 'founder',
};

export function guideTokensFor(text: string) {
  const tokens = normalizeQuestion(text)
    .split(' ')
    .filter(Boolean)
    .map((token) => aliases[token] ?? token);
  return [...new Set(tokens)];
}

/** Tiny edit-distance (≤1) for tokens of length ≥ 5 — catches common spelling mistakes. */
export function isNearTypo(a: string, b: string) {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  if (a.length < 5 || b.length < 5) return false;
  let i = 0,
    j = 0,
    edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    edits++;
    if (edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else {
      i++;
      j++;
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

const FOUNDER_ANSWER = `Olufemi Benua Keripe is the founder and lead developer of KERIFEM DIGITAL VENTURES. The business operates under the primary CAC-registered business name KERIFEM DIGITAL VENTURES; the separate SMEDAN record uses FEMZYK ENTERPRISES LTD.`;
const FEMZYK_ANSWER = `FEMZYK originated in 2023 and remains part of the brand history and portfolio (including the Knowledge Land CBT Suite). KERIFEM DIGITAL VENTURES is the primary CAC-registered business name; FEMZYK ENTERPRISES LTD is the separately registered SMEDAN name. The names are related records for the same founder, issued by different agencies.`;
const KERIFEM_ANSWER = `KERIFEM DIGITAL VENTURES is a remote-first digital technology and solutions business founded by Olufemi Benua Keripe. It builds software, websites, AI integrations, automation, design, writing and technical documentation, and technology training — for clients in Nigeria, the US, Europe and other markets.`;
const PROCESS_ANSWER = `The project process: 1. Discovery — we learn your goal and constraints. 2. Requirements and planning. 3. Scope and quotation — deliverables, timeline and price agreed before work starts. 4. Design and development in stages. 5. Testing and quality assurance. 6. Delivery and handover with documentation. 7. Optional ongoing support and maintenance.`;
const BUDGET_CHOOSE_ANSWER = `Start from the problem: focused engagements begin at $100 USD. AI Integration and API Engineering & Automation typically span $500–$10,000+. Indicative bands — $100–$249 Entry-Level, $250–$499 Growth, $500–$999 Professional, $1,000–$2,499 Advanced, $2,500–$9,999 Enterprise, $10,000+ Full Commitment. These guide scope; the final quote depends on complexity, integrations, timeline and support. Choose "Help Me Scope It" if you are unsure.`;
const BUDGET_MIN_ANSWER = `Focused engagements start at $100 USD. Larger and enterprise engagements can exceed $10,000 — the final quote always depends on scope, complexity, integrations, timeline and any support you need.`;

export const guideIntents: readonly GuideIntentDefinition[] = [
  {
    id: 'owner_identity',
    answer: FOUNDER_ANSWER,
    href: '/about',
    label: 'Meet the founder',
    phrases: [
      'who owns',
      'who is the owner',
      'who s the owner',
      'owner of this website',
      'owner of this site',
      'owner of kerifem',
      'who runs this',
      'who is behind',
      'behind kerifem',
      'behind femzyk',
      'who founded',
      'who started',
      'who created',
      'who made this',
      'who is the founder',
      'who is your founder',
      'founder name',
      'name of the founder',
      'who is olufemi',
      'is olufemi',
    ],
    keywords: { founder: 3, owner: 3, founded: 2, ownership: 2 },
    minScore: 3,
  },
  {
    id: 'femzyk_history',
    answer: FEMZYK_ANSWER,
    href: '/about',
    label: 'Read the FEMZYK story',
    phrases: [
      'what is femzyk',
      'what s femzyk',
      'who is femzyk',
      'when did femzyk',
      'when was femzyk',
      'femzyk started',
      'femzyk begin',
      'tell me about femzyk',
      'about femzyk',
      'femzyk history',
      'femzyk enterprises',
      'femzyk 2023',
      'femzyk originated',
    ],
    keywords: { femzyk: 3, smedan: 2 },
    minScore: 3,
  },
  {
    id: 'brand_kerifem',
    answer: KERIFEM_ANSWER,
    href: '/about',
    label: 'About KERIFEM DIGITAL VENTURES',
    phrases: [
      'what is kerifem',
      'what s kerifem',
      'what is kerifem digital ventures',
      'who is kerifem',
      'about kerifem',
      'tell me about kerifem',
      'what does kerifem do',
      'what is this company',
      'what is this business',
      'what is this website',
      'company background',
      'about the company',
      'about the business',
      'who are you',
      'what do you do',
      'what do they do',
    ],
    keywords: { kerifem: 2, company: 1, business: 1, ventures: 2 },
    minScore: 2,
  },
  {
    id: 'registration_credentials',
    answer: `KERIFEM DIGITAL VENTURES is the CAC (Corporate Affairs Commission) registered business name. FEMZYK ENTERPRISES LTD is a separate SMEDAN registration. They are distinct records, not the same registration — the site shows redacted public copies of both certificates on the About page.`,
    href: '/about',
    label: 'See the certificates',
    phrases: [
      'cac',
      'smedan',
      'certificate',
      'registration',
      'registered business name',
      'business name registration',
      'cac registered',
    ],
    keywords: { cac: 2, smedan: 2, certificate: 2, registration: 2, registered: 1 },
    minScore: 2,
  },
  {
    id: 'services_overview',
    answer: `Kerifem offers seven services: Software Development (custom applications and internal tools), Web Development (websites, e-commerce, WordPress, redesigns), AI Integration (document extraction, classification, human-reviewed workflows), API Engineering & Automation, Graphics & Digital Design, Writing & Documentation, and Technology Training. Each has its own page with deliverables and process.`,
    href: '/services',
    label: 'Explore all services',
    phrases: [
      'services',
      'what do you offer',
      'what services',
      'which services',
      'what can you build',
      'what can you do',
      'offerings',
      'capabilities',
      'what are your services',
    ],
    keywords: { service: 2, offer: 1, capability: 1, offering: 1 },
    minScore: 2,
  },
  {
    id: 'service_software',
    answer: `Kerifem builds custom desktop and web applications, internal tools, business management systems, education/CBT platforms (such as the Knowledge Land CBT Suite), inventory and record systems, and database-backed software — from workflow discovery through architecture, testing, documentation and handover.`,
    href: '/services/software',
    label: 'Explore Software Development',
    phrases: [
      'software',
      'internal tool',
      'business application',
      'desktop app',
      'cbt',
      'custom app',
      'business management system',
      'inventory',
    ],
    keywords: { software: 2, cbt: 2 },
    minScore: 2,
  },
  {
    id: 'service_web',
    answer: `Kerifem builds corporate and business websites, e-commerce stores, landing pages, WordPress sites, custom web applications and redesigns — with attention to mobile usability, performance, accessibility, technical SEO and an enquiry journey that converts visitors. Guaranteed rankings or sales are never promised.`,
    href: '/services/web',
    label: 'Explore Web Development',
    phrases: [
      'web development',
      'website',
      'web design',
      'wordpress',
      'ecommerce',
      'landing page',
      'online store',
      'web redesign',
      'new website',
    ],
    keywords: { web: 2 },
    minScore: 2,
  },
  {
    id: 'service_ai',
    answer: `Kerifem integrates AI into applications: document extraction and classification, AI-assisted reporting, knowledge retrieval and human-reviewed workflows — usually via a scoped prototype first, with accuracy evaluation, privacy care, model-usage cost clarity and human review before rollout. Kerifem does not own proprietary AI models.`,
    href: '/services/ai',
    label: 'Explore AI Integration',
    phrases: [
      'ai integration',
      'artificial intelligence',
      'ai application',
      'build ai',
      'ai service',
      'integrate ai',
      'ai document',
      'document extraction',
      'ai prototype',
    ],
    keywords: { ai: 2 },
    minScore: 2,
  },
  {
    id: 'service_automation',
    answer: `Kerifem engineers REST APIs and automation: third-party integrations, webhooks, authentication, database integrations, scheduled processing, messaging integrations, retries, duplicate-event handling and clear error handling — built for reliability and maintainability, documented for handover.`,
    href: '/services/automation',
    label: 'Explore API Engineering & Automation',
    phrases: [
      'api engineering',
      'automation',
      'integrate',
      'integration',
      'webhook',
      'rest api',
      'automate',
      'workflow automation',
      'connect systems',
    ],
    keywords: { integration: 2, api: 2, webhook: 2, automation: 2 },
    minScore: 2,
  },
  {
    id: 'service_design',
    answer: `Kerifem designs business graphics, digital branding materials, advertising creatives, social media designs, flyers, banners, presentations and UI design — built to work together as a kit. Share your brand references and where the assets will appear.`,
    href: '/services/design',
    label: 'Explore Graphics & Design',
    phrases: [
      'graphic design',
      'graphics',
      'design service',
      'social media design',
      'branding',
      'flyer',
      'banner',
      'poster',
      'presentation design',
      'ui design',
      'logo',
    ],
    keywords: { design: 2 },
    minScore: 2,
  },
  {
    id: 'service_writing',
    answer: `Kerifem offers ghostwriting, professional writing, editing, proofreading, business proposals, reports, website copy, technical writing and software documentation — with confidentiality, client approval and clear ownership of the delivered work.`,
    href: '/services/writing',
    label: 'Explore Writing & Documentation',
    phrases: [
      'writing',
      'ghostwriting',
      'copywriting',
      'documentation',
      'proposal',
      'editing',
      'technical writing',
      'software documentation',
      'website copy',
      'proofreading',
    ],
    keywords: { writing: 2 },
    minScore: 2,
  },
  {
    id: 'service_training',
    answer: `Kerifem tutors Java, Python, web development, databases, APIs and Computer Science concepts, with practical project guidance — for students and early-career developers. No guaranteed jobs, grades or certifications are promised; the focus is skill building through real projects.`,
    href: '/services/training',
    label: 'Explore Technology Training',
    phrases: [
      'training',
      'tutoring',
      'tutor',
      'learn programming',
      'learn java',
      'learn python',
      'coding lessons',
      'programming lessons',
      'tech training',
      'computer science tutor',
    ],
    keywords: { training: 2 },
    minScore: 2,
  },
  {
    id: 'quote_request',
    answer: `Use Request a Quote: pick the service, describe the goal, timeline and (optionally) budget and a reference link, choose how you prefer to be contacted, and submit. You will see a private summary with a reference number — it is not a final quote. Kerifem reviews the brief and follows up, usually within 24 hours.`,
    href: '/contact',
    label: 'Open Request a Quote',
    phrases: [
      'request a quote',
      'how do i get a quote',
      'how can i get a quote',
      'get a quotation',
      'request a quotation',
      'ask for a quote',
      'hire you',
      'start a project',
      'how do i hire',
      'enquiry form',
      'contact form',
      'how do i start',
    ],
    keywords: { quote: 3, quotation: 3, hire: 2, enquiry: 2 },
    minScore: 3,
  },
  {
    id: 'budget_minimum',
    answer: BUDGET_MIN_ANSWER,
    href: '/services',
    label: 'See services and pricing',
    phrases: [
      'minimum',
      'starting price',
      'lowest price',
      'cheapest',
      'what is the starting',
      'entry level',
      'minimum project',
      'minimum budget',
    ],
    keywords: { minimum: 3, cost: 2, budget: 2 },
    minScore: 3,
  },
  {
    id: 'budget_choose',
    answer: BUDGET_CHOOSE_ANSWER,
    href: '/services',
    label: 'See budget bands',
    phrases: [
      'what budget',
      'which budget',
      'budget should',
      'budget do i',
      'how much does it cost',
      'how much would it cost',
      'cost to build',
      'how much to build',
      'pricing',
      'how are quotes',
      'quote calculated',
      'rates',
      'how much do you charge',
      'how much does a website',
      'cost of a website',
    ],
    keywords: { quote: 1, cost: 2, budget: 2, price: 2 },
    minScore: 2,
  },
  {
    id: 'budget_without',
    answer: `Yes. Budget is optional on the enquiry form. Leave it blank or choose “Help Me Scope It” — share your goal and timeline and Kerifem will help determine the scope and figure together. The form never requires a budget.`,
    href: '/contact',
    label: 'Open Request a Quote',
    phrases: [
      'without a budget',
      'no budget',
      'budget yet',
      'not sure about budget',
      'undecided',
      'budget required',
      'budget mandatory',
      'help me scope',
      'no idea of budget',
      'do i need a budget',
      'budget optional',
      'request a quote without',
      'quote without a budget',
      'need a budget',
      'is budget required',
      'is budget mandatory',
      'must i have a budget',
      'have a budget',
    ],
    keywords: { budget: 2, undecided: 2 },
    minScore: 2,
  },
  {
    id: 'international_work',
    answer: `Yes. Kerifem works remotely with clients in the United States, Europe, Nigeria and other markets. Project quotes are in US dollars; scope and timelines are agreed during planning, and communication happens over email, WhatsApp or calls — whatever you prefer.`,
    href: '/contact',
    label: 'Request a quote',
    phrases: [
      'international',
      'abroad',
      'overseas',
      'united states',
      'usa',
      'europe',
      'european',
      'nigeria',
      'uk',
      'united kingdom',
      'outside nigeria',
      'remote',
      'other countries',
      'clients abroad',
      'us client',
      'american',
      'u s clients',
    ],
    keywords: { international: 2, abroad: 2, remote: 2 },
    minScore: 2,
  },
  {
    id: 'project_process',
    answer: PROCESS_ANSWER,
    href: '/',
    label: 'See how we work',
    phrases: [
      'process',
      'how does it work',
      'how do you work',
      'working process',
      'steps',
      'stages',
      'what happens after',
      'what happens next',
      'how long does it take',
      'timeline for a project',
      'how projects work',
      'workflow',
      'engagement process',
    ],
    keywords: { process: 2, steps: 1, stages: 1, timeline: 1, workflow: 1 },
    minScore: 2,
  },
  {
    id: 'portfolio_projects',
    answer: `Relevant portfolio work: the Knowledge Land CBT Suite (exam/CBT platform), FEMZYK Fleet (fleet and transport management), ResumeRank (resume screening), Contact Book Pro and Stock Analysis. Each case study on the portfolio page describes the problem, implementation and screenshots.`,
    href: '/portfolio',
    label: 'View the portfolio',
    phrases: [
      'portfolio',
      'projects',
      'case studies',
      'examples of your work',
      'what have you built',
      'previous work',
      'past work',
      'your work',
      'sample projects',
      'knowledge land',
      'femzyk fleet',
      'resumerank',
      'contact book',
      'stock analysis',
    ],
    keywords: { portfolio: 2, project: 2, case: 1 },
    minScore: 2,
  },
  {
    id: 'website_maintenance',
    answer: `Yes — Kerifem can scope website maintenance, updates, accessibility improvements, redesigns and WordPress support. In your enquiry, share what needs to change and a public link if there is one. Please never include sign-in credentials.`,
    href: '/services/web',
    label: 'Explore web development',
    phrases: [
      'maintenance',
      'update my website',
      'fix my website',
      'redesign',
      'existing website',
      'keep my site',
      'website support',
      'wordpress maintenance',
      'update my site',
      'improve my website',
    ],
    keywords: { maintenance: 3, redesign: 2, wordpress: 2 },
    minScore: 3,
  },
  {
    id: 'contact_channels',
    answer: `Email ${CONTACT.email.primary} (or ${CONTACT.email.secondary}), or message ${CONTACT.whatsapp.primary.display} on WhatsApp. Kerifem typically responds within ${CONTACT.responseTime}. For project enquiries, Request a Quote is the fastest route.`,
    href: '/contact',
    label: 'Contact Kerifem',
    phrases: [
      'contact',
      'how do i contact',
      'get in touch',
      'email you',
      'whatsapp',
      'phone number',
      'reach you',
      'speak to someone',
      'talk to you',
      'how to contact',
    ],
    keywords: { contact: 2, email: 2, whatsapp: 2, phone: 1 },
    minScore: 2,
  },
  {
    id: 'growthos_internal',
    answer: `GrowthOS is the owner's private internal workspace — CRM, pipeline, follow-up tasks and analytics for KERIFEM DIGITAL VENTURES. It is not a public product and there is no public demo. For project work, use Request a Quote instead.`,
    href: '/contact',
    label: 'Request a quote',
    phrases: [
      'growthos',
      'growth os',
      'growth dashboard',
      'internal dashboard',
      'your crm',
      'admin dashboard',
    ],
    keywords: { growthos: 3 },
    minScore: 3,
  },
  {
    id: 'currencies',
    answer: `Quotations and project prices are in United States dollars (USD). There are no hidden fees — the quote you approve is the price you pay, and support after delivery is agreed separately.`,
    href: '/services',
    label: 'See services',
    phrases: [
      'currency',
      'currencies',
      'usd',
      'dollars',
      'naira',
      'what currency',
      'which currency',
      'payment currency',
      'pay in',
    ],
    keywords: { currency: 3, usd: 1, dollar: 1 },
    minScore: 3,
  },
  {
    id: 'location_base',
    answer: `Kerifem is based in Nigeria and works remote-first, serving clients globally — including the US, Europe and the UK — over email, WhatsApp and video calls. Nigeria-based clients can meet in person where practical.`,
    href: '/contact',
    label: 'Contact Kerifem',
    phrases: [
      'where are you based',
      'where is kerifem',
      'where are you located',
      'location',
      'based in',
      'office',
      'address',
      'where do you work from',
      'country',
    ],
    keywords: { where: 2, based: 2, location: 2, office: 1, address: 1 },
    minScore: 2,
  },
  {
    id: 'hours_response',
    answer: `Kerifem typically responds within ${CONTACT.responseTime}. The fastest routes are Request a Quote (for project work) or WhatsApp (${CONTACT.whatsapp.primary.display}).`,
    href: '/contact',
    label: 'Contact Kerifem',
    phrases: [
      'response time',
      'how fast',
      'how quickly',
      'how long to respond',
      'when will you reply',
      'reply time',
      'turnaround',
    ],
    keywords: { response: 1, respond: 1, reply: 1, fast: 1 },
    minScore: 2,
  },
] as const;

export type IntentMatch = { intent: GuideIntentDefinition; score: number };

function scoreIntent(intent: GuideIntentDefinition, normalized: string, tokens: string[]) {
  let score = 0;
  for (const phrase of intent.phrases) {
    if (phrase.length <= 3) {
      if (tokens.includes(phrase)) score += 4;
      continue;
    }
    if (normalized.includes(phrase)) {
      score += 4;
      continue;
    }
    // Typo-tolerant phrase match: ignore stopwords and stop characters, then
    // require every remaining phrase token to appear (or near-match) in the query.
    const phraseTokens = phrase
      .split(' ')
      .map((token) => aliases[token] ?? token)
      .filter((token) => token.length > 1 && !PHRASE_STOP.has(token));
    if (
      phraseTokens.length >= 2 &&
      phraseTokens.every((pt) => tokens.some((qt) => qt === pt || isNearTypo(qt, pt)))
    )
      score += 4;
  }
  for (const [keyword, weight] of Object.entries(intent.keywords)) {
    if (tokens.includes(keyword)) score += weight;
    else if (tokens.some((token) => isNearTypo(token, keyword))) score += weight * 0.8;
  }
  return score;
}

export function classifyIntent(question: string): IntentMatch | null {
  const normalized = normalizeQuestion(question);
  if (!normalized) return null;
  const tokens = guideTokensFor(question);
  let best: IntentMatch | null = null;
  let runnerUp = 0;
  for (const intent of guideIntents) {
    const score = scoreIntent(intent, normalized, tokens);
    if (score > (best?.score ?? 0)) {
      runnerUp = best?.score ?? 0;
      best = { intent, score };
    } else if (score > runnerUp) {
      runnerUp = score;
    }
  }
  if (!best) return null;
  if (best.score < best.intent.minScore) return null;
  if (runnerUp > 0 && best.score < runnerUp + 1) {
    // Tie-break: the intent whose phrases fired exactly wins; otherwise refuse.
    return null;
  }
  return best;
}
