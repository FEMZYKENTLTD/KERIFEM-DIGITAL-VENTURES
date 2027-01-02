import type React from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { services } from '@/lib/services';
import { serviceDetails } from '@/lib/service-details';
import { serviceExpanded } from '@/lib/service-expanded';
import { serviceFunnel } from '@/lib/service-funnel';
import { serviceThemes } from '@/lib/service-themes';
import ServiceMotif from '@/components/ServiceMotif';
import ServicePricing from '@/components/ServicePricing';
import { pageMetadata } from '@/lib/metadata';
import { SITE_URL } from '@/lib/site';
import { breadcrumbSchema } from '@/lib/schema';
import JsonLd from '@/components/seo/JsonLd';

// Must read SITE_URL at request time (server-side env var), so no prerender.
export const dynamic = 'force-dynamic';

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
  const [promise, , , , example] = serviceDetails[id];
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
      <JsonLd
        data={breadcrumbSchema([
          { name: 'Home', href: '/' },
          { name: 'Services', href: '/services' },
          { name: label, href: `/services/${id}` },
        ])}
      />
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
            <p className="svc-env-kicker">
              {label} <span aria-hidden="true">·</span> {theme.environment}
            </p>
            <h1>{funnel.headline}</h1>
            <p className="svc-hero-audience">
              <strong>For:</strong> {funnel.audience}
            </p>
            <p className="svc-hero-copy">{funnel.offer}</p>
            <div className="svc-hero-actions">
              <Link className="kv-button" href={`/contact?service=${id}`}>
                {funnel.heroCta} →
              </Link>
              <Link className="kv-text-link svc-secondary-cta" href="#service-process">
                See how we work ↓
              </Link>
              <div className="svc-hero-pricing">
                <ServicePricing budgetBand={funnel.budgetBand} compact serviceLabel={label} />
                <p className="svc-price-caveat">
                  Indicative USD planning band, not a fixed quote. Final scope and fee are confirmed
                  in writing.
                </p>
              </div>
            </div>
          </div>
          <figure className="svc-hero-visual">
            <div className="svc-motif-panel">
              <ServiceMotif id={id} />
            </div>
            <figcaption>
              Conceptual service illustration — not a client screenshot, delivered result or
              performance claim.
            </figcaption>
          </figure>
        </div>
      </header>

      <div className="kv-wrap">
        <section className="kv-section" aria-labelledby="problems" data-reveal>
          <p className="kv-label">01 / WHO THIS IS FOR</p>
          <h2 id="problems">Problems we solve</h2>
          <p className="mt-3 max-w-3xl text-fog">{funnel.audience}</p>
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
            <p className="kv-label">02 / THE OFFER</p>
            <h2>{promise}</h2>
            <p>{value}</p>
            <p>
              <strong>Example starting point:</strong> {example}
            </p>
            <p className="svc-service-offer">{funnel.offer}</p>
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
          <h2 id="deliverables">Deliverables &amp; potential outcomes</h2>
          <div className="kv-grid mt-6">
            <article className="kv-card">
              <h3>Scoped deliverables</h3>
              <ul>
                {funnel.deliverables.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </article>
            <article className="kv-card">
              <h3>Potential benefits</h3>
              <p className="mt-2 text-sm text-fog">
                Possible benefits depend on the agreed scope, available inputs and project context.
                They are not guaranteed results.
              </p>
              <ul>
                {funnel.benefits.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </article>
          </div>
        </section>

        <section className="kv-section" aria-labelledby="service-process" data-reveal>
          <p className="kv-label">04 / HOW THE ENGAGEMENT WORKS</p>
          <h2 id="service-process">From first brief to handover</h2>
          <p className="mt-3 max-w-3xl text-fog">
            Scope, fee and schedule are written down for your approval before paid delivery begins.
            Any chargeable discovery is agreed separately.
          </p>
          <ol className="kv-grid mt-6">
            {funnel.process.map(({ title: stepTitle, description }, index) => (
              <li key={stepTitle} className="kv-card svc-process-card">
                <p className="kv-label">STEP {String(index + 1).padStart(2, '0')}</p>
                <h3>{stepTitle}</h3>
                <p>{description}</p>
              </li>
            ))}
          </ol>
        </section>

        {funnel.evidence.length > 0 && (
          <section className="kv-section" aria-labelledby="evidence" data-reveal>
            <p className="kv-label">05 / RELEVANT WORK</p>
            <h2 id="evidence">Project evidence, with context</h2>
            <p className="mt-3 max-w-3xl text-fog">
              These are portfolio captures of selected work, not testimonials or promises of
              customer results. Each image is described in its own context below.
            </p>
            <div className="kv-grid mt-6">
              {funnel.evidence.map((item) => (
                <article key={item.title} className="kv-card svc-evidence-card">
                  {item.image && item.imageWidth && item.imageHeight ? (
                    <Link href={item.href} className="svc-evidence-image-link">
                      <div
                        className="svc-evidence-image"
                        style={{ aspectRatio: `${item.imageWidth} / ${item.imageHeight}` }}
                      >
                        <Image
                          src={item.image}
                          alt={item.imageAlt ?? ''}
                          width={item.imageWidth}
                          height={item.imageHeight}
                          sizes="(max-width: 760px) 92vw, (max-width: 1100px) 44vw, 380px"
                        />
                      </div>
                    </Link>
                  ) : null}
                  <div className="svc-evidence-content">
                    <h3>
                      <Link href={item.href}>{item.title}</Link>
                    </h3>
                    {item.caption ? <p className="svc-evidence-caption">{item.caption}</p> : null}
                    <p>{item.note}</p>
                    <Link className="kv-text-link" href={item.href}>
                      View the portfolio entry →
                    </Link>
                  </div>
                </article>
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

        <section className="kv-section" aria-labelledby="service-timeline" data-reveal>
          <p className="kv-label">{sec(7)} / INDICATIVE TIMELINE</p>
          <h2 id="service-timeline">A planning window, not a promise</h2>
          <article className="kv-card svc-timeline-card mt-6">
            <p className="svc-timeline-range">{funnel.timeline.range}</p>
            <p>{funnel.timeline.context}</p>
          </article>
        </section>

        <section className="kv-section" aria-labelledby="budget-guidance" data-reveal>
          <p className="kv-label">{sec(8)} / SERVICE PRICING</p>
          <h2 id="budget-guidance">Pricing and scope</h2>
          <p className="mt-3 max-w-3xl">{funnel.budgetNote}</p>
          <ServicePricing budgetBand={funnel.budgetBand} serviceLabel={label} />
          <p className="mt-3 max-w-3xl text-fog">
            Displayed USD ranges are planning bands rather than fixed packages or quotes. The final
            fee, assumptions, exclusions and schedule are agreed in writing before work begins.
          </p>
        </section>

        <section className="kv-section" aria-labelledby="service-faq" data-reveal>
          <p className="kv-label">{sec(9)} / SERVICE QUESTIONS</p>
          <h2 id="service-faq">Frequently asked questions</h2>
          <div className="mt-6 grid gap-4">
            {funnel.faqs.map(({ q, a }) => (
              <details key={q} className="kv-card svc-faq">
                <summary className="cursor-pointer font-semibold">{q}</summary>
                <p className="mt-3">{a}</p>
              </details>
            ))}
          </div>
        </section>

        <section className="kv-section kv-split" data-reveal>
          <div>
            <p className="kv-label">{sec(10)} / NEXT STEP</p>
            <h2>{funnel.finalCtaHeading}</h2>
          </div>
          <div>
            <p>{funnel.finalCtaCopy}</p>
            <Link className="kv-button" href={`/contact?service=${id}`}>
              {funnel.heroCta} →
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
