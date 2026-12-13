#!/usr/bin/env node
/**
 * Enforces a single authorization register across the corpus.
 *
 * WHY THIS IS A TEST AND NOT A DOCUMENT
 * --------------------------------------
 * Six incompatible `D`-numbering schemes accumulated because nothing checked. A prose promise not
 * to do that again is worth exactly as much as the last one. This script makes the invariant
 * mechanical: any document that *defines* a decision register must either be the canonical one,
 * or carry an explicit supersession banner naming it.
 *
 * It also catches the specific failure that made the ambiguity dangerous: the same identifier
 * mapping to two different actions in two current documents.
 */
import { readFileSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const CANONICAL =
  'deliverables/production-reconciliation-2026-12-12/25-canonical-authorization-register.md';
const BANNER = 'SUPERSEDED DECISION REGISTER';
/** A banner only counts in the document header (first 15 lines); mentioning it later is not a banner. */
const hasBanner = (text) => text.split('\n').slice(0, 15).join('\n').includes(BANNER);
/**
 * A document may instead declare in its header that it restates, and is subordinate to, the
 * canonical register. That is the honest position for a report *about* the register, and it must
 * not be forced into claiming to be "superseded" when it is current.
 */
const isSubordinate = (text) => {
  const head = text.split('\n').slice(0, 15).join('\n');
  return (
    /subordinate|restates, and does not replace|does not replace/i.test(head) &&
    /25-canonical/.test(head)
  );
};
/** Documents whose D-numbers are criteria, not decisions. Must say so. */
const CRITERIA_DOCS = [
  'docs/backup-acceptance-2026-12-01.md',
  'deliverables/23-forensic-quality-audit-2026-12-11.md',
];
const CRITERIA_MARK = 'NOT A DECISION REGISTER';

/**
 * Reduce a D7 action cell to one of the known meanings. Anything unrecognised is kept verbatim
 * so two unknown meanings still collide and fail -- an unclassified row must not silently pass.
 */
function classifyD7(action) {
  const a = action.trim();
  if (/ratify/.test(a) && /(canonical|restore paths)/.test(a)) return 'ratify-restore-paths';
  if (/renumber/.test(a)) return 'renumber-migrations';
  if (/re-?baseline/.test(a)) return 'rebaseline-project';
  if (/migration repair/.test(a)) return 'migration-repair';
  if (/merge/.test(a)) return 'merge';
  return `unclassified:${a}`;
}

const failures = [];
const checks = [];
const check = (name, fn) => {
  try {
    fn();
    checks.push({ name, ok: true });
  } catch (err) {
    checks.push({ name, ok: false, detail: err.message });
    failures.push(`${name}: ${err.message}`);
  }
};

// Include UNTRACKED markdown as well as tracked. Auditing only `git ls-files` meant a new
// document could define a competing register and escape every check until it was committed --
// which is exactly what happened to this phase's own report while it was still untracked.
const listed = execFileSync(
  'git',
  ['ls-files', '--cached', '--others', '--exclude-standard', '*.md'],
  {
    encoding: 'utf8',
  },
)
  .split('\n')
  .filter(Boolean)
  .filter((f) => !f.startsWith('node_modules/'));
const tracked = [...new Set(listed)].filter((f) => {
  try {
    return statSync(f).isFile();
  } catch {
    return false; // deleted-but-indexed
  }
});

const read = (f) => readFileSync(f, 'utf8');

/** A document "defines a register" if it has a table row keyed by a D-identifier. */
function definesRegister(text) {
  return /^\|\s*\*{0,2}D[1-9][a-z]?\*{0,2}\s*\|/m.test(text);
}

check('the canonical register exists', () => {
  const t = read(CANONICAL);
  if (!/^\|\s*\*{0,2}D1\*{0,2}\s*\|/m.test(t)) throw new Error('canonical register has no D1 row');
  if (!/D8/.test(t)) throw new Error('canonical register does not reach D8');
});

check('every document that defines a register is canonical or banner-marked', () => {
  const offenders = [];
  for (const f of tracked) {
    if (f === CANONICAL) continue;
    const t = read(f);
    if (!definesRegister(t)) continue;
    if (CRITERIA_DOCS.includes(f)) continue;
    if (!hasBanner(t) && !isSubordinate(t)) offenders.push(f);
  }
  if (offenders.length) {
    throw new Error(
      `these documents define a D-register without a supersession banner: ${offenders.join(', ')}. ` +
        'Either add the banner naming 25-canonical-authorization-register.md, or fold it in.',
    );
  }
});

check('criteria documents are marked as non-decisions', () => {
  const offenders = CRITERIA_DOCS.filter((f) => !read(f).includes(CRITERIA_MARK));
  if (offenders.length)
    throw new Error(`criteria documents missing "${CRITERIA_MARK}": ${offenders.join(', ')}`);
});

check('no superseded document still asserts an identifier as an open authorization', () => {
  // A bannered doc may *describe* past numbering; it must not instruct. Look for the
  // imperative forms that were the actual hazard.
  const offenders = [];
  for (const f of tracked) {
    const t = read(f);
    if (!t.includes(BANNER)) continue;
    for (const line of t.split('\n')) {
      if (!/(approve|authorise|authorize)\s+\*{0,2}D[1-9]/i.test(line)) continue;
      if (/phrase|quotation|quoted|histor|previously|was ambiguous/i.test(line)) continue; // describing the hazard
      offenders.push(`${f}: ${line.trim().slice(0, 80)}`);
    }
  }
  if (offenders.length)
    throw new Error(`bannered documents still instruct an approval: ${offenders.join(', ')}`);
});

check('D7 has exactly one meaning across current (non-bannered) documents', () => {
  const meanings = new Set();
  for (const f of tracked) {
    const t = read(f);
    if (hasBanner(t)) continue;
    for (const line of t.split('\n')) {
      if (!/^\|\s*\*{0,2}D7\*{0,2}\s*\|/.test(line)) continue;
      // Skip audit/criteria tables: their "action" column holds PASS/FIXED/PARTIAL verdicts.
      if (/\*\*(PASS|FAIL|FIXED|PARTIAL)/.test(line)) continue;
      // Take the action column (2nd cell) and normalise.
      const cells = line.split('|').map((c) => c.trim());
      // Compare MEANING, not prose. Paraphrase must pass; a genuinely different action must not.
      // A test demanding byte-identical wording fails on every harmless reword and gets disabled,
      // so classify into a small set of known actions instead of comparing raw strings.
      const action = (cells[2] || '').replace(/\*{2}|`/g, '').toLowerCase();
      if (action) meanings.add(classifyD7(action));
    }
  }
  if (meanings.size > 1) {
    throw new Error(
      `D7 means ${meanings.size} different things: ${[...meanings].map((m) => `"${m}"`).join(' vs ')}`,
    );
  }
});

check('the orphaned D9 is not referenced as an authority anywhere', () => {
  const offenders = [];
  for (const f of tracked) {
    if (f === CANONICAL) continue;
    if (CRITERIA_DOCS.includes(f)) continue; // D1-D10 there are audit criteria, not decisions
    const t = read(f);
    // A document that defers to the canonical register may *discuss* the retired identifier.
    if (hasBanner(t) || isSubordinate(t)) continue;
    for (const line of t.split('\n')) {
      // Allow the historical mentions inside banners or explicit "previously cited as" text.
      if (!/\bD9\b/.test(line)) continue;
      if (
        /previously cited|previously|historic|SUPERSEDED|reuse|scheme|formerly|restated|orphan/i.test(
          line,
        )
      )
        continue;
      if (/^\|\s*\*{0,2}D9\*{0,2}\s*\|/.test(line) && hasBanner(t)) continue;
      offenders.push(`${f}: ${line.trim().slice(0, 90)}`);
    }
  }
  if (offenders.length) throw new Error(`D9 referenced as authority:\n  ${offenders.join('\n  ')}`);
});

const passed = checks.length - failures.length;
console.log(JSON.stringify({ passed, total: checks.length, failures }, null, 2));
process.exit(failures.length === 0 ? 0 : 1);
