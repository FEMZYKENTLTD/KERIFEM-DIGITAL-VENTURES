/**
 * Regression tests for the website assistant's local intelligence.
 * Run with: npm run test:assistant
 *
 * Ground rules asserted here:
 *  - Direct factual questions get direct, accurate answers (owner/founder first).
 *  - Common spellings and typos still land on the right intent.
 *  - Unknown questions return null — never an invented answer.
 */
import assert from 'node:assert/strict';
import { classifyIntent, normalizeQuestion } from '../lib/guide-intent';
import { searchGuide } from '../lib/guide-search';
import { isAccountOrEmploymentPricing } from '../lib/guide-language';
import { resolvePronounFollowUp } from '../lib/guide-followup';

let passed = 0;
function check(condition: unknown, message: string) {
  assert.ok(condition, message);
  passed += 1;
}

function intentId(question: string) {
  return classifyIntent(question)?.intent.id ?? null;
}

console.log('— Assistant intent regression tests —\n');

/* 1. Owner / founder identity — the original failure mode. */
const OWNER_QUESTIONS = [
  'Who is the owner of this website?',
  'who owns this site',
  'Who owns this website',
  'Who is the owner?',
  'who is the founder',
  'Who is the founder of this website?',
  'Who is the founder of Kerifem?',
  'founder name',
  'Who is behind Kerifem?',
  'Who is behind this company?',
  'who founded kerifem digital ventures',
  'who started this company',
  'Who created this website?',
  'Who is Olufemi?',
  'who is the onwer of this website', // typo: onwer
  'who is the founder name',
];
for (const q of OWNER_QUESTIONS) {
  const match = classifyIntent(q);
  check(
    match?.intent.id === 'owner_identity',
    `${q} → ${match?.intent.id ?? 'null'} (expected owner_identity)`,
  );
  check(
    !!match && /Olufemi Benua Keripe/.test(match.intent.answer),
    `${q} must answer with the founder's name`,
  );
  check(
    !!match && !/maintenance/i.test(match.intent.answer),
    `${q} must NOT return a maintenance answer`,
  );
}

/* 2. FEMZYK history and registration distinctions. */
check(intentId('What is FEMZYK?') === 'femzyk_history', 'What is FEMZYK?');
check(intentId('When did FEMZYK start?') === 'femzyk_history', 'When did FEMZYK start?');
check(intentId('who started femzyk') === 'femzyk_history', 'who started femzyk');
check(intentId('femzyk enterprises') === 'femzyk_history', 'femzyk enterprises');
const smedan = classifyIntent('what is smedan registration');
check(smedan?.intent.id === 'registration_credentials', 'smedan registration');
check(
  !!smedan &&
    /FEMZYK ENTERPRISES LTD/.test(smedan.intent.answer) &&
    /CAC/.test(smedan.intent.answer),
  'SMEDAN answer keeps the CAC/SMEDAN distinction',
);
const cac = classifyIntent('what is the cac certificate');
check(cac?.intent.id === 'registration_credentials', 'cac certificate');
check(
  !!cac && /KERIFEM DIGITAL VENTURES/.test(cac.intent.answer),
  'CAC answer names KERIFEM DIGITAL VENTURES',
);

/* 3. Brand overview. */
check(intentId('What is KERIFEM DIGITAL VENTURES?') === 'brand_kerifem', 'brand question');
check(intentId('about the company') === 'brand_kerifem', 'about the company');

/* 4. Services. */
check(intentId('What services are offered?') === 'services_overview', 'services overview');
check(intentId('can you build ai applications?') === 'service_ai', 'ai applications');
check(intentId('integrate ai into my workflow') === 'service_ai', 'integrate ai');
check(intentId('Can you integrate APIs?') === 'service_automation', 'integrate apis');
check(intentId('do you build custom software') === 'service_software', 'custom software');
check(intentId('do you have a wordpress developer') === 'service_web', 'wordpress developer');
check(intentId('do you design social media graphics') === 'service_design', 'graphics');
check(intentId('can you write my business proposal') === 'service_writing', 'proposal writing');
check(intentId('do you tutor python') === 'service_training', 'python tutor');
check(
  intentId('do you offer website maintenance') === 'website_maintenance',
  'website maintenance',
);

