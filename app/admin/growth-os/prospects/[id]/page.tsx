import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { ArrowLeft, ExternalLink } from 'lucide-react';
import { paidProvidersAllowed } from '@/lib/growth/cost-policy';
import { requireOwner } from '@/lib/admin-auth';
import { stageLabel, stages, type Prospect } from '@/lib/growthos';
import { findHunterContacts } from '../../contact-actions';
import { changeStage, deleteProspect, saveProspect } from '../../actions';
import {
  addCommunication,
  addContact,
  addNote,
  addOpportunity,
  addProposal,
  setOpportunityStage,
  setProposalStatus,
  createProjectFromProposal,
} from '../../crm-actions';
import DocumentsPanel from '../../components/DocumentsPanel';

type Contact = {
  id: string;
  email: string;
  name: string;
  position: string;
  kind: string;
  provenance: string;
  confidence: number | null;
  verification_status: string;
  verification_date: string;
  source_url: string;
  created_at: string;
};
type Entry = { detail: string; id: number; created_at: string };
export default async function ProspectPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ notice?: string; match?: string; reasons?: string; docnotice?: string }>;
}) {
  const db = await requireOwner();
  const { id } = await params;
  const { notice, match, reasons, docnotice } = await searchParams;
  if (id !== 'new' && !z.string().uuid().safeParse(id).success) notFound();
  let prospect: Prospect | null = null;
  let events: Entry[] = [];
  let activityError = false;
  let contacts: Contact[] = [];
  let contactsError = false;
  let crmContacts: Array<{
    id: string;
    name: string;
    role: string;
    email: string;
    phone: string;
    source: string;
    confidence: number;
    notes: string;
  }> = [];
  let communications: Array<{
    id: string;
    direction: string;
    channel: string;
    summary: string;
    body: string;
    occurred_at: string;
  }> = [];
  let notes: Array<{ id: string; body: string; created_at: string }> = [];
  let opportunities: Array<{
    id: string;
    name: string;
    service: string;
    currency: string;
    budget_min: number | null;
    budget_max: number | null;
    probability: number;
    stage: string;
    expected_close: string | null;
    notes: string;
  }> = [];
  let proposals: Array<{
    id: string;
    title: string;
    service: string;
    currency: string;
    budget_min: number | null;
    budget_max: number | null;
    status: string;
    version: number;
    valid_until: string | null;
    scope: string;
    deliverables: string;
    assumptions: string;
    opportunity_id: string | null;
  }> = [];
  let crmError = false;
  if (id !== 'new') {
    const result = await db.from('growth_prospects').select('*').eq('id', id).maybeSingle();
    if (result.error)
      return (
        <div className="growth-content">
          <div className="alert">
            Prospect details are unavailable. Check the database connection.
          </div>
        </div>
      );
    if (!result.data) notFound();
    prospect = result.data as Prospect;
    const log = await db
      .from('growth_activity')
      .select('id,detail,created_at')
      .eq('prospect_id', id)
      .order('created_at', { ascending: false })
      .limit(20);
    events = (log.data || []) as Entry[];
    activityError = Boolean(log.error);
    const contactResult = await db
      .from('growth_hunter_contacts')
      .select('*')
      .eq('prospect_id', id)
      .order('created_at', { ascending: false })
      .limit(100);
    contacts = (contactResult.data || []) as Contact[];
    contactsError = Boolean(contactResult.error);
    const [c, comm, n, opp, prop] = await Promise.all([
      db
        .from('growth_contacts')
        .select('*')
        .eq('prospect_id', id)
        .order('created_at', { ascending: false })
        .limit(50),
      db
        .from('growth_communications')
        .select('*')
        .eq('prospect_id', id)
        .order('occurred_at', { ascending: false })
        .limit(50),
      db
        .from('growth_notes')
        .select('*')
        .eq('prospect_id', id)
        .order('created_at', { ascending: false })
        .limit(50),
      db
        .from('growth_opportunities')
        .select('*')
        .eq('prospect_id', id)
        .order('created_at', { ascending: false })
        .limit(50),
      db
        .from('growth_proposals')
        .select('*')
        .eq('prospect_id', id)
        .order('created_at', { ascending: false })
        .limit(50),
    ]);
    crmContacts = (c.data || []) as typeof crmContacts;
    communications = (comm.data || []) as typeof communications;
    notes = (n.data || []) as typeof notes;
    opportunities = (opp.data || []) as typeof opportunities;
    proposals = (prop.data || []) as typeof proposals;
    crmError = Boolean(c.error || comm.error || n.error || opp.error || prop.error);
  }
  return (
    <div className="growth-content">
      <Link href="/admin/growth-os/prospects" className="back-link">
        <ArrowLeft size={16} /> All prospects
      </Link>
      <div className="page-heading">
        <div>
          <div className="kicker">
            <span /> PROSPECT PROFILE
          </div>
          <h1>
            {prospect?.name || 'Add a prospect'}
            <span className="gold">.</span>
          </h1>
          <p>
            {prospect
              ? 'Research, context and pipeline stage in one place.'
              : 'Start with what you know. You can add more detail later.'}
          </p>
        </div>
        {prospect && <span className="badge large">{stageLabel(prospect.stage)}</span>}
      </div>
      {notice && (
        <div
          role="status"
          className={
            ['saved', 'contacts-saved', 'contact-empty'].includes(notice)
              ? 'success-alert'
              : 'alert'
          }
        >
          {notice === 'contact-free-only'
            ? 'Hunter contact lookup is disabled in free-only mode because it can use billable credits.'
            : notice === 'contacts-saved'
              ? 'Hunter contacts saved for review. Existing contacts were not overwritten.'
              : notice === 'contact-empty'
                ? 'Hunter returned no contacts for this domain.'
                : notice === 'contact-confirm'
                  ? 'Confirm the credit and review notice before searching.'
                  : notice === 'contact-config'
                    ? 'Hunter is not configured.'
                    : notice === 'contact-website'
                      ? 'Add a valid public website first. Suppressed prospects cannot be searched.'
                      : notice === 'contact-limit'
                        ? 'Lookup unavailable or rate limited. Check the contact migration or try later.'
                        : notice === 'contact-error'
                          ? 'Hunter lookup failed. A request may still have used credits; check Hunter before retrying.'
                          : notice === 'contact-save-failed'
                            ? 'Hunter returned contacts but they could not be saved. Check the database; the request may have used credits.'
                            : notice === 'saved'
                              ? 'Your changes were saved.'
                              : notice === 'invalid'
                                ? 'Please check your entries. URLs must start with http:// or https:// and email addresses must be valid.'
                                : notice === 'delete-confirm'
                                  ? 'Type DELETE exactly to confirm removal.'
                                  : notice === 'delete-failed'
                                    ? 'Could not delete this prospect. Suppressed prospects cannot be deleted; otherwise check the database connection and migration.'
                                    : 'Could not save. Check the database connection and try again.'}
        </div>
      )}
      {notice === 'duplicate' && id === 'new' && (
        <div className="alert" role="alert">
          <strong>Possible duplicate — nothing was saved.</strong>{' '}
          {reasons ? `Signals: ${decodeURIComponent(reasons)}. ` : ''}
          This business looks close to one already in GrowthOS.{' '}
          {match ? (
            <Link href={`/admin/growth-os/prospects/${match}`}>Open the existing record →</Link>
          ) : null}
          <br />
          If this is genuinely a different business, tick “This is a different business” below and
          save again — we will not merge or delete anything automatically.
        </div>
      )}
      <div className="profile-grid">
        <section className="growth-panel">
          <div className="panel-heading">
            <div>
              <div className="kicker">BUSINESS DETAILS</div>
              <h2>{prospect ? 'Edit profile' : 'New business'}</h2>
            </div>
          </div>
          <form action={saveProspect.bind(null, id)} className="profile-form">
            <label>
              Business name <span>*</span>
              <input name="name" required maxLength={160} defaultValue={prospect?.name} />
            </label>
            <div className="form-row">
              <label>
                Industry
                <input name="industry" maxLength={120} defaultValue={prospect?.industry} />
              </label>
              <label>
                City / country
                <input name="location" maxLength={160} defaultValue={prospect?.location} />
              </label>
            </div>
            <label>
              Website
              <input
                name="website"
                type="url"
                maxLength={500}
                placeholder="https://example.com"
                defaultValue={prospect?.website}
              />
            </label>
            <div className="form-row">
              <label>
                Business email
                <input name="email" type="email" maxLength={254} defaultValue={prospect?.email} />
              </label>
              <label>
                Email source URL
                <input
                  name="email_source"
                  type="url"
                  maxLength={500}
                  placeholder="https://..."
                  defaultValue={prospect?.email_source}
                />
              </label>
            </div>
            <p className="field-hint">
              Manually entered contacts are unverified. Record the public source and confirm
              permission before outreach.
            </p>
            <label>
              Research notes
              <textarea
                name="notes"
                maxLength={5000}
                rows={7}
                defaultValue={prospect?.notes}
                placeholder="Record observations, sources, and distinguish facts from assumptions."
              />
            </label>
            {id === 'new' && (
              <label className="discovery-consent">
                <input type="checkbox" name="confirmDuplicate" value="yes" />
                This is a different business — create it anyway if duplicates are flagged.
              </label>
            )}
            <button className="gold-button">{prospect ? 'Save changes' : 'Create prospect'}</button>
          </form>
        </section>
        <div className="profile-aside">
          {prospect && (
            <section className="growth-panel">
              <div className="kicker">INTELLIGENCE</div>
              <h2>Research & service fit</h2>
              <p className="muted">
                Capture sourced evidence and review AI-assisted recommendations.
              </p>
              <Link
                className="external-link"
                href={`/admin/growth-os/prospects/${id}/intelligence`}
              >
                Open research workspace →
              </Link>
              <div className="mini-divider" />
              <div className="kicker">WORKFLOW</div>
              <h2>Pipeline stage</h2>
              <p className="muted">Update this manually as your relationship progresses.</p>
              <form action={changeStage.bind(null, id)} className="stage-form">
                <select name="stage" defaultValue={prospect.stage}>
                  {stages.map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
                <button className="outline-button">Update stage</button>
              </form>
              {prospect.website && (
                <a
                  className="external-link"
                  href={prospect.website}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Visit business website <ExternalLink size={14} />
                </a>
              )}
            </section>
          )}
          {prospect && (
            <section className="growth-panel">
              <div className="kicker">HUNTER CONTACTS</div>
              <h2>Find business contacts</h2>
              <p className="muted">
                Search this website domain on Hunter and save up to 10 returned contacts here.
                Results may include personal business addresses. They are provider claims, not
                permission to contact or a fresh verification.
              </p>
              <p className="field-hint">
                Disabled in free-only mode unless the owner separately enables potentially
                chargeable providers. A search may use Hunter credits. Limit: one lookup per minute
                and 10 per rolling 31 days in GrowthOS; Hunter account usage elsewhere also counts.
                No email is sent.
              </p>
              <form className="profile-form" action={findHunterContacts.bind(null, id)}>
                <label className="discovery-consent">
                  <input type="checkbox" name="confirm" value="yes" required /> I authorise this
                  lookup and understand it may use credits.
                </label>
                <button
                  className="outline-button"
                  disabled={
                    !paidProvidersAllowed() ||
                    !process.env.HUNTER_API_KEY ||
                    process.env.HUNTER_FREE_DISCOVERY_ENABLED !== 'true' ||
                    prospect.stage === 'suppressed' ||
                    contactsError
                  }
                >
                  Search Hunter contacts
                </button>
              </form>
              {contactsError ? (
                <p className="alert">Contacts unavailable. Check the database migration.</p>
              ) : contacts.length ? (
                <div className="timeline">
                  {contacts.map((c) => (
                    <div key={c.id}>
                      <span className="timeline-dot" />
                      <p>
                        <b>{c.email}</b>
                        <br />
                        {[c.name, c.position].filter(Boolean).join(' · ')}
                        <small>
                          Hunter: {c.kind || 'type unknown'} ·{' '}
                          {c.provenance || 'provenance unknown'} · confidence{' '}
                          {c.confidence ?? 'unknown'} · status {c.verification_status || 'unknown'}
                          {c.verification_date ? ` (${c.verification_date})` : ''} · saved{' '}
                          {new Date(c.created_at).toLocaleDateString('en-GB')}
                        </small>
                        {c.source_url && (
                          <a
                            className="external-link"
                            href={c.source_url}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            Provider source ↗
                          </a>
                        )}
                      </p>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="muted">No saved Hunter contacts yet.</p>
              )}
            </section>
          )}
          <section className="growth-panel">
            <div className="kicker">RESEARCH PRINCIPLES</div>
            <h2>Lead with context</h2>
            <p className="muted">
              Record the source of your findings. Don’t present assumptions as facts, or an
              unverified email as verified.
            </p>
            <div className="mini-divider" />
            <p className="muted">
              Outreach and fresh email verification are not connected. AI service matching requires
              a configured provider and human review. This workspace will not send email.
            </p>
          </section>
          {prospect && (
            <section className="growth-panel">
              <div className="kicker">REMOVE PROSPECT</div>
              <h2>Delete permanently</h2>
              <p className="muted">
                This permanently deletes the prospect, research, saved Hunter contacts, tasks, agent
                runs and profile activity. A minimal deletion audit is retained. Suppressed
                prospects cannot be deleted.
              </p>
              {prospect.stage !== 'suppressed' && (
                <form action={deleteProspect.bind(null, id)} className="profile-form">
                  <label>
                    Type DELETE to confirm
                    <input name="confirmation" required pattern="DELETE" autoComplete="off" />
                  </label>
                  <button className="outline-button" type="submit">
                    Delete prospect
                  </button>
                </form>
              )}
            </section>
          )}
          {prospect && (
            <section className="growth-panel">
              <div className="kicker">AUDIT TRAIL</div>
              <h2>Recent activity</h2>
              {events.length ? (
                <div className="timeline">
                  {events.map((e) => (
                    <div key={e.id}>
                      <span className="timeline-dot" />
                      <p>
                        {e.detail.replaceAll('_', ' ')}
                        <small>{new Date(e.created_at).toLocaleString('en-GB')}</small>
                      </p>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="muted">
                  {activityError ? 'Activity could not be loaded.' : 'No activity yet.'}
                </p>
              )}
            </section>
          )}
        </div>
      </div>
      {prospect && (
        <section className="crm-section" aria-label="Client relationship records">
          <div className="section-heading">
            <div>
              <div className="kicker">CRM · RELATIONSHIP RECORDS</div>
              <h2>People, conversations and opportunities</h2>
              <p>
                Everything recorded here is yours — no external sending happens from this page.
                Budgets are indicative ranges, never fixed quotes.
              </p>
            </div>
          </div>
          {crmError && (
            <div className="alert" role="alert">
              Some CRM records are unavailable. Check the lifecycle migration and database
              connection. Existing records were not changed.
            </div>
          )}
          <div className="crm-grid">
            <div className="growth-panel">
              <div className="kicker">CONTACTS</div>
              <h2>People at this business</h2>
              {crmContacts.length ? (
                <div className="timeline">
                  {crmContacts.map((contact) => (
                    <div key={contact.id}>
                      <span className="timeline-dot" />
                      <p>
                        <b>{contact.name}</b>
                        {contact.role ? ` · ${contact.role}` : ''}
                        <br />
                        {contact.email && (
                          <a className="external-link" href={`mailto:${contact.email}`}>
                            {contact.email}
                          </a>
                        )}
                        {contact.phone ? ` · ${contact.phone}` : ''}
                        <small>
                          Source: {contact.source || 'not recorded'} · confidence{' '}
                          {contact.confidence}/100
                          {contact.notes ? ` — ${contact.notes}` : ''}
                        </small>
                      </p>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="muted">No contacts recorded yet.</p>
              )}
              <form action={addContact.bind(null, id)} className="profile-form crm-form">
                <div className="form-row">
                  <label>
                    Name *<input name="name" required maxLength={160} />
                  </label>
                  <label>
                    Role
                    <input name="role" maxLength={120} placeholder="e.g. Operations Manager" />
                  </label>
                </div>
                <div className="form-row">
                  <label>
                    Email
                    <input name="email" type="email" maxLength={254} />
                  </label>
                  <label>
                    Phone
                    <input name="phone" maxLength={40} />
                  </label>
                </div>
                <label>
                  Source (where you found them)
                  <input
                    name="source"
                    maxLength={300}
                    placeholder="Website contact page, conference, referral…"
                  />
                </label>
                <label>
                  Confidence{' '}
                  <input name="confidence" type="number" min={0} max={100} defaultValue={50} />
                </label>
                <label>
                  Notes
                  <input name="notes" maxLength={2000} />
                </label>
                <button className="outline-button" type="submit">
                  Add contact
                </button>
              </form>
            </div>

            <div className="growth-panel">
              <div className="kicker">COMMUNICATION LOG</div>
              <h2>Every touch, recorded</h2>
              {communications.length ? (
                <div className="timeline">
                  {communications.map((entry) => (
                    <div key={entry.id}>
                      <span className="timeline-dot" />
                      <p>
                        <b>
                          {entry.direction === 'inbound' ? '←' : '→'} {entry.channel}
                        </b>{' '}
                        — {entry.summary}
                        {entry.body ? (
                          <>
                            <br />
                            {entry.body}
                          </>
                        ) : null}
                        <small>{new Date(entry.occurred_at).toLocaleString('en-GB')}</small>
                      </p>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="muted">No communications logged yet.</p>
              )}
              <form action={addCommunication.bind(null, id)} className="profile-form crm-form">
                <div className="form-row">
                  <label>
                    Direction
                    <select name="direction" defaultValue="outbound">
                      <option value="outbound">Outbound</option>
                      <option value="inbound">Inbound</option>
                    </select>
                  </label>
                  <label>
                    Channel
                    <select name="channel" defaultValue="email">
                      <option value="email">Email</option>
                      <option value="phone">Phone</option>
                      <option value="whatsapp">WhatsApp</option>
                      <option value="meeting">Meeting</option>
                      <option value="other">Other</option>
                    </select>
                  </label>
                </div>
                <label>
                  Summary *
                  <input
                    name="summary"
                    required
                    maxLength={300}
                    placeholder="e.g. Sent intro deck"
                  />
                </label>
                <label>
                  Details
                  <textarea name="body" maxLength={10000} rows={3} />
                </label>
                <label>
                  Date <input name="occurred_at" type="date" />
                </label>
                <button className="outline-button" type="submit">
                  Log communication
                </button>
              </form>
            </div>

            <div className="growth-panel">
              <div className="kicker">NOTES</div>
              <h2>Working notes</h2>
              {notes.length ? (
                <div className="timeline">
                  {notes.map((note) => (
                    <div key={note.id}>
                      <span className="timeline-dot" />
                      <p>
                        {note.body}
                        <small>{new Date(note.created_at).toLocaleString('en-GB')}</small>
                      </p>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="muted">No notes yet.</p>
              )}
              <form action={addNote.bind(null, id)} className="profile-form crm-form">
                <label>
                  Note
                  <textarea name="body" required maxLength={5000} rows={3} />
                </label>
                <button className="outline-button" type="submit">
                  Add note
                </button>
              </form>
            </div>

            <div className="growth-panel">
              <div className="kicker">OPPORTUNITIES</div>
              <h2>Deals in motion</h2>
              {opportunities.length ? (
                <div className="crm-opportunities">
                  {opportunities.map((opportunity) => (
                    <div key={opportunity.id} className="crm-opportunity">
                      <div className="crm-opportunity-head">
                        <b>{opportunity.name}</b>
                        <span className="badge">{opportunity.stage}</span>
                      </div>
                      <small>
                        {opportunity.service ? `${opportunity.service} · ` : ''}
                        {opportunity.budget_min != null || opportunity.budget_max != null
                          ? `${opportunity.currency} ${opportunity.budget_min ?? 0}–${opportunity.budget_max ?? '—'} (indicative) · `
                          : ''}
                        probability {opportunity.probability}%
                        {opportunity.expected_close
                          ? ` · target ${opportunity.expected_close}`
                          : ''}
                      </small>
                      {opportunity.notes ? <p>{opportunity.notes}</p> : null}
                      <form
                        action={setOpportunityStage.bind(null, opportunity.id, id)}
                        className="stage-form"
                      >
                        <select name="stage" defaultValue={opportunity.stage}>
                          {[
                            'lead',
                            'qualified',
                            'discovery',
                            'proposal',
                            'negotiation',
                            'won',
                            'lost',
                          ].map((stage) => (
                            <option key={stage} value={stage}>
                              {stage}
                            </option>
                          ))}
                        </select>
                        <button className="outline-button" type="submit">
                          Update
                        </button>
                      </form>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="muted">No opportunities yet.</p>
              )}
              <form action={addOpportunity.bind(null, id)} className="profile-form crm-form">
                <label>
                  Opportunity name *
                  <input
                    name="name"
                    required
                    maxLength={200}
                    placeholder="e.g. Website rebuild for Q1"
                  />
                </label>
                <div className="form-row">
                  <label>
                    Service
                    <input name="service" maxLength={60} placeholder="web-development" />
                  </label>
                  <label>
                    Currency
                    <input name="currency" maxLength={3} defaultValue="USD" />
                  </label>
                </div>
                <div className="form-row">
                  <label>
                    Budget min
                    <input name="budget_min" inputMode="decimal" placeholder="2500" />
                  </label>
                  <label>
                    Budget max
                    <input name="budget_max" inputMode="decimal" placeholder="6000" />
                  </label>
                </div>
                <label>
                  Probability{' '}
                  <input name="probability" type="number" min={0} max={100} defaultValue={20} />
                </label>
                <label>
                  Target close
                  <input name="expected_close" type="date" />
                </label>
                <label>
                  Notes
                  <input name="notes" maxLength={4000} />
                </label>
                <button className="outline-button" type="submit">
                  Add opportunity
                </button>
              </form>
            </div>

            <div className="growth-panel crm-panel-wide">
              <div className="kicker">PROPOSALS</div>
              <h2>Proposals from this relationship</h2>
              {proposals.length ? (
                <div className="crm-proposals">
                  {proposals.map((proposal) => (
                    <div key={proposal.id} className="crm-opportunity">
                      <div className="crm-opportunity-head">
                        <b>{proposal.title}</b>
                        <span className="badge">
                          {proposal.status} · v{proposal.version}
                        </span>
                      </div>
                      <small>
                        {proposal.service ? `${proposal.service} · ` : ''}
                        {proposal.budget_min != null || proposal.budget_max != null
                          ? `${proposal.currency} ${proposal.budget_min ?? 0}–${proposal.budget_max ?? '—'} (indicative range, not a fixed quote) · `
                          : ''}
                        {proposal.valid_until
                          ? `valid until ${proposal.valid_until}`
                          : 'no expiry set'}
                      </small>
                      {proposal.scope ? (
                        <details>
                          <summary>Scope, deliverables & assumptions</summary>
                          {proposal.scope ? (
                            <>
                              <b>Scope</b>
                              <p>{proposal.scope}</p>
                            </>
                          ) : null}
                          {proposal.deliverables ? (
                            <>
                              <b>Deliverables</b>
                              <p>{proposal.deliverables}</p>
                            </>
                          ) : null}
                          {proposal.assumptions ? (
                            <>
                              <b>Assumptions</b>
                              <p>{proposal.assumptions}</p>
                            </>
                          ) : null}
                        </details>
                      ) : null}
                      <div className="crm-proposal-actions">
                        <form
                          action={setProposalStatus.bind(null, proposal.id, id)}
                          className="stage-form"
                        >
                          <select name="status" defaultValue={proposal.status}>
                            {['draft', 'sent', 'accepted', 'declined', 'expired'].map((status) => (
                              <option key={status} value={status}>
                                {status}
                              </option>
                            ))}
                          </select>
                          <input
                            name="revision"
                            maxLength={2000}
                            placeholder="Revision note (optional)"
                          />
                          <button className="outline-button" type="submit">
                            Update
                          </button>
                        </form>
                        {proposal.status === 'accepted' && (
                          <form action={createProjectFromProposal.bind(null, proposal.id, id)}>
                            <button className="gold-button" type="submit">
                              Create delivery project →
                            </button>
                          </form>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="muted">No proposals yet.</p>
              )}
              <form action={addProposal.bind(null, id)} className="profile-form crm-form">
                <label>
                  Proposal title *
                  <input
                    name="title"
                    required
                    maxLength={200}
                    placeholder="e.g. KERIFEM × … — Website &amp; brand refresh"
                  />
                </label>
                <div className="form-row">
                  <label>
                    Service
                    <input name="service" maxLength={60} />
                  </label>
                  <label>
                    Currency
                    <input name="currency" maxLength={3} defaultValue="USD" />
                  </label>
                </div>
                <div className="form-row">
                  <label>
                    Budget min
                    <input name="budget_min" inputMode="decimal" />
                  </label>
                  <label>
                    Budget max
                    <input name="budget_max" inputMode="decimal" />
                  </label>
                </div>
                <label>
                  Scope
                  <textarea name="scope" maxLength={10000} rows={3} />
                </label>
                <label>
                  Deliverables
                  <textarea name="deliverables" maxLength={10000} rows={3} />
                </label>
                <label>
                  Assumptions & exclusions
                  <textarea name="assumptions" maxLength={10000} rows={3} />
                </label>
                <label>
                  Valid until
                  <input name="valid_until" type="date" />
                </label>
                {opportunities.length > 0 && (
                  <label>
                    Link to opportunity
                    <select name="opportunity_id" defaultValue="">
                      <option value="">— none —</option>
                      {opportunities.map((opportunity) => (
                        <option key={opportunity.id} value={opportunity.id}>
                          {opportunity.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <button className="outline-button" type="submit">
                  Draft proposal
                </button>
              </form>
            </div>
          </div>
        </section>
      )}
      {prospect && (
        <div style={{ marginTop: '1.5rem' }}>
          <DocumentsPanel db={db} entityType="prospect" entityId={prospect.id} notice={docnotice} />
        </div>
      )}
    </div>
  );
}
