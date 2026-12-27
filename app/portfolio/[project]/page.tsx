import Image from 'next/image';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cases } from '@/lib/cases';
import { work } from '@/lib/corporate';
import { Intro, Quote } from '@/components/Corporate';
import { pageMetadata } from '@/lib/metadata';
import JsonLd from '@/components/seo/JsonLd';
import { breadcrumbSchema } from '@/lib/schema';

// Must read SITE_URL at request time (server-side env var), so no prerender.
export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ project: string }> };
export const generateStaticParams = () => cases.map(({ id }) => ({ project: id }));
function load(id: string) {
  const index = cases.findIndex((item) => item.id === id);
  if (index < 0) notFound();
  return { study: cases[index], project: work[index] };
}
export async function generateMetadata({ params }: Props) {
  const { project, study } = load((await params).project);
  return pageMetadata(project.title, project.copy, `/portfolio/${study.id}`);
}
function ScreenshotGrid({ shots }: { shots: readonly (readonly [string, string])[] }) {
  return (
    <div className="kv-shot-grid">
      {shots.map(([src, caption]) => (
        <figure key={src}>
          <a href={src} className="kv-project-image">
            <Image
              src={src}
              alt={caption}
              fill
              sizes="(max-width: 760px) 90vw, 44vw"
              style={{ objectFit: 'contain' }}
            />
          </a>
          <figcaption>{caption}</figcaption>
        </figure>
      ))}
    </div>
  );
}
export default async function CasePage({ params }: Props) {
  const { project, study } = load((await params).project);
  return (
    <div className="kv-wrap kv-bottom">
      <JsonLd
        data={breadcrumbSchema([
          { name: 'Home', href: '/' },
          { name: 'Portfolio', href: '/portfolio' },
          { name: project.title, href: `/portfolio/${study.id}` },
        ])}
      />
      <Intro label={project.category} title={project.title} copy={project.copy} />
      <p className="kv-label">{study.status}</p>
      <div className="kv-story">
        <section>
          <h2>The problem</h2>
          <p>{study.problem}</p>
        </section>
        <section>
          <h2>The implementation</h2>
          <p>{study.solution}</p>
          <p>{study.contribution}</p>
          <p>{project.stack}</p>
          <ul className="list-disc pl-5">
            {study.features.map((feature) => (
              <li key={feature}>{feature}</li>
            ))}
          </ul>
        </section>
      </div>
      {/* A project with no verified screenshot renders no image frame at all —
          an empty gallery would read as a missing image. */}
      {project.shotGroups ? (
        <div className="kv-project-galleries">
          {project.shotGroups.map((group, index) => (
            <section
              key={group.label}
              className="kv-edition-gallery"
              aria-labelledby={`${study.id}-edition-${index}`}
            >
              <h2 id={`${study.id}-edition-${index}`}>{group.label}</h2>
              <ScreenshotGrid shots={group.shots} />
            </section>
          ))}
        </div>
      ) : (
        project.shots.length > 0 && <ScreenshotGrid shots={project.shots} />
      )}
      <div className="kv-links">
        {project.repo && (
          <a href={project.repo} target="_blank" rel="noopener noreferrer">
            Source repository
          </a>
        )}
        {'unverifiedDeploymentUrl' in study && (
          <a href={study.unverifiedDeploymentUrl} target="_blank" rel="noopener noreferrer">
            Web Edition reference (deployment not verified)
          </a>
        )}
        <Link href="/portfolio">All projects</Link>
        <Quote />
      </div>
    </div>
  );
}
