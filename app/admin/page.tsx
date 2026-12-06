import Link from 'next/link';
import {
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  ContactRound,
  Inbox,
  ListTodo,
  LockKeyhole,
  Plus,
  Sparkles,
  Workflow,
} from 'lucide-react';
import { requireOwner } from '@/lib/admin-auth';
import { enquiryStore } from '@/lib/enquiry-store';
import { ACTIVE_ENQUIRIES } from '@/lib/workflow';

async function enquiryCount() {
  const response = await enquiryStore(`?select=id&${ACTIVE_ENQUIRIES}`, {
    method: 'HEAD',
    headers: { Prefer: 'count=exact' },
  });
  const value = response.headers.get('content-range')?.split('/').pop();
  if (!value || !/^\d+$/.test(value)) throw new Error('Count unavailable');
  return Number(value);
}

export default async function AdminPage() {
  const db = await requireOwner();
  const [enquiries, prospects, tasks] = await Promise.allSettled([
    enquiryCount(),
    db.from('growth_prospects').select('*', { count: 'exact', head: true }),
    db.from('growth_tasks').select('*', { count: 'exact', head: true }).eq('status', 'open'),
  ]);
  const enquiriesValue = enquiries.status === 'fulfilled' ? enquiries.value : null;
  const prospectsValue =
    prospects.status === 'fulfilled' && !prospects.value.error ? prospects.value.count : null;
  const tasksValue = tasks.status === 'fulfilled' && !tasks.value.error ? tasks.value.count : null;
  const cards = [
    {
      title: 'Active enquiries',
      value: enquiriesValue,
      description: 'Excludes the recycle bin',
      icon: Inbox,
      href: '/admin/enquiries',
    },
    {
      title: 'Prospects',
      value: prospectsValue,
      description: 'Recorded in GrowthOS',
      icon: ContactRound,
      href: '/admin/growth-os/prospects',
    },
    {
      title: 'Open tasks',
      value: tasksValue,
      description: 'Follow-ups in GrowthOS',
      icon: ListTodo,
      href: '/admin/growth-os/tasks',
    },
  ];
  return (
    <div className="admin-home">
      <section className="admin-command">
        <div className="admin-command-orbit" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
        <div className="admin-command-copy">
          <p className="admin-command-kicker">
            <span /> OWNER COMMAND CENTRE
          </p>
          <h1>
            Everything you’re building,
            <br />
            <em>in one place.</em>
          </h1>
          <p>
            Your enquiries, relationships and next steps — a clearer view of the work that moves
            your business forward.
          </p>
          <div className="admin-command-actions">
            <Link href="/admin/growth-os" className="admin-home-primary">
              <Sparkles size={17} /> Open GrowthOS <ArrowUpRight size={16} />
            </Link>
            <Link href="/admin/enquiries" className="admin-home-secondary">
              View enquiries <ArrowRight size={16} />
            </Link>
          </div>
        </div>
        <div className="admin-command-illustration admin-blueprint" aria-hidden="true">
          <svg viewBox="0 0 420 360" fill="none" focusable="false" role="presentation">
            <defs>
              <linearGradient id="bp-node" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="#0e2a4a" />
                <stop offset="1" stopColor="#0a1730" />
              </linearGradient>
              <linearGradient id="bp-flow" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0" stopColor="#35e0ff" />
                <stop offset="1" stopColor="#1473ff" />
              </linearGradient>
            </defs>
            <rect
              x="8"
              y="8"
              width="404"
              height="344"
              rx="14"
              stroke="#22305a"
              strokeDasharray="3 5"
              fill="none"
            />
            <path d="M8 62h404M8 298h404" stroke="#22305a" strokeDasharray="2 6" />
            <text
              x="24"
              y="40"
              fill="#5f7ba6"
              fontFamily="monospace"
              fontSize="10"
              letterSpacing="2"
            >
              KERIFEM / OPERATIONS BLUEPRINT
            </text>
            <text
              x="396"
              y="40"
              fill="#35e0ff"
              fontFamily="monospace"
              fontSize="10"
              textAnchor="end"
              letterSpacing="2"
            >
              REV 2026.11
            </text>
            <circle cx="210" cy="150" r="86" stroke="#1d3a63" opacity="0.9" />
            <circle cx="210" cy="150" r="54" stroke="#284e7e" opacity="0.9" />
            <circle cx="210" cy="150" r="24" stroke="#35e0ff" strokeOpacity="0.9" />
            <circle cx="210" cy="150" r="5" fill="#35e0ff" />
            <path
              d="M210 36v30M210 234v30M96 150H66M354 150h-30"
              stroke="#2b4a78"
              strokeWidth="2"
            />
            <path
              d="M210 46.5 210 66M210 234 210 253.5M82 150l19.5 0M338.5 150 358 150"
              stroke="#35e0ff"
              strokeWidth="1.4"
              strokeOpacity="0.8"
            />
            <g fontFamily="monospace" fontSize="9" fill="#8fa3c8">
              <rect
                x="30"
                y="92"
                width="86"
                height="46"
                rx="8"
                fill="url(#bp-node)"
                stroke="#2b4a78"
              />
              <text x="73" y="111" textAnchor="middle" fill="#cfe6ff">
                01 REQUEST
              </text>
              <text x="73" y="126" textAnchor="middle">
                ENQUIRY → QUALIFY
              </text>
              <rect
                x="167"
                y="60"
                width="86"
                height="46"
                rx="8"
                fill="url(#bp-node)"
                stroke="#2b4a78"
              />
              <text x="210" y="79" textAnchor="middle" fill="#cfe6ff">
                02 SCOPE
              </text>
              <text x="210" y="94" textAnchor="middle">
                DISCOVERY → PROPOSAL
              </text>
              <rect
                x="304"
                y="92"
                width="86"
                height="46"
                rx="8"
                fill="url(#bp-node)"
                stroke="#2b4a78"
              />
              <text x="347" y="111" textAnchor="middle" fill="#cfe6ff">
                03 DELIVER
              </text>
              <text x="347" y="126" textAnchor="middle">
                BUILD → HANDOVER
              </text>
              <rect
                x="304"
                y="226"
                width="86"
                height="46"
                rx="8"
                fill="url(#bp-node)"
                stroke="#2b4a78"
              />
              <text x="347" y="245" textAnchor="middle" fill="#cfe6ff">
                04 RETAIN
              </text>
              <text x="347" y="260" textAnchor="middle">
                REVIEW → SUPPORT
              </text>
              <rect
                x="30"
                y="226"
                width="86"
                height="46"
                rx="8"
                fill="url(#bp-node)"
                stroke="#2b4a78"
              />
              <text x="73" y="245" textAnchor="middle" fill="#cfe6ff">
                05 MEASURE
              </text>
              <text x="73" y="260" textAnchor="middle">
                ANALYTICS → REPORT
              </text>
            </g>
            <path
              d="M116 115 165 92M253 83l53 18M376 138v90M304 249H116M73 226v-88"
              stroke="url(#bp-flow)"
              strokeWidth="1.6"
              strokeOpacity="0.75"
            />
            <g fontFamily="monospace" fontSize="8.5" fill="#5f7ba6">
              <text x="24" y="322">
                PIPELINE: ENQUIRY → ENRICH → PROPOSE → DELIVER → RETAIN
              </text>
              <text x="396" y="322" textAnchor="end" fill="#35e0ff">
                SIGNAL: LIVE
              </text>
            </g>
          </svg>
        </div>
      </section>
      <div className="admin-home-heading">
        <div>
          <p className="admin-command-kicker">YOUR WORK AT A GLANCE</p>
          <h2>Today’s workspace</h2>
        </div>
        <span>LIVE COUNTS WHERE AVAILABLE</span>
      </div>
      <div className="admin-home-metrics">
        {cards.map(({ title, value, description, icon: Icon, href }) => (
          <Link href={href} className="admin-home-metric" key={title}>
            <div>
              <span>{title}</span>
              <Icon size={18} />
            </div>
            <strong>{value === null ? '—' : value.toLocaleString('en-GB')}</strong>
            <small>{value === null ? 'Unavailable — check configuration' : description}</small>
          </Link>
        ))}
      </div>
      <div className="admin-home-heading">
        <div>
          <p className="admin-command-kicker">CHOOSE YOUR WORKSPACE</p>
          <h2>Pick up where you left off</h2>
        </div>
      </div>
      <div className="admin-home-grid">
        <Link href="/admin/growth-os" className="admin-destination admin-destination-growth">
          <span className="admin-destination-icon">
            <Sparkles size={23} />
          </span>
          <span className="admin-destination-arrow">
            <ArrowUpRight size={20} />
          </span>
          <p className="admin-command-kicker">ACQUISITION & SALES</p>
          <h3>GrowthOS</h3>
          <p>Research prospects, manage your pipeline and stay on top of follow-ups.</p>
          <span className="admin-destination-cta">
            Enter GrowthOS <ArrowRight size={16} />
          </span>
        </Link>
        <Link href="/admin/enquiries" className="admin-destination">
          <span className="admin-destination-icon">
            <Inbox size={23} />
          </span>
          <span className="admin-destination-arrow">
            <ArrowUpRight size={20} />
          </span>
          <p className="admin-command-kicker">CLIENT REQUESTS</p>
          <h3>Enquiry inbox</h3>
          <p>Review submissions, track their status and check notification activity.</p>
          <span className="admin-destination-cta">
            Open enquiries <ArrowRight size={16} />
          </span>
        </Link>
      </div>
      <div className="admin-quicklinks">
        <span>QUICK ACTIONS</span>
        <Link href="/admin/enquiries/new">
          <Plus size={15} /> New enquiry
        </Link>
        <Link href="/admin/growth-os/prospects/new">
          <Plus size={15} /> Add prospect
        </Link>
        <Link href="/admin/growth-os/pipeline">
          <Workflow size={15} /> View pipeline
        </Link>
        <Link href="/admin/growth-os/settings">
          <CheckCircle2 size={15} /> Connections & safety
        </Link>
      </div>
      <p className="admin-home-note">
        <LockKeyhole size={15} /> Owner-only workspace. First-party analytics are wired to Supabase
        and report under Analytics. GrowthOS discovery and automated outreach remain off until you
        enable them — see Connections &amp; safety.
      </p>
    </div>
  );
}
