import Link from 'next/link';
import {
  Activity,
  ArrowLeft,
  BarChart3,
  BadgeDollarSign,
  Bell,
  ContactRound,
  FileText,
  HardHat,
  Inbox,
  LayoutDashboard,
  ListTodo,
  Search,
  Settings2,
  ShieldCheck,
  Workflow,
  Megaphone,
} from 'lucide-react';
import { requireOwner } from '@/lib/admin-auth';
import { fetchUnreadNotificationCount } from '@/lib/growth-notifications';
import './growth.css';

export default async function GrowthLayout({ children }: { children: React.ReactNode }) {
  const db = await requireOwner();
  // null → task-assignment migration 20261220124951 not applied yet → badge simply hidden.
  const unread = await fetchUnreadNotificationCount(db);
  const links = [
    ['/admin', 'Owner dashboard', ArrowLeft],
    ['/admin/growth-os', 'Overview', LayoutDashboard],
    ['/admin/growth-os/prospects', 'Prospects', ContactRound],
    ['/admin/growth-os/discovery', 'Company discovery', Search],
    ['/admin/growth-os/pipeline', 'Pipeline', Workflow],
    ['/admin/growth-os/proposals', 'Proposals', FileText],
    ['/admin/growth-os/projects', 'Projects', HardHat],
    ['/admin/growth-os/tasks', 'Follow-up tasks', ListTodo],
    ['/admin/growth-os/notifications', 'Notifications', Inbox],
    ['/admin/growth-os/campaigns', 'Campaigns', Megaphone],
    ['/admin/growth-os/ads', 'Paid ads', BadgeDollarSign],
    ['/admin/growth-os/analytics', 'Analytics', BarChart3],
    ['/admin/growth-os/settings', 'Connections & safety', Settings2],
  ] as const;
  return (
    <div className="growth-shell">
      <aside className="growth-sidebar">
        <Link href="/admin/growth-os" className="growth-brand">
          <span className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" focusable="false">
              <circle
                cx="12"
                cy="12"
                r="9"
                stroke="currentColor"
                strokeWidth="1.4"
                opacity="0.85"
              />
              <circle
                cx="12"
                cy="12"
                r="4.5"
                stroke="currentColor"
                strokeWidth="1.4"
                opacity="0.85"
              />
              <path
                d="M12 3v4M12 17v4M3 12h4M17 12h4"
                stroke="currentColor"
                strokeWidth="1.4"
                opacity="0.85"
              />
            </svg>
          </span>
          <span>
            KERIFEM <b>GrowthOS</b>
            <small>OWNER WORKSPACE</small>
          </span>
        </Link>
        <div className="side-label">WORKSPACE</div>
        <nav aria-label="GrowthOS navigation">
          {links.map(([href, label, Icon]) => (
            <Link key={href} href={href}>
              <Icon size={18} />
              {label}
            </Link>
          ))}
        </nav>
        <div className="side-bottom">
          <div className="side-note">
            <ShieldCheck size={19} />
            <div>
              <strong>Human-led growth</strong>
              <p>Research thoughtfully. Every relationship starts with trust.</p>
            </div>
          </div>
          <Link href="/admin/enquiries">
            <ArrowLeft size={16} /> Enquiry workspace
          </Link>
        </div>
      </aside>
      <div className="growth-main">
        <header className="growth-top">
          <span>
            <Activity size={15} /> GROWTH OPERATIONS <span className="top-separator">/</span>{' '}
            <strong>WORKSPACE</strong>
          </span>
          <span style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <Link href="/admin/growth-os/notifications" className="bell-link">
              <Bell size={15} aria-hidden="true" /> ALERTS
              {unread ? <span className="bell-badge">{unread}</span> : null}
            </Link>
            <span className="owner-chip">
              <i /> Owner access
            </span>
          </span>
        </header>
        {children}
        <footer className="growth-footer">
          KERIFEM DIGITAL VENTURES <span>Built for intentional growth.</span>
        </footer>
      </div>
    </div>
  );
}
