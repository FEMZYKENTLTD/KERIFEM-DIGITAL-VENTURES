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
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const CANONICAL =
  'deliverables/production-reconciliation-2026-12-12/25-canonical-authorization-register.md';
const BANNER = 'SUPERSEDED DECISION REGISTER';
/** Documents whose D-numbers are criteria, not decisions. Must say so. */
const CRITERIA_DOCS = [
  'docs/backup-acceptance-2026-12-01.md',
  'deliverables/23-forensic-quality-audit-2026-12-11.md',
];
const CRITERIA_MARK = 'NOT A DECISION REGISTER';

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

const tracked = execFileSync('git', ['ls-files', '*.md'], { encoding: 'utf8' })
  .split('\n')
  .filter(Boolean)
  .filter((f) => !f.startsWith('node_modules/'));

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
    if (!t.includes(BANNER)) offenders.push(f);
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
    if (t.includes(BANNER)) continue;
    for (const line of t.split('\n')) {
      if (!/^\|\s*\*{0,2}D7\*{0,2}\s*\|/.test(line)) continue;
      // Skip audit/criteria tables: their "action" column holds PASS/FIXED/PARTIAL verdicts.
      if (/\*\*(PASS|FAIL|FIXED|PARTIAL)/.test(line)) continue;
      // Take the action column (2nd cell) and normalise.
      const cells = line.split('|').map((c) => c.trim());
      const action = (cells[2] || '').replace(/\*{2}/g, '').toLowerCase();
      if (action) meanings.add(action);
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
    for (const line of t.split('\n')) {
      // Allow the historical mentions inside banners or explicit "previously cited as" text.
      if (!/\bD9\b/.test(line)) continue;
      if (
        /previously cited|previously|historic|SUPERSEDED|reuse|scheme|formerly|restated|orphan/i.test(
          line,
        )
      )
        continue;
      if (/^\|\s*\*{0,2}D9\*{0,2}\s*\|/.test(line) && t.includes(BANNER)) continue;
      offenders.push(`${f}: ${line.trim().slice(0, 90)}`);
    }
  }
  if (offenders.length) throw new Error(`D9 referenced as authority:\n  ${offenders.join('\n  ')}`);
});

const passed = checks.length - failures.length;
console.log(JSON.stringify({ passed, total: checks.length, failures }, null, 2));
process.exit(failures.length === 0 ? 0 : 1);
