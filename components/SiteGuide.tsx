'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { usePathname } from 'next/navigation';
import Link from 'next/link';
import { MessageCircle, X } from 'lucide-react';
import { classifyIntent } from '@/lib/guide-intent';
import { searchGuide, type GuideResult } from '@/lib/guide-search';
import { serviceDetails } from '@/lib/service-details';
import { services } from '@/lib/services';
import { isAccountOrEmploymentPricing } from '@/lib/guide-language';
import { resolvePronounFollowUp } from '@/lib/guide-followup';

const serviceAliases = {
  software: 'desktop application internal tool approvals spreadsheet permissions',
  web: 'website wordpress wordpress site ecommerce storefront landing page responsive mobile publishing',
  ai: 'ai model prompt extraction evaluation human review',
  automation: 'api webhook integration sync synchronise synchronize retry duplicate reports',
  design: 'graphics canva branding banner slides campaign',
  writing: 'copywriting ghostwriting technical documentation handover writing',
  training: 'training lessons exercises teaching coaching learn',
} as const;

const serviceTopics = services.map(([slug, name, , summary, outcome, , examples]) => ({
  slug,
  terms: `${name} ${examples.join(' ')} ${serviceAliases[slug]}`,
  answer: `${summary} ${outcome} Examples: ${examples.slice(0, 3).join('; ')}.`,
  href: `/services/${slug}`,
  label: `Explore ${name}`,
}));

function serviceAnswer(question: string, href?: string): GuideAnswer | undefined {
  const service = serviceTopics.find((topic) => topic.href === href);
  if (!service) return;
  const [, discovery, method, deliverables, example] = serviceDetails[service.slug];
  const parts = [];
  if (/\b(deliverables?|receive|get|included|handover|provide)\b/i.test(question))
    parts.push(`What you receive: ${deliverables}`);
  if (/\b(discovery|require|requirements|need from me|prepare|start)\b/i.test(question))
    parts.push(`Getting started: ${discovery}`);
  if (/\b(how|approach|process|test|testing|work|handle|steps)\b/i.test(question))
    parts.push(method);
  if (/\b(examples?|use cases?|suitable)\b/i.test(question)) parts.push(`Example: ${example}`);
  return parts.length ? { ...service, answer: parts.join('\n\n') } : undefined;
}
type GuideAnswer = { answer: string; href?: string; label?: string; related?: GuideResult[] };

