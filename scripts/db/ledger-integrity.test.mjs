import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Ledger content equivalence — guards deliverable 11.
 *
 * WHAT THIS PROTECTS
 * ------------------
 * Two earlier documents established that 9 migrations carry different VERSION strings in
 * production than in the repository, and that 5 production entries have no repository file.
 * Neither answered the question that actually governs disaster recovery:
 *
 *     do the repository files contain the SAME STATEMENTS production recorded?
 *
 * The 2026-12-06 investigation answered it by normalising both sides and comparing md5s:
 * 11 of the 12 shared migrations are statement-identical, so the 9 version mismatches are
 * purely bookkeeping. exactly one migration (growthos_gmail_connection) has a real content
 * divergence.
 *
 * THAT RESULT IS FRAGILE IN BOTH DIRECTIONS, which is why it needs a test:
 *
 *   1. Editing any repository migration silently breaks the equivalence claim. The evidence
 *      JSON would then describe a lineage that no longer exists, and the dr-drill and
 *      production-fidelity suites would not notice — they assert the effect on a fresh
 *      database, not the identity of the statements that produced production.
 *
 *   2. "Aligning" the one text difference by editing either side would be work done to satisfy
 *      a comparator rather than a database, since the catalog state is already identical. A test
 *      that only compared raw text would invite exactly that. This test asserts the catalog
 *      equivalence instead, and pins the reason (statement grouping).
 *
 * The normalisation below is the same one used to produce the evidence file. It is asserted
 * against that file, so the two cannot drift.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const EVIDENCE = path.join(
  root,
  'docs/production-reconciliation-2026-12-12/evidence/ledger-content-equivalence-2026-12-06.json',
);
const MIGRATIONS = path.join(root, 'supabase/migrations');

/**
 * Normalise SQL for content comparison.
 *
 * Strips INLINE and whole-line comments, removes all whitespace, lowercases, and drops the
 * transaction wrappers. Every one of these steps exists because leaving it out produced a
 * FALSE DIFFERENCE during the original investigation:
 *
 *   - inline trailing comments only  -> two identical migrations looked different
 *   - no lowercasing                 -> four identical migrations looked different
 *   - whitespace retained            -> every reformatted file looked different
 *
 * A comparator bug that only exists in the comparator is not a finding. This function is the
 * single definition used by both the evidence producer and this guard.
 */
function normalise(sql) {
  return sql
    .split('\n')
    .map((line) => line.replace(/(^|\s)--.*$/, '').replace(/\s/g, ''))
    .filter((line) => line && !['BEGIN;', 'COMMIT;'].includes(line.toUpperCase()))
    .join('')
    .toLowerCase();
}

const md5 = (s) => createHash('md5').update(s).digest('hex');

function repoMigrations() {
  const out = new Map();
  for (const file of readdirSync(MIGRATIONS)) {
    if (!file.endsWith('.sql')) continue;
    const [version, ...rest] = file.slice(0, -4).split('_');
    out.set(rest.join('_'), {
      version,
      file: path.join('supabase/migrations', file),
      digest: md5(normalise(readFileSync(path.join(MIGRATIONS, file), 'utf8'))),
    });
  }
  return out;
}

const evidence = JSON.parse(readFileSync(EVIDENCE, 'utf8'));

test('the evidence covers every production ledger entry exactly once', () => {
  const versions = evidence.entries.map((e) => e.production_version);
  assert.equal(new Set(versions).size, versions.length, 'duplicate production versions');
  assert.equal(versions.length, evidence._headline.production_entries);
  assert.equal(versions.length, 17, 'production ledger had 17 entries when captured');
});

test('the headline counts agree with the entries', () => {
  const identical = evidence.entries.filter((e) => e.identical === true);
  const divergent = evidence.entries.filter((e) => e.identical === false);
  const absent = evidence.entries.filter((e) => e.identical === null);

  assert.equal(identical.length, evidence._headline.statement_identical);
  assert.equal(divergent.length, evidence._headline.text_differences);
  assert.equal(absent.length, evidence._headline.no_repository_file);

  // The claim that makes the 9 version mismatches tolerable: all of them are content-identical.
  assert.equal(
    evidence._headline.version_mismatched_but_content_identical,
    evidence._headline.version_label_mismatches,
    'every version mismatch must remain statement-identical, or the mismatch stops being bookkeeping',
  );
});