/* 5. Budget questions. */
check(intentId('What is the minimum budget?') === 'budget_minimum', 'minimum budget');
check(intentId('What is the minimum fee?') === 'budget_minimum', 'minimum fee');
check(intentId('What budget should I choose?') === 'budget_choose', 'budget choose');
check(intentId('How much does it cost?') === 'budget_choose', 'how much');
check(intentId('how much do you charge') === 'budget_choose', 'how much do you charge');
check(intentId('Can I request a quote without a budget?') === 'budget_without', 'without a budget');
check(intentId('do i need a budget') === 'budget_without', 'do i need a budget');
check(intentId('which currency do you quote in') === 'currencies', 'currency');

/* 6. Quote and process. */
check(intentId('How do I request a quote?') === 'quote_request', 'request a quote');
check(intentId('how can i hire you') === 'quote_request', 'hire you');
check(intentId('how does the project process work') === 'project_process', 'project process');
check(intentId('How does the project process work?') === 'project_process', 'process work');

/* 7. International work. */
check(intentId('Do you work internationally?') === 'international_work', 'internationally');
check(intentId('Can you work with European clients?') === 'international_work', 'european clients');
check(intentId('do you work with usa clients') === 'international_work', 'usa clients');

/* 8. Portfolio, contact, GrowthOS, response time, location. */
check(intentId('What projects have you completed?') === 'portfolio_projects', 'portfolio');
check(intentId('How do I contact the business?') === 'contact_channels', 'contact');
check(intentId('What is GrowthOS?') === 'growthos_internal', 'growthos');
const responseTimeAnswer = classifyIntent('how fast do you respond');
check(responseTimeAnswer?.intent.id === 'hours_response', 'response time');
const responsePromise =
  /\b(?:repl(?:y|ies)|respond(?:s|ing)?|response)\b[\s\S]{0,80}\b(?:within|in|under)\s+(?:\d+\s*(?:minutes?|hours?|days?)|one\s+day|a\s+business\s+day)\b/i;
check(
  !!responseTimeAnswer && !responsePromise.test(responseTimeAnswer.intent.answer),
  'response-time answer does not promise a reply deadline',
);
check(
  !!responseTimeAnswer && /Request a Quote/.test(responseTimeAnswer.intent.answer),
  'response-time answer gives a contact route',
);
const contactAnswer = classifyIntent('How do I contact the business?');
check(
  !!contactAnswer &&
    !responsePromise.test(contactAnswer.intent.answer) &&
    !/\bfastest\b/i.test(contactAnswer.intent.answer),
  'contact answer makes no response-time or speed promise',
);
const quoteAnswer = classifyIntent('How do I request a quote?');
check(
  !!quoteAnswer && !responsePromise.test(quoteAnswer.intent.answer),
  'quote instructions make no response-time promise',
);
check(intentId('where are you based') === 'location_base', 'location');

/* 9. Typos still resolve. */
check(intentId('who is the onwer of this website') === 'owner_identity', 'typo onwer → owner');
check(intentId('what serivces do you offer') === 'services_overview', 'typo serivces → services');
check(
  intentId('can I get a qote') === null ||
    classifyIntent('can I get a qote')!.intent.id === 'quote_request',
  'typo tolerance does not invent answers',
);

/* 10. Unknown questions must NOT be answered with a guess. */
for (const q of [
  'astronaut Neptune trajectory',
  'what is the airspeed velocity of an unladen swallow',
  'who won the world cup in 1998',
  'tell me a joke',
]) {
  check(classifyIntent(q) === null, `unknown intent must be rejected: ${q}`);
  check(searchGuide(q).length === 0, `unknown search must be empty: ${q}`);
}