export default function SiteGuide() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [history, setHistory] = useState<{ question: string; response: GuideAnswer }[]>([]);
  const [lastTopic, setLastTopic] = useState<GuideAnswer>();
  const [thinking, setThinking] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const log = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [history]);
  if (pathname.startsWith('/admin') || pathname.startsWith('/contact/thank-you')) return null;

  function composeResponse(query: string): GuideAnswer {
    const sensitive =
      /\b[^\s@]+@[^\s@]+\.[^\s@]+\b|(?:\d[\s().+-]*){7,}|\b(?:password|passcode|secret key|api key)\b/i.test(
        query,
      );
    const privatePricing = isAccountOrEmploymentPricing(query);
    if (sensitive)
      return {
        answer:
          'Please don’t enter contact details, passwords, or sensitive information here. Use the quote form for project enquiries.',
        href: '/contact',
        label: 'Open private enquiry form',
      };
    if (privatePricing)
      return {
        answer:
          'I can explain public project pricing, but I can’t confirm pay, invoice amounts, or payment terms for a specific situation.',
        href: '/contact',
        label: 'Ask Kerifem directly',
      };

    // 1) Direct intent answers — the most trustworthy path.
    const intentMatch = classifyIntent(query);
    const serviceId = intentMatch?.intent.id.replace(/^service_/, '');
    const serviceContextual =
      intentMatch && serviceId && serviceId !== intentMatch.intent.id
        ? serviceAnswer(query, `/services/${serviceId}`)
        : !intentMatch
          ? serviceAnswer(query, lastTopic?.href ?? pathname)
          : undefined;
    if (intentMatch) {
      const { intent } = intentMatch;
      return {
        answer: serviceContextual?.answer ?? intent.answer,
        href: intent.href,
        label: intent.label,
      };
    }
    if (serviceContextual) return serviceContextual;

    // 1.5) Contextual follow-up — "how much is it?" against the last service/topic.
    const followUp = resolvePronounFollowUp(query, lastTopic?.href);
    if (followUp) return followUp;

    // 2) BM25 knowledge search over published content.
    const [primary, ...related] = searchGuide(query, 3);
    if (primary)
      return {
        answer: primary.answer,
        href: primary.href,
        label: `Source: ${primary.title}`,
        related,
      };

    // 3) Follow-up in the flow of the conversation.
    if (/\b(more|next|start|proceed|details)\b/i.test(query) && lastTopic)
      return {
        answer:
          'Start with the page for the topic we were discussing. When you’re ready, share your goal, timeline, and relevant requirements through Request a Quote.',
        href: lastTopic.href,
        label: lastTopic.label,
      };

    // 4) Honest fallback — never invent an answer.
    return {
      answer:
        'I couldn’t find a reliable answer to that on the website. I can help with services, pricing, budget bands, the quote process, FEMZYK and KERIFEM, projects, or contact details — for anything else, please ask Kerifem directly.',
      href: '/contact',
      label: 'Ask Kerifem directly',
    };
  }

  function ask(question: string) {
    const query = question.trim();
    if (!query || thinking) return;
    setThinking(true);
    // Brief visible typing feedback, then the deterministic local answer.
    window.setTimeout(() => {
      try {
        const response = composeResponse(query);
        const sensitive =
          /\b[^\s@]+@[^\s@]+\.[^\s@]+\b|(?:\d[\s().+-]*){7,}|\b(?:password|passcode|secret key|api key)\b/i.test(
            query,
          );
        if (!sensitive && response.href) setLastTopic(response);
        setHistory((previous) => [
          ...previous.slice(-11),
          { question: sensitive ? 'Sensitive details omitted' : query, response },
        ]);
        setDraft('');
      } catch (error) {
        console.error('[SiteGuide] Failed to compose answer', error);
        setHistory((previous) => [
          ...previous.slice(-11),
          {
            question: query,
            response: {
              answer:
                'Something went wrong while searching the site guide. Please try again, or ask Kerifem directly.',
              href: '/contact',
              label: 'Ask Kerifem directly',
            },
          },
        ]);
        setDraft('');
      } finally {
        setThinking(false);
      }
    }, 240);
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    ask(draft);
  }
  function close() {
    setOpen(false);
    trigger.current?.focus();
  }

  return (
    <aside className="kv-guide" aria-label="Website help">
      {open && (
        <section
          id="kv-guide-panel"
          className="kv-guide-panel"
          aria-labelledby="kv-guide-title"
          onKeyDown={(event) => {
            if (event.key === 'Escape') close();
          }}
        >
          <header>
            <div>
              <strong id="kv-guide-title">Kerifem site guide</strong>
              <p>Instant answers from the website</p>
            </div>
            <button type="button" onClick={close} aria-label="Close site guide">
              <X size={20} />
            </button>
          </header>
          <div className="kv-guide-log" role="log" aria-live="polite" ref={log}>
            <p>
              Ask about services, pricing, or how to request a quote. Please don’t share personal or
              confidential details.
            </p>
            {history.map(({ question, response }, index) => (
              <div key={index}>
                <p className="kv-guide-question">{question}</p>
                <p>{response.answer}</p>
                {response.href && (
                  <Link href={response.href} onClick={() => setOpen(false)}>
                    {response.label}
                  </Link>
                )}
                {Boolean(response.related?.length) && (
                  <details>
                    <summary>Other matching pages</summary>
                    <ul>
                      {response.related?.map((result) => (
                        <li key={result.href}>
                          <Link href={result.href} onClick={() => setOpen(false)}>
                            {result.title}
                          </Link>
                          <p>{result.answer}</p>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </div>
            ))}
            {thinking && (
              <div className="kv-guide-thinking" role="status" aria-live="polite">
                <span />
                <span />
                <span />
                <span className="sr-only">Searching the website…</span>
              </div>
            )}
          </div>
          {history.length === 0 && (
            <div className="kv-guide-prompts">
              {[
                'Who owns this website?',
                'What services are offered?',
                'How do I request a quote?',
                'What budget should I choose?',
              ].map((question) => (
                <button type="button" key={question} onClick={() => ask(question)}>
                  {question}
                </button>
              ))}
            </div>
          )}
          <form onSubmit={submit}>
            <input
              ref={input}
              value={draft}
              maxLength={240}
              onChange={(event) => setDraft(event.target.value)}
              aria-label="Your question"
              placeholder="Ask about Kerifem…"
            />
            <button disabled={!draft.trim() || thinking}>{thinking ? '…' : 'Send'}</button>
          </form>
          <footer>
            <small>Website guide · chat stays in this tab</small>
            <button
              type="button"
              onClick={() => {
                setHistory([]);
                setLastTopic(undefined);
                setDraft('');
                input.current?.focus();
              }}
            >
              Clear chat
            </button>
          </footer>
        </section>
      )}
      <button
        type="button"
        ref={trigger}
        className="kv-guide-toggle"
        aria-expanded={open}
        aria-controls={open ? 'kv-guide-panel' : undefined}
        onClick={() => (open ? close() : setOpen(true))}
      >
        <MessageCircle size={20} aria-hidden="true" /> Site help
      </button>
    </aside>
  );
}
