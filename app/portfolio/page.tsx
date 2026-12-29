import { Intro, Work } from '@/components/Corporate';
import { ArrowUpRight } from 'lucide-react';
import { GraphicsGallery } from '@/components/GraphicsGallery';
import { pageMetadata } from '@/lib/metadata';
export const dynamic = 'force-dynamic';

export const metadata = pageMetadata(
  'Portfolio',
  'Explore software projects, graphics-design work and visual case studies from KERIFEM DIGITAL VENTURES.',
  '/portfolio',
);
export default function PortfolioPage() {
  return (
    <div className="kv-wrap">
      <Intro
        label="SELECTED WORK"
        title="Explore some of the works behind the claims"
        copy="Explore education software, fleet operations, document processing, desktop applications and graphics-design work through real project captures and case studies."
      />
      {/* Placed after the page's single h1 so the document outline never starts
          at h2 nor skips a heading level. */}
      <aside className="kv-portfolio-origin" aria-label="Our portfolio beginnings" data-reveal>
        <div>
          <p className="kv-label">WHERE WE STARTED</p>
          <h2>The FEMZYK portfolio</h2>
          <p>
            Explore the earlier portfolio that helped begin our journey to KERIFEM DIGITAL VENTURES.
          </p>
        </div>
        <a
          href="https://femzyk.my.canva.site/femzyk"
          target="_blank"
          rel="noopener noreferrer"
          className="kv-secondary"
        >
          Visit the original portfolio <ArrowUpRight size={16} aria-hidden />
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
      </aside>
      {/* The creative work leads the page: visitors meet the actual designs
          before scrolling through software projects. */}
      <GraphicsGallery label="Graphics design showcase" />
      <div className="kv-bottom" data-reveal>
        <Work expanded />
      </div>
    </div>
  );
}