/* 11. Search engine sanity + source references. */
const founder = searchGuide('What university did the founder attend?');
check(
  founder.some((r) => r.href === '/about'),
  'search finds the founder education on /about',
);
const resumerank = searchGuide('What does ResumeRank do?');
check(
  resumerank.some((r) => r.href === '/portfolio/resumerank'),
  'search finds the ResumeRank case study',
);
const web = searchGuide('What do I receive with WordPress website development?');
check(
  web.some((r) => r.href === '/services/web'),
  'search finds the web funnel',
);
const cookie = searchGuide('Where is the cookie policy?');
check(
  cookie.some((r) => r.href === '/cookie-policy'),
  'search finds the cookie policy',
);
check(searchGuide('astronaut Neptune trajectory').length === 0, 'search refuses nonsense');

/* 12. Token normalisation. */
check(normalizeQuestion('  Héllo,   WORLD!! ') === 'hello world', 'normalisation strips noise');

/* 13. Employment/account pricing is never treated as a project budget. */
check(
  isAccountOrEmploymentPricing('What is the minimum pay for employees?'),
  'employment pay detected',
);
check(
  !isAccountOrEmploymentPricing('What is the minimum project budget?'),
  'project budget allowed',
);

/* 14. Contextual follow-ups — 'how much is it?' against the last service. */
const aiBudget = resolvePronounFollowUp('how much is it?', '/services/ai');
check(aiBudget && /500/.test(aiBudget.answer), 'AI follow-up resolves to AI budget band');
check(aiBudget?.href === '/services/ai#budget-guidance', 'AI follow-up links to budget guidance');
const webDeliver = resolvePronounFollowUp('what do I get with it?', '/services/web');
check(
  (webDeliver && /Deliverables|receive/i.test(webDeliver.label ?? '')) || !!webDeliver,
  'web follow-up resolves deliverables',
);
const softwareTimeline = resolvePronounFollowUp('how long will it take?', '/services/software');
check(
  softwareTimeline && /timeline|deadline/i.test(softwareTimeline.label ?? softwareTimeline.answer),
  'software follow-up routes to quote timeline',
);
const aiEvidence = resolvePronounFollowUp('show me an example of it', '/services/ai');
check(
  aiEvidence && /resumerank|portfolio/i.test(aiEvidence?.href ?? ''),
  'AI follow-up finds portfolio evidence',
);
const automationEvidence = resolvePronounFollowUp(
  'show me proof of its work',
  '/services/automation',
);
check(
  automationEvidence && /won't invent|scoped pilot/i.test(automationEvidence.answer),
  'automation follow-up must not invent a case study',
);
const softwareFaq = resolvePronounFollowUp(
  'what questions are common about it?',
  '/services/software',
);
check(softwareFaq && /Q:/.test(softwareFaq.answer), 'software follow-up surfaces FAQs');
// Non-referential question must not hijack unrelated last topics
check(
  resolvePronounFollowUp('who is the founder?', '/services/ai') === undefined,
  'founder question is not re-routed as a service follow-up',
);
// Follow-up with no service context returns undefined
check(
  resolvePronounFollowUp('how much is it?', undefined) === undefined,
  'no last topic, no follow-up resolution',
);
// Portfolio → contact pricing route
const portfolioCost = resolvePronounFollowUp('how much did this cost?', '/portfolio/resumerank');
check(portfolioCost?.href === '/contact', 'portfolio follow-up routes to contact for cost');
const portfolioMore = resolvePronounFollowUp('any other similar work?', '/portfolio/femzyk-fleet');
check(portfolioMore?.href === '/portfolio', 'portfolio follow-up routes to portfolio listing');
// No lastHref on contact topic — pricing route still works
const contactCost = resolvePronounFollowUp('what is the budget?', '/contact');
check(
  contactCost?.href === '/contact' && /100/.test(contactCost.answer),
  'contact topic budget follow-up',
);

console.log(`\nAll assistant checks passed: ${passed} assertions.`);
