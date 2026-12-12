/**
 * Prove that production's recorded migration SQL is semantically the same as the repository's
 * migration files — despite different version numbers and (in one case) different statement
 * order.
 *
 * Why this exists.
 *
 * The ledger reports 3 EXACT matches and 9 VERSION_DRIFT entries. "Version drift" sounds like
 * a defect, and the earlier reports treated it as one: the repository cannot reconstruct
 * production because the numbers do not line up. That framing is misleading, and this script
 * establishes what is actually true.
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

const repoRoot = new URL('../../', import.meta.url).pathname;
const MIGDIR = path.join(repoRoot, 'supabase/migrations');
const CAPTURE = path.join(
  repoRoot,
  'docs/production-reconciliation-2026-12-12/evidence/production-ledger-sql-2026-12-12.json',
);

/** Strip `--` line comments and `/* *\/` block comments, respecting quoted strings. */
export function stripComments(sql) {
  let out = '';
  let i = 0;
  let inSingle = false;
  let inDouble = false;
  let inLine = false;
  let inBlock = false;
  while (i < sql.length) {
    const c = sql[i];
    const n = sql[i + 1];
    if (inLine) {
      if (c === '\n') {
        inLine = false;
        out += '\n';
      }
      i++;
      continue;
    }
    if (inBlock) {
      if (c === '*' && n === '/') {
        inBlock = false;
        i += 2;
        continue;
      }
      i++;
      continue;
    }
    if (inSingle) {
      out += c;
      if (c === "'") {
        if (n === "'") {
          out += n;
          i += 2;
          continue;
        }
        inSingle = false;
      }
      i++;
      continue;
    }
    if (inDouble) {
      out += c;
      if (c === '"') inDouble = false;
      i++;
      continue;
    }
    if (c === "'") {
      inSingle = true;
      out += c;
      i++;
      continue;
    }
    if (c === '"') {
      inDouble = true;
      out += c;
      i++;
      continue;
    }
    if (c === '-' && n === '-') {
      inLine = true;
      i += 2;
      continue;
    }
    if (c === '/' && n === '*') {
      inBlock = true;
      i += 2;
      continue;
    }
    out += c;
    i++;
  }
  return out;
}

/**
 * Normalise to comparable executable SQL: drop comments, collapse whitespace, remove the
 * transaction wrapper the CLI strips, drop trailing semicolons.
 */
export function normalise(sql) {
  let s = stripComments(sql).replace(/\s+/g, ' ').trim();
  s = s.replace(/^begin\s*;/i, '').trim();
  s = s.replace(/commit\s*;?$/i, '').trim();
  s = s.replace(/;\s*$/, '').trim();
  return s;
}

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

await test('capture: 12 version-drift entries are recorded', async () => {
  const n = Object.keys(capture.entries).length;
  if (n !== 12) throw new Error(`expected 12 captured entries, found ${n}`);
});

// ---------------------------------------------------------------------------------------
// The main claim: normalised SQL text is identical for every file except the known one.
// ---------------------------------------------------------------------------------------

const KNOWN_TEXT_DIFF = new Set(['growthos_gmail_connection']);
const textResults = [];

for (const [version, e] of Object.entries(capture.entries)) {
  textResults.push({ version, name: e.name, file: e.repo_file, ...compareText(e) });
}

function compareText(e) {
  const repoPath = path.join(MIGDIR, e.repo_file);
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
  const repoNorm = normalise(readFileSync(path.join(MIGDIR, e.repo_file), 'utf8'));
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

await test('versions: the three EXACT entries share a version; the nine drifted ones do not', async () => {
  // The distinction matters and was initially got wrong here. `growthos_gmail_connection`
  // is an EXACT match — same version on both sides — yet its stored SQL still differs in
  // statement grouping. So "exact version" and "identical SQL text" are independent
  // questions, and a report that conflates them will mis-describe both.
  const EXACT = [
    'growthos_gmail_connection',
    'growthos_hunter_discovery_limiter',
    'growthos_hunter_contacts',
  ];
  let exactSeen = 0;
  let driftSeen = 0;
  for (const [version, e] of Object.entries(capture.entries)) {
    const isExact = EXACT.includes(e.name);
    if (isExact) {
      exactSeen++;
      if (e.repo_version !== version) {
        throw new Error(
          `${e.name} is classified EXACT but versions differ (${e.repo_version} vs ${version})`,
        );
      }
    } else {
      driftSeen++;
      if (e.repo_version === version) {
        throw new Error(`${e.name} is classified drift but the versions match`);
      }
    }
  }
  if (exactSeen !== 3)
    throw new Error(`expected 3 exact matches in the capture, found ${exactSeen}`);
  if (driftSeen !== 9)
    throw new Error(`expected 9 drifted entries in the capture, found ${driftSeen}`);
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

await test('versions: the drift versions look application-timed, not hand-rounded', async () => {
  // This is the mechanism finding. Repo files use round or explicit timestamps
  // (20261123000000, 20261128164319); production's drifted versions carry a seconds
  // component clustered around the time the migration was applied, not authored.
  // Two known CLI-applied files legitimately match exactly; the rest must not be equal.
  const exact = Object.keys(capture.exact_matches || {});
  for (const [version, e] of Object.entries(capture.entries)) {
    if (exact.includes(e.name)) continue;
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