test('every migration recorded as identical is still byte-identical after normalisation', () => {
  const repo = repoMigrations();
  const identical = evidence.entries.filter((e) => e.identical === true);
  assert.ok(identical.length >= 10, 'expected at least ten statement-identical migrations');

  for (const entry of identical) {
    const actual = repo.get(entry.name);
    assert.ok(actual, `${entry.name}: repository file has disappeared`);
    assert.equal(
      actual.digest,
      entry.production_normalised_md5,
      `${entry.name}: repository statements no longer match what production recorded. ` +
        'If this is a deliberate change, it is a NEW divergence and must be recorded as one — ' +
        'the version-label mismatch is only benign while the content is identical.',
    );
  }
});

test('the one text difference is statement grouping, NOT a privilege difference', () => {
  const divergent = evidence.entries.filter((e) => e.identical === false);
  assert.equal(divergent.length, 1, 'a second text difference has appeared — investigate');
  assert.equal(divergent[0].name, 'growthos_gmail_connection');

  // THE TRAP THIS GUARDS, hit once already: production consolidates all three functions into a
  // single multi-target REVOKE/GRANT, while the repository groups growth_gmail_status after its
  // own definition. So the NUMBER of revoke/grant statements differs while the set of
  // privileges is identical. Counting statements and concluding "divergence" is wrong; the
  // catalog equivalence was established by EXECUTING both variants and comparing
  // pg_get_functiondef and pg_proc.proacl.
  const eq = divergent[0].catalog_equivalence;
  assert.equal(
    eq?.acl_equal,
    true,
    'the gmail entry must be catalog-equivalent, proven by execution',
  );
  assert.equal(eq?.definition_equal, true);
  assert.ok(eq?.method, 'catalog equivalence must name how it was established');

  // Same privilege TARGETS on both sides is the real claim.
  const file = path.join(root, divergent[0].repository_file);
  const targets = (normalise(readFileSync(file, 'utf8')).match(/growth_[a-z_]+/g) || []).sort();
  // Note: whitespace removal glues the following keyword onto the identifier
  // (`..._audit_id_seqfrompublic`), so match as a prefix rather than for equality.
  assert.ok(
    targets.some((t) => t.startsWith('growth_gmail_connection_audit_id_seq')),
    'the sequence revoke must be present in the repository (it is also present in production)',
  );
});

test('no repository migration was renumbered to hide the version mismatch', () => {
  // The 9 mismatches exist because production stores application times and the repository uses
  // authored times. Renumbering the files would make labels agree while rewriting published
  // migration filenames — explicitly deferred to an owner decision, never taken silently.
  const repo = repoMigrations();
  const mismatched = evidence.entries.filter(
    (e) => e.identical === true && e.production_version !== e.repository_version,
  );
  assert.equal(mismatched.length, 9, 'the set of version-mismatched migrations changed size');

  for (const entry of mismatched) {
    const actual = repo.get(entry.name);
    assert.equal(
      actual.version,
      entry.repository_version,
      `${entry.name}: repository version changed from ${entry.repository_version} to ` +
        `${actual.version}. Renumbering is an owner decision (deliverable 15, option D) and ` +
        'must not be done as part of routine work.',
    );
  }
});

test('the five production-only entries are still absent and still documented', () => {
  const absent = evidence.entries.filter((e) => e.identical === null);
  assert.equal(absent.length, 5);

  const preserved = JSON.parse(
    readFileSync(
      path.join(
        root,
        'docs/production-reconciliation-2026-12-12/evidence/production-only-entries-2026-12-12.json',
      ),
      'utf8',
    ),
  );
  const documented = new Set(preserved.entries.map((e) => e.name));

  for (const entry of absent) {
    // No file must exist. Inventing one to make the counts agree is the failure mode this
    // guards: the five entries are individually documented, never synthesised.
    assert.ok(
      documented.has(entry.name),
      `${entry.name} is no longer preserved verbatim in the production-only evidence file`,
    );
    assert.equal(
      readdirSync(MIGRATIONS).filter((f) => f.endsWith(`_${entry.name}.sql`)).length,
      0,
      `${entry.name}: a repository migration now exists for a production-only entry. ` +
        'If that is intentional it must be the enquiries baseline, which has a different name.',
    );
  }
});
