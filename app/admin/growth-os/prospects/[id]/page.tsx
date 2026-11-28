import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { ArrowLeft, ExternalLink } from 'lucide-react';
import { paidProvidersAllowed } from '@/lib/growth/cost-policy';
import { requireOwner } from '@/lib/admin-auth';
import { stageLabel, stages, type Prospect } from '@/lib/growthos';
import { findHunterContacts } from '../../contact-actions';
import { changeStage, deleteProspect, saveProspect } from '../../actions';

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
  searchParams: Promise<{ notice?: string; match?: string; reasons?: string }>;
}) {
  const db = await requireOwner();
  const { id } = await params;
  const { notice, match, reasons } = await searchParams;
  if (id !== 'new' && !z.string().uuid().safeParse(id).success) notFound();
  let prospect: Prospect | null = null;
  let events: Entry[] = [];
  let activityError = false;
  let contacts: Contact[] = [];
  let contactsError = false;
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
          {reasons
            ? `Signals: ${decodeURIComponent(reasons)}. `
            : ''}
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
    </div>
  );
}
