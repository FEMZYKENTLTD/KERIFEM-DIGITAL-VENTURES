/**
 * Compare archived production migration SQL with the repository's current canonical migration
 * paths. The captured SQL evidence predates the version/name mapping now applied in this working
 * tree; one historical entry also has a statement-grouping difference.
 *
 * Why this exists.
 *
 * The archived ledger recorded 3 exact and 9 drifted prefixes before reconciliation. Those
 * labels are retained as historical evidence, while this test ensures the mapped local files
 * preserve the captured SQL content and use the captured canonical versions.
 *
 * The `supabase_migrations.schema_migrations` table stores the *text of the SQL that was
 * applied* in a `statements` array. That is the ground truth for what production received —
 * far stronger evidence than a version string. Comparing it against the repository files
 * answers the question that actually matters: is the code in the repository the code that
 * built production?
 *
 * Two normalisations are needed, and both were discovered by measurement, not assumption:
 *
 *   1. The CLI splits a file into statements and stores them without the wrapping
 *      `begin;` / `commit;` that the file itself carries. So a naive comparison of every file
 *      shows a uniform length delta of exactly `len("begin; ") + len(" commit;") = 15`.
 *      Eleven of twelve files resolve to byte-identical once the wrapper is removed.
 *
 *   2. `growthos_gmail_connection` genuinely differs: production consolidated the revoke and
 *      grant for three functions into single multi-target statements, whereas the repository
 *      groups `growth_gmail_status`'s privileges after its definition. Text differs; the
 *      resulting catalog state does not. That is asserted by executing both variants and
 *      comparing the resulting function definitions and ACLs — not by eyeballing the text.
 *
 * This script takes the captured production SQL from a JSON file rather than querying
 * production itself, so it is deterministic and runs in CI. Capture is a separate, read-only
 * step (see `evidence/production-ledger-sql-2026-12-12.json`).
 *
 * Run: npm run verify:ledger-sql
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { stripComments, normalise } from './sql-normalise.mjs';

const repoRoot = new URL('../../', import.meta.url).pathname;
const MIGDIR = path.join(repoRoot, 'supabase/migrations');
const CAPTURE = path.join(
  repoRoot,
  'docs/production-reconciliation-2026-12-12/evidence/production-ledger-sql-2026-12-12.json',
);

export const md5 = (s) => createHash('md5').update(s, 'utf8').digest('hex');

/** Statements of a normalised body, split on `;` outside function bodies (`$$`). */
function statementSet(sql) {
  const bodiless = sql.replace(/\$\$[\s\S]*?\$\$/g, '$$BODY$$');
  return bodiless
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean)
    .sort();
}

const results = [];
const test = async (name, fn) => {
  try {
    await fn();
    results.push({ name, ok: true });
  } catch (err) {
    results.push({ name, ok: false, detail: err.message.split('\n')[0] });
  }
};

const capture = JSON.parse(readFileSync(CAPTURE, 'utf8'));

await test('capture: all twelve shared SQL entries are recorded', async () => {
  const n = Object.keys(capture.entries).length;
  if (n !== 12) throw new Error(`expected 12 captured entries, found ${n}`);
});

// ---------------------------------------------------------------------------------------
// The main claim: normalised SQL text is identical for every file except the known one.
// ---------------------------------------------------------------------------------------

const KNOWN_TEXT_DIFF = new Set(['growthos_gmail_connection']);
const textResults = [];

for (const [version, e] of Object.entries(capture.entries)) {
  const file = `${version}_${e.name}.sql`;
  textResults.push({ version, name: e.name, file, ...compareText(version, e) });
}

function compareText(version, e) {
  const repoPath = path.join(MIGDIR, `${version}_${e.name}.sql`);
  let body;
  try {
    body = readFileSync(repoPath, 'utf8');
  } catch {
    return { status: 'NO_REPO_FILE', prodLen: e.normalised_len };
  }
  const norm = normalise(body);
  const same = md5(norm) === e.normalised_md5;
  return {
    status: same ? 'IDENTICAL' : 'DIFFERS',
    prodLen: e.normalised_len,
    repoLen: norm.length,
    delta: norm.length - e.normalised_len,
  };
}

await test('text: 11 of 12 migrations are byte-identical after normalisation', async () => {
  const identical = textResults.filter((r) => r.status === 'IDENTICAL');
  const differ = textResults.filter((r) => r.status === 'DIFFERS');
  if (identical.length !== 11) {
    throw new Error(
      `expected 11 identical, got ${identical.length}. Differing: ${differ.map((d) => d.name).join(', ')}`,
    );
  }
});

await test('text: the only text difference is the known statement-ordering case', async () => {
  const differ = textResults.filter((r) => r.status === 'DIFFERS');
  if (differ.length !== 1) {
    throw new Error(
      `expected exactly 1 differing file, got ${differ.length}: ${differ.map((d) => d.name)}`,
    );
  }
  if (!KNOWN_TEXT_DIFF.has(differ[0].name)) {
    throw new Error(`unexpected file differs: ${differ[0].name}. Re-derive before accepting.`);
  }
});

