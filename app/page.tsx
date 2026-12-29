import type React from 'react';
import { faq, processSteps } from '@/lib/commercial';
import Link from 'next/link';
import { ArrowRight, ChevronDown, Globe2, Sparkles } from 'lucide-react';
import { Capabilities, Quote, SectionTitle, Work } from '@/components/Corporate';
import Image from 'next/image';
import ImmersiveScene from '@/components/ImmersiveScene';
import StudioImageParallax from '@/components/StudioImageParallax';
import ServicePricing from '@/components/ServicePricing';
import ServicePriceGrid from '@/components/ServicePriceGrid';
import { OVERALL_SERVICE_BUDGET_BAND } from '@/lib/service-pricing';
import { pageMetadata } from '@/lib/metadata';

export const dynamic = 'force-dynamic';

export const metadata = pageMetadata(
  'Digital Solutions & Intelligent Systems',
  'KERIFEM DIGITAL VENTURES builds custom software, websites, AI integrations, API automation and digital design for businesses and teams worldwide.',
  '/',
);

const homeServiceLinks = [
  ['Software', 'software'],
  ['Web', 'web'],
  ['AI & Automation', 'ai'],
  ['Design', 'design'],
  ['Writing', 'writing'],
  ['Training', 'training'],
] as const;

export default function HomePage() {
  return (
    <>
      <section className="studio-hero" aria-labelledby="hero-title">
        <div className="studio-hero-space" aria-hidden="true">
          <div className="studio-aurora studio-aurora-a" />
          <div className="studio-aurora studio-aurora-b" />
          <div className="studio-aurora studio-aurora-c" />
          <div className="studio-grid-floor" />
          <div className="studio-beam studio-beam-a" />
          <div className="studio-beam studio-beam-b" />
          <div className="studio-scanline" />
        </div>
        <ImmersiveScene />
        <div className="kv-wrap studio-hero-stage">
          {/* `no-reveal` opts the hero out of the scroll-reveal animation. The
              reveal system holds elements at opacity:0 until JavaScript marks
              them visible, which delayed the hero headline (the LCP element) to
              3.7s in measurement. Above-the-fold content must paint immediately;
              the reveal effect is kept for everything below it. */}
          <div className="studio-hero-content" data-no-reveal>
            <p className="kv-label studio-hero-label">
              <span className="kv-dot" /> TECHNOLOGY & DIGITAL SOLUTIONS
            </p>
            <h1 id="hero-title" className="studio-hero-title">
              <span className="studio-hero-line">Digital solutions.</span>
              <span className="studio-hero-line studio-gradient-text">Intelligent systems.</span>
              <span className="studio-hero-line studio-amber-text">Real-world impact.</span>
            </h1>
            <p className="studio-hero-copy">
              KERIFEM DIGITAL VENTURES is a remote-first digital studio helping teams across the US,
              Europe, Africa and beyond build software, websites, AI integrations and automation —
              with clear scope, thoughtful design and practical engineering.
            </p>
            <div className="kv-actions studio-hero-actions">
              <Quote />
              <Link className="kv-secondary" href="/portfolio">
                Explore Our Work <ArrowRight size={16} aria-hidden />
              </Link>
            </div>
            <ul className="studio-hero-points" aria-label="What we do">
              {homeServiceLinks.map(([label, slug]) => (
                <li key={slug}>
                  <Link href={`/services/${slug}`}>{label}</Link>
                </li>
              ))}
            </ul>
            <p className="studio-hero-meta">
              <Sparkles size={14} aria-hidden /> FEMZYK since 2023 · KERIFEM DIGITAL VENTURES today
            </p>
          </div>
          <figure className="studio-image-frame">
            <div className="studio-image-aura" aria-hidden="true" />
            <div className="studio-image-orbit" aria-hidden="true">
              <span>✳</span>
            </div>
            <StudioImageParallax>
              <Image
                className="studio-image"
                src="/studio/kerifem-digital-studio.webp"
                alt="The KERIFEM Digital Studio — a workstation with dual monitors showing code, the project.ts panel floating in front, captioned IDEAS INTO INTERFACES and THE KERIFEM APPROACH: Built with intention."
                width={908}
                height={714}
                priority
                sizes="(max-width: 640px) 94vw, (max-width: 1024px) 640px, 540px"
              />
            </StudioImageParallax>
            <figcaption className="studio-image-caption">
              <span className="kv-dot" aria-hidden="true" /> KERIFEM DIGITAL STUDIO — the room where
              the work happens
            </figcaption>
          </figure>
        </div>
        <a className="studio-scroll" href="#services" aria-label="Scroll to services">
          <ChevronDown size={18} aria-hidden />
          <span>Scroll</span>
        </a>
      </section>
      <div className="kv-strip">
        <div className="kv-wrap">
          <span>
            <Globe2 size={16} aria-hidden /> Available to US, European and international clients
          </span>
          <span>
            Software <i /> Web <i /> AI & Automation
          </span>
        </div>
      </div>
      <section
        className="kv-wrap studio-statement"
        aria-labelledby="studio-statement-title"
        data-reveal
      >
        <div className="studio-statement-orbit" aria-hidden="true">
          <span>✳</span>
        </div>
        <div>
          <p className="kv-label">THE KERIFEM STUDIO / BUILT WITH PURPOSE</p>
          <h2 id="studio-statement-title">
            Thoughtful by design.
            <br />
            <em>Made to move ideas forward.</em>
          </h2>
        </div>
        <div className="studio-statement-copy">
          <p>
            From the first conversation to the finished product, we bring design, development and
            practical thinking together.
          </p>
          <Link className="kv-text-link" href="/about">
            Get to know us <ArrowRight size={16} aria-hidden />
          </Link>
        </div>
      </section>
      <div className="studio-ticker" aria-hidden="true">
        <div>
          <span>
            SOFTWARE <i>✳</i> WEBSITES <i>✳</i> AUTOMATION <i>✳</i> DESIGN <i>✳</i>{' '}
          </span>
          <span>
            SOFTWARE <i>✳</i> WEBSITES <i>✳</i> AUTOMATION <i>✳</i> DESIGN <i>✳</i>{' '}
          </span>
        </div>
      </div>
      <section className="kv-wrap kv-section" id="services" data-reveal>
        <SectionTitle
          label="01 / CAPABILITIES"
          title="What we build"
          href="/services"
          link="Explore services"
        />
        <Capabilities />
      </section>
      <section className="kv-wrap kv-section" id="pricing" data-reveal>
        <SectionTitle
          label="SERVICE PRICING / USD"
          title="Plan your project budget"
          href="/services#pricing"
          link="View all service prices"
        />
        <ServicePricing budgetBand={OVERALL_SERVICE_BUDGET_BAND} compact />
        <ServicePriceGrid />
      </section>
      <section className="kv-wrap kv-section" id="portfolio" data-reveal>
        <SectionTitle
          label="02 / SELECTED WORK"
          title="Built for real problems"
          href="/portfolio"
          link="View portfolio"
        />
        <Work />
      </section>
      <section className="kv-wrap kv-section kv-split" id="about" data-reveal>
        <div>
          <p className="kv-label">03 / COMPANY</p>
          <h2>From FEMZYK to KERIFEM DIGITAL VENTURES</h2>
        </div>
        <div>
          <p>
            Our story began with FEMZYK in 2023. Today, KERIFEM DIGITAL VENTURES is our primary
            CAC-registered business name. Founder Olufemi Benua Keripe leads the work. The separate
            SMEDAN record uses FEMZYK ENTERPRISES LTD.
          </p>
          <Link className="kv-text-link" href="/about">
            Read our story <ArrowRight size={16} aria-hidden />
          </Link>
        </div>
      </section>
      <section className="kv-wrap kv-section" data-reveal>
        <SectionTitle label="DELIVERY" title="Why work with us?" />
        <p className="mb-6 max-w-3xl text-white/75">
          We design around your workflow, build for the right platform, and document what you
          receive. From Java and Go desktop apps to Next.js web applications, Python APIs and
          relational databases, the tooling follows the problem.
        </p>
        <h3 className="mb-4 text-xl">How we work</h3>
        <ol className="kv-grid">
          {processSteps.map(([step, brief], index) => (
            <li
              className="kv-card"
              key={step}
              data-reveal
              style={{ '--reveal-delay': `${index * 80}ms` } as React.CSSProperties}
            >
              <span className="kv-label">0{index + 1}</span>
              <h4 className="mb-2 mt-2 font-semibold">{step}</h4>
              <p>{brief}</p>
            </li>
          ))}
        </ol>
      </section>
      <section className="kv-wrap kv-section kv-faq" data-reveal>
        <SectionTitle label="ANSWERS" title="Frequently asked questions" />
        {faq.map(([question, answer]) => (
          <details key={question}>
            <summary>{question}</summary>
            <p>{answer}</p>
          </details>
        ))}
      </section>
      <section className="kv-wrap kv-section kv-split" id="contact" data-reveal>
        <div>
          <p className="kv-label">04 / ENQUIRIES</p>
          <h2>What are you building?</h2>
        </div>
        <div>
          <p>
            Tell us what you need and where you’re starting. We’ll use your brief to discuss scope,
            timing and a quote.
          </p>
          <Quote />
        </div>
      </section>
    </>
  );
}
