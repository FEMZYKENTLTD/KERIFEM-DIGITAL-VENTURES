import { requireOwner } from '@/lib/admin-auth';
import { saveEnquiry } from '../../actions';
import { BUDGET_OPTIONS, CONTACT_METHODS, SERVICE_OPTIONS, TIMELINES } from '@/lib/content';
import { LEGACY_BUDGET_OPTIONS } from '@/lib/budget';

export const dynamic = 'force-dynamic';

const ALL_BUDGETS = [...BUDGET_OPTIONS, ...LEGACY_BUDGET_OPTIONS];

/**
 * Owner-logged enquiry. The public form is the primary path; this page exists for
 * enquiries that arrive out-of-band (call, WhatsApp, referral) so they land in the
 * same inbox, workflow and analytics path. Never used by the public site.
 */
export default async function NewEnquiryPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireOwner();
  const params = await searchParams;
  const notice = typeof params.notice === 'string' ? params.notice : undefined;
  return (
    <div className="admin-wrap" style={{ maxWidth: 760 }}>
      <p className="admin-eyebrow">
        <span /> OWNER-ENTERED ENQUIRY
      </p>
      <h1>Log an enquiry</h1>
      <p className="admin-hint">
        For enquiries that reached you directly — call, WhatsApp, referral. It lands in the same
        inbox with workflow status <code>new</code> and notification marked{' '}
        <code>not_configured</code> (no email is sent).
      </p>
      {notice === 'invalid' && (
        <div className="admin-notice" role="alert">
          Please check the entries — the same validation rules as the public form apply.
        </div>
      )}
      {notice === 'failed' && (
        <div className="admin-notice" role="alert">
          The enquiry could not be saved. Check the database connection and try again.
        </div>
      )}
      <form action={saveEnquiry.bind(null, 'new')} className="admin-wrap-form">
        <label>
          Full name *
          <input name="name" required maxLength={120} minLength={2} autoComplete="name" />
        </label>
        <div className="form-row-2col">
          <label>
            Email *<input name="email" type="email" required maxLength={254} autoComplete="email" />
          </label>
          <label>
            Phone / WhatsApp *
            <input name="phone" required maxLength={24} placeholder="+234 …" autoComplete="tel" />
          </label>
        </div>
        <div className="form-row-2col">
          <label>
            Country *<input name="country" required maxLength={100} autoComplete="country-name" />
          </label>
          <label>
            Project title
            <input name="projectTitle" maxLength={160} />
          </label>
        </div>
        <div className="form-row-2col">
          <label>
            Service *
            <select name="service" required defaultValue="">
              <option value="" disabled>
                Select…
              </option>
              {SERVICE_OPTIONS.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>
          <label>
            Budget (indicative)
            <select name="budget" defaultValue="">
              <option value="">Not specified</option>
              {ALL_BUDGETS.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="form-row-2col">
          <label>
            Timeline *
            <select name="timeline" required defaultValue="">
              <option value="" disabled>
                Select…
              </option>
              {TIMELINES.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>
          <label>
            Preferred contact *
            <select name="contactMethod" required defaultValue="">
              <option value="" disabled>
                Select…
              </option>
              {CONTACT_METHODS.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label>
          Reference URL
          <input name="reference" type="url" maxLength={500} placeholder="https://" />
        </label>
        <label>
          Project description *
          <textarea name="message" required minLength={20} maxLength={4000} rows={6} />
        </label>
        <button type="submit" className="admin-primary-action">
          Save enquiry
        </button>
      </form>
    </div>
  );
}
