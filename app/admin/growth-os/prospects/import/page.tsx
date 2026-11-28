import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { requireOwner } from '@/lib/admin-auth';
import { importOsm } from '../../osm-actions';
import { importProspects } from '../../import-actions';
export default async function ImportPage({
  searchParams,
}: {
  searchParams: Promise<{
    notice?: string;
    imported?: string;
    skipped?: string;
    osm?: string;
    added?: string;
    duplicates?: string;
    eligible?: string;
  }>;
}) {
  await requireOwner();
  const p = await searchParams;
  return (
    <div className="growth-content">
      <Link className="back-link" href="/admin/growth-os/prospects">
        <ArrowLeft size={16} /> All prospects
      </Link>
      <div className="page-heading">
        <div>
          <div className="kicker">
            <span /> ADD YOUR DATA
          </div>
          <h1>
            Import prospects<span className="gold">.</span>
          </h1>
          <p>Bring in business records you are permitted to use.</p>
        </div>
      </div>
      {p.notice && (
        <div role="status" className={p.notice === 'done' ? 'success-alert' : 'alert'}>
          {p.notice === 'done'
            ? `Import completed: ${Number(p.imported) || 0} added, ${Number(p.skipped) || 0} potential duplicates skipped.`
            : p.notice === 'invalid'
              ? 'Invalid CSV. Check the headers, values, file size and row limit; nothing was imported.'
              : 'Import failed. Check the migration and database connection; nothing was imported.'}
        </div>
      )}
      {p.osm && (
        <div role="status" className={p.osm === 'done' ? 'success-alert' : 'alert'}>
          {p.osm === 'done'
            ? `OpenStreetMap import: ${Number(p.added) || 0} added, ${Number(p.duplicates) || 0} possible duplicates skipped. ${Number(p.eligible) || 0} matched; only the first 100 were considered.`
            : p.osm === 'empty'
              ? 'No matching records found. Missing listing data does not prove a website is absent.'
              : p.osm === 'invalid'
                ? 'Invalid extract, missing confirmation or file too large; nothing imported.'
                : 'Import failed; nothing imported.'}
        </div>
      )}
      <section className="growth-panel">
        <div className="kicker">NO WEBSITE LISTED</div>
        <h2>Import an OpenStreetMap extract</h2>
        <p className="muted">
          Use an Overpass JSON extract you are permitted to use, from your chosen US city. This free
          local import selects supported real estate, construction, legal and medical tags when a
          website is missing or a social/listing URL is supplied. It does not search the web or call
          Overpass. Coverage and tags may be incomplete: a missing website is not proof of absence.
        </p>
        <p className="field-hint">
          Maximum 1 MB, 2,000 elements; the first 100 eligible records are imported without
          overwriting possible duplicates. Names, category, location, listed email/phone, website
          and an OpenStreetMap source link are stored when available. Review all details. Data ©
          OpenStreetMap contributors under ODbL; attribution and applicable sharing obligations
          apply.{' '}
          <a
            href="https://www.openstreetmap.org/copyright"
            target="_blank"
            rel="noopener noreferrer"
          >
            OpenStreetMap licence
          </a>
          .
        </p>
        <form className="profile-form" action={importOsm}>
          <label>
            Overpass JSON extract
            <input type="file" name="osm_file" accept=".json,application/json" required />
          </label>
          <label className="discovery-consent">
            <input type="checkbox" name="osm_confirm" value="yes" required /> I am entitled to use
            the data and will review its licence and accuracy.
          </label>
          <button className="gold-button">Import candidates</button>
        </form>
      </section>
      <div className="profile-grid">
        <section className="growth-panel">
          <div className="kicker">CSV IMPORT</div>
          <h2>Upload your file</h2>
          <p className="muted">
            Up to 100 records and 64 KB per upload. All rows are validated before an atomic import.
            Existing records are never overwritten.
          </p>
          <form className="profile-form" action={importProspects}>
            <label>
              CSV file
              <input type="file" name="file" accept=".csv,text/csv" required />
            </label>
            <button className="gold-button">Import prospects</button>
          </form>
        </section>
        <section className="growth-panel">
          <div className="kicker">FILE FORMAT</div>
          <h2>Before you import</h2>
          <p className="muted">
            Use a header row. Required column: <code>name</code>. Optional columns:{' '}
            <code>website, industry, location, email, email_source, notes</code>. URLs must include
            http:// or https://. Email addresses remain unverified.
          </p>
          <div className="mini-divider" />
          <p className="muted">
            A matching website, email, or name and location is skipped as a possible duplicate. This
            is conservative and may miss variants or skip similar businesses; review your records
            after import.
          </p>
        </section>
      </div>
    </div>
  );
}