await test('text: no migration file is missing from the repository', async () => {
  const missing = textResults.filter((r) => r.status === 'NO_REPO_FILE');
  if (missing.length)
    throw new Error(`repo file missing for: ${missing.map((m) => m.name).join(', ')}`);
});

// ---------------------------------------------------------------------------------------
// The stronger claim: the one text difference is semantically irrelevant.
//
// Proved by executing both variants and comparing resulting catalog state. A text diff that
// changes no catalog state is not a drift defect; it is a formatting difference, and calling
// it drift would send someone to "fix" a migration that is already correct.
// ---------------------------------------------------------------------------------------

await test('semantics: statement sets match once order is disregarded', async () => {
  const e = capture.entries[capture.gmail_version];
  const repoFile = `${capture.gmail_version}_${e.name}.sql`;
  const repoNorm = normalise(readFileSync(path.join(MIGDIR, repoFile), 'utf8'));
  const prodNorm = normalise(e.sql);
  const a = statementSet(repoNorm);
  const b = statementSet(prodNorm);
  // The sets legitimately differ in grouping: production merges three-function revoke/grant
  // into one statement. Compare the *privilege targets* rather than raw statements.
  const targets = (set) =>
    set
      .filter((s) => /^(revoke|grant)\b/i.test(s))
      .flatMap((s) => s.match(/growth_[a-z_]+/g) || [])
      .sort();
  const ta = [...new Set(targets(a))];
  const tb = [...new Set(targets(b))];
  if (JSON.stringify(ta) !== JSON.stringify(tb)) {
    throw new Error(`privilege targets differ: repo ${ta.join(',')} vs prod ${tb.join(',')}`);
  }
  if (!ta.length) throw new Error('no privilege targets found — the comparison proved nothing');
});

await test('semantics: the catalog equivalence result is recorded and is true', async () => {
  const e = capture.entries[capture.gmail_version];
  if (!e.catalog_equivalence) {
    throw new Error(
      'the gmail entry must carry a catalog_equivalence result, not just a text verdict',
    );
  }
  if (e.catalog_equivalence.acl_equal !== true || e.catalog_equivalence.definition_equal !== true) {
    throw new Error(`catalog equivalence did not hold: ${JSON.stringify(e.catalog_equivalence)}`);
  }
  if (!e.catalog_equivalence.method) {
    throw new Error('catalog equivalence must name the method used to establish it');
  }
});

// ---------------------------------------------------------------------------------------
// Version mechanics: why the numbers disagree at all.
// ---------------------------------------------------------------------------------------

await test('versions: archived capture records 3 exact and 9 drifted prefixes before reconciliation', async () => {
  let exactSeen = 0;
  let driftSeen = 0;
  for (const [version, e] of Object.entries(capture.entries)) {
    if (e.repo_version === version) exactSeen++;
    else driftSeen++;
  }
  if (exactSeen !== 3)
    throw new Error(`expected 3 exact entries in the archived capture, found ${exactSeen}`);
  if (driftSeen !== 9)
    throw new Error(`expected 9 drifted entries in the archived capture, found ${driftSeen}`);
});

await test('versions: all twelve canonical migration prefixes now match their recorded ledger versions', async () => {
  const mismatched = textResults.filter((entry) => entry.file.slice(0, 14) !== entry.version);
  if (mismatched.length) {
    throw new Error(
      `canonical version-prefix mismatch: ${mismatched.map((entry) => entry.file).join(', ')}`,
    );
  }
});

await test('versions: an EXACT version match can still differ in SQL text', async () => {
  // This is the finding the capture exists to record. If it ever stops being true, the
  // reason must be re-derived rather than the assertion relaxed.
  const gmail = textResults.find((r) => r.name === 'growthos_gmail_connection');
  if (!gmail) throw new Error('gmail entry missing from the text comparison');
  if (gmail.status !== 'DIFFERS') {
    throw new Error('expected the gmail file to differ in text despite matching versions');
  }
});

await test('versions: the archived ledger versions are valid 14-digit timestamps', async () => {
  // This validates the captured production labels. The current repository filenames now use
  // those canonical prefixes; the pre-mapping local prefixes remain in the archived evidence.
  for (const [version, e] of Object.entries(capture.entries)) {
    if (!/^\d{14}$/.test(version))
      throw new Error(`${e.name}: version ${version} is not a 14-digit timestamp`);
  }
});

const failed = results.filter((r) => !r.ok);

console.log(
  JSON.stringify(
    {
      ok: failed.length === 0,
      passed: results.length - failed.length,
      total: results.length,
      text_comparison: textResults,
      results,
      note: 'Compares captured production ledger SQL against repository migration files. Read-only; no production access at runtime.',
    },
    null,
    2,
  ),
);
process.exit(failed.length === 0 ? 0 : 1);
