import Link from 'next/link';
import { ArrowRight, HardHat } from 'lucide-react';
import { requireOwner } from '@/lib/admin-auth';

export const dynamic = 'force-dynamic';

const STATUS_LABEL: Record<string, string> = {
  planning: 'Planning',
  active: 'Active',
  on_hold: 'On hold',
  delivered: 'Delivered',
  closed: 'Closed',
};

export default async function ProjectsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const db = await requireOwner();
  const params = await searchParams;
  const notice = typeof params.notice === 'string' ? params.notice : undefined;
  const { data: projects, error } = await db
    .from('growth_projects')
    .select('id,name,status,starts_on,target_on,progress,created_at,growth_prospects(name)')
    .order('created_at', { ascending: false })
    .limit(100);
  return (
    <div className="growth-content">
      <div className="page-heading">
        <div>
          <div className="kicker">
            <span /> DELIVERY & RETENTION
          </div>
          <h1>
            Projects<span className="gold">.</span>
          </h1>
          <p>
            Every project here is created from an accepted proposal or added manually by you.
            Progress is set by you — nothing is faked.
          </p>
        </div>
        <HardHat size={26} aria-hidden="true" />
      </div>
      {notice === 'failed' && (
        <div className="alert" role="alert">
          That change could not be saved. Check the database connection.
        </div>
      )}
      {error && (
        <div className="alert" role="alert">
          Projects are unavailable. Check the lifecycle migration and database connection.
        </div>
      )}
      {projects && projects.length > 0 ? (
        <div className="projects-grid">
          {projects.map((project) => {
            const client = Array.isArray(project.growth_prospects)
              ? project.growth_prospects[0]
              : project.growth_prospects;
            return (
              <Link
                key={project.id}
                href={`/admin/growth-os/projects/${project.id}`}
                className="project-card"
              >
                <div className="crm-opportunity-head">
                  <b>{project.name}</b>
                  <span className="badge">{STATUS_LABEL[project.status] ?? project.status}</span>
                </div>
                <small>
                  {client?.name ? `Client: ${client.name} · ` : ''}
                  {project.starts_on ? `starts ${project.starts_on}` : 'no start date'}
                  {project.target_on ? ` · target ${project.target_on}` : ''}
                </small>
                <div
                  className="project-progress"
                  role="img"
                  aria-label={`Progress ${project.progress}%`}
                >
                  <i style={{ width: `${project.progress}%` }} />
                </div>
                <span className="project-progress-label">
                  {project.progress}% complete <ArrowRight size={13} aria-hidden="true" />
                </span>
              </Link>
            );
          })}
        </div>
      ) : (
        !error && (
          <p className="muted">
            No projects yet. Accept a proposal and use “Create delivery project”, or ask for one to
            be added manually with the owner.
          </p>
        )
      )}
    </div>
  );
}
