/**
 * Contextual follow-up resolution for the site guide.
 *
 * When a visitor asks a referential question ("how much is it?", "what does that include?"),
 * resolve it against the service they were most recently looking at — the `href` of the last
 * topic the guide showed. Deterministic and offline; never invents a price or a claim.
 */
import { services } from './services';
import { serviceFunnel } from './service-funnel';

export type FollowUp = { answer: string; href?: string; label?: string };

export function resolvePronounFollowUp(question: string, lastHref?: string): FollowUp | undefined {
  if (!lastHref) return undefined;
  const serviceHref = /^\/services\/([a-z-]+)$/.exec(lastHref);
  if (serviceHref) {
    const slug = serviceHref[1];
    const funnel = serviceFunnel[slug];
    const service = services.find(([id]) => id === slug);
    if (!funnel || !service) return undefined;
    const [id, name] = service;
    const q = question.toLowerCase();
    const referential =
      /\b(it|this|that|they|them|those|this one|that one)\b/.test(q) ||
      /^(and|but|so|then|what about|how about|also)\b/.test(q);

    if (/how much|cost|price|pricing|budget|rate|fee|quote|charge/.test(q))
      return {
        answer: `${name} typically starts around ${funnel.budgetBand} USD. ${funnel.budgetNote}`,
        href: `/services/${id}#budget-guidance`,
        label: `Budget guidance for ${name}`,
      };
    if (/how long|timeline|deadline|turnaround|delivery time|when will/.test(q))
      return {
        answer: `Timelines for ${name} are agreed per project and depend on scope, dependencies and review speed. Share your deadline in the quote form and we will confirm an honest estimate — we do not pad or invent schedules.`,
        href: `/contact?service=${id}`,
        label: `Discuss your ${name} timeline`,
      };
    if (/deliver|receive|get|included|handover|what do i|package/.test(q))
      return {
        answer: `What you receive for ${name}:\n${funnel.deliverables.map((d) => `- ${d}`).join('\n')}`,
        href: `/services/${id}`,
        label: `Full ${name} details`,
      };
    if (/faq|frequently|common question|question|ask/.test(q))
      return {
        answer: funnel.faqs
          .slice(0, 3)
          .map((f) => `Q: ${f.q}\nA: ${f.a}`)
          .join('\n\n'),
        href: `/services/${id}`,
        label: `All ${name} FAQs`,
      };
    if (/example|portfolio|case stud|proof|done before|worked with|previous/.test(q))
      return funnel.evidence.length
        ? {
            answer: `Relevant work for ${name}:\n${funnel.evidence.map((e) => `- ${e.title}: ${e.note}`).join('\n')}`,
            href: `/portfolio/${funnel.evidence[0].id}`,
            label: `See ${funnel.evidence[0].title}`,
          }
        : {
            answer: `No public case study exists for ${name} yet — we won't invent one. A scoped pilot or a short call about similar past work is the honest evidence.`,
            href: `/contact?service=${id}`,
            label: 'Discuss your project',
          };
    if (referential)
      return {
        answer: `${name}: ${funnel.deliverables[0]}. Shall I point you at the full details?`,
        href: `/services/${id}`,
        label: `Explore ${name}`,
      };
    return undefined;
  }

  // Follow-ups after a portfolio case study: refer back to work, not to services.
  if (/^\/portfolio\//.test(lastHref)) {
    const q = question.toLowerCase();
    if (/how much|cost|price|budget/.test(q))
      return {
        answer:
          'Portfolio pieces are demonstrations of capability, not price lists. Costs depend on your scope — band guidance starts at $100 USD for focused tasks.',
        href: '/contact',
        label: 'Get a scoped quote',
      };
    if (/more|similar|other work|source|repo/.test(q))
      return {
        answer:
          'Every case study links its source where a public repository exists. More work is listed on the portfolio page.',
        href: '/portfolio',
        label: 'Browse the portfolio',
      };
    return undefined;
  }

  // Follow-ups after a contact/pricing topic: route to the form.
  if (lastHref === '/contact') {
    const q = question.toLowerCase();
    if (/how much|cost|price|budget|rate|fee|quote/.test(q))
      return {
        answer:
          'Focused engagements start at $100 USD and bands scale to $10,000+ for extensive engagements. Final figures are agreed per project after a short brief.',
        href: '/contact',
        label: 'Request a Quote',
      };
    return undefined;
  }

  return undefined;
}
