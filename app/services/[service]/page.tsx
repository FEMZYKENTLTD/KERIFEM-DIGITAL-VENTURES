import type React from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { services } from '@/lib/services';
import { serviceDetails } from '@/lib/service-details';
import { serviceExpanded } from '@/lib/service-expanded';
import { serviceFunnel } from '@/lib/service-funnel';
import { serviceThemes } from '@/lib/service-themes';
import ServiceMotif from '@/components/ServiceMotif';
import { pageMetadata } from '@/lib/metadata';
import { SITE_URL } from '@/lib/site';

type Props = { params: Promise<{ service: string }> };
export const generateStaticParams = () => services.map(([service]) => ({ service }));
function findService(slug: string) {
  const service = services.find(([id]) => id === slug);
  if (!service) notFound();
  return service;
}
export async function generateMetadata({ params }: Props) {
  const [id, , title, copy] = findService((await params).service);
  return pageMetadata(title, copy, `/services/${id}`);
}
export default async function ServiceDetail({ params }: Props) {
  const [id, label, title, copy, value, tools, items] = findService((await params).service);
  const [promise, discovery, delivery, output, example] = serviceDetails[id];
  const funnel = serviceFunnel[id];
  const theme = serviceThemes[id];
  const sec = (n: number) => String(n - (funnel.evidence.length ? 0 : 1)).padStart(2, '0');
  const serviceJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Service',
    name: title,
    serviceType: label,
    description: copy,
    provider: {
      '@type': 'Organization',
      name: 'KERIFEM DIGITAL VENTURES',
      url: SITE_URL || 'https://kerifem-digital-ventures.vercel.app',
    },
    areaServed: ['US', 'EU', 'NG', 'Worldwide'],
  };
  const faqJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: funnel.faqs.map(({ q, a }) => ({
      '@type': 'Question',
      name: q,
      acceptedAnswer: { '@type': 'Answer', text: a },
    })),
  };
  return (
    <div className="kv-bottom">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(serviceJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }}
      />
      <header
        className="svc-hero"
        style={
          {
            '--svc-accent': theme.accent,
            '--svc-accent-soft': theme.accentSoft,
            '--svc-glow': theme.glow,
            '--svc-signal': `'${theme.signal}'`,
          } as React.CSSProperties
        }
      >
        <div className="svc-hero-inner">
          <div>
            <Link className="svc-back" href="/services">
              ← All services
            </Link>
            <p className="svc-env-kicker">{theme.environment}</p>
            <h1>{title}</h1>
            <p className="svc-hero-copy">{copy}</p>
            <div className="svc-hero-actions">
              <Link className="kv-button" href={`/contact?service=${id}`}>
                Discuss your project →
              </Link>
              <span className="svc-budget-chip">Indicative: {funnel.budgetBand} USD</span>
            </div>
          </div>
          <div className="svc-motif-panel">
            <ServiceMotif id={id} />
          </div>
        </div>
      </header>

      <div className="kv-wrap">
        <section className="kv-section" aria-labelledby="problems" data-reveal>
          <p className="kv-label">01 / WHO THIS IS FOR</p>
          <h2 id="problems">Problems we solve</h2>
          <ul className="kv-grid mt-6" role="list">
            {funnel.problems.map((problem) => (
              <li key={problem} className="kv-card">
                {problem}
              </li>
            ))}
          </ul>
        </section>

        <section className="kv-service" data-reveal>
          <div>
            <p className="kv-label">02 / WHAT THIS SOLVES</p>
            <h2>{promise}</h2>
            <p>{value}</p>
            <p>
              <strong>Example:</strong> {example}
            </p>
          </div>
          <div className="kv-card">
            <h3>What we can help with</h3>
            <ul>
              {items.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
            <p className="kv-stack">{tools}</p>
          </div>
        </section>

        <section className="kv-section" aria-labelledby="deliverables" data-reveal>
          <p className="kv-label">03 / WHAT YOU RECEIVE</p>
          <h2 id="deliverables">Deliverables &amp; outcomes</h2>
          <div className="kv-grid mt-6">
            <article className="kv-card">
              <h3>Deliverables</h3>
              <ul>
                {funnel.deliverables.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </article>
            <article className="kv-card">
              <h3>What changes for you</h3>
              <ul>
                {funnel.benefits.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </article>
          </div>
        </section>

        <section className="kv-section" data-reveal>
          <p className="kv-label">04 / HOW WE COME IN</p>
          <h2>From brief to handover</h2>
          <div className="kv-grid mt-6">
            {[
              ['Understand the need', discovery],
              ['Do the work', delivery],
              ['What you receive', output],
            ].map(([heading, text]) => (
              <article key={heading} className="kv-card">
                <h3>{heading}</h3>
                <p>{text}</p>
              </article>
            ))}
          </div>
        </section>

        {funnel.evidence.length > 0 && (
          <section className="kv-section" aria-labelledby="evidence" data-reveal>
            <p className="kv-label">05 / PROOF, NOT PROMISES</p>
            <h2 id="evidence">Relevant work</h2>
            <div className="kv-grid mt-6">
              {funnel.evidence.map((item) => (
                <Link key={item.id} href={`/portfolio/${item.id}`} className="kv-card">
                  <h3>{item.title}</h3>
                  <p>{item.note}</p>
                  <span className="kv-text-link">Read the case →</span>
                </Link>
              ))}
            </div>
          </section>
        )}

        <section className="kv-section" aria-labelledby="service-depth" data-reveal>
          <p className="kv-label">{sec(6)} / A CLOSER LOOK</p>
          <h2 id="service-depth">What this service can mean for you</h2>
          <p className="mt-5 max-w-3xl">{serviceExpanded[id].introduction}</p>
          <div className="kv-grid mt-6">
            {serviceExpanded[id].sections.map(({ title: heading, text }) => (
              <article key={heading} className="kv-card">
                <h3>{heading}</h3>
                <p>{text}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="kv-section" aria-labelledby="budget-guidance" data-reveal>
          <p className="kv-label">{sec(7)} / BUDGET GUIDANCE</p>
          <h2 id="budget-guidance">Indicative starting point</h2>
          <div className="kv-split mt-6">
            <p className="text-3xl font-semibold">
              {funnel.budgetBand} <span className="align-middle text-base font-normal">USD</span>
            </p>
            <div>
              <p>{funnel.budgetNote}</p>
              <p className="mt-3">
                Bands are scoping aids, not fixed packages and not a quote. Final figures are agreed
                per project after a short brief. See the full{' '}
                <Link className="kv-text-link" href="/contact">
                  budget bands on the quote form
                </Link>
                .
              </p>
            </div>
          </div>
        </section>

        <section className="kv-section" aria-labelledby="service-faq" data-reveal>
          <p className="kv-label">{sec(8)} / QUESTIONS</p>
          <h2 id="service-faq">Frequently asked questions</h2>
          <div className="mt-6 grid gap-4">
            {funnel.faqs.map(({ q, a }) => (
              <details key={q} className="kv-card">
                <summary className="cursor-pointer font-semibold">{q}</summary>
                <p className="mt-3">{a}</p>
              </details>
            ))}
          </div>
        </section>

        <section className="kv-section kv-split" data-reveal>
          <div>
            <p className="kv-label">{sec(9)} / NEXT STEP</p>
            <h2>Get a scoped quote</h2>
          </div>
          <div>
            <p>
              Tell us what you need, your timeline and your budget. Focused engagements start at
              $100 USD; we quote based on the agreed scope. Campaign links to this page carry their
              UTM parameters straight into the enquiry, so you will always know which message
              brought you here.
            </p>
            <Link className="kv-button" href={`/contact?service=${id}`}>
              Request a Quote →
            </Link>
          </div>
        </section>
      </div>
      <nav aria-label="Other services" className="kv-links kv-wrap mt-8">
        {services
          .filter(([slug]) => slug !== id)
          .map(([slug, name]) => (
            <Link key={slug} href={`/services/${slug}`}>
              {name}
            </Link>
          ))}
      </nav>
    </div>
  );
}
