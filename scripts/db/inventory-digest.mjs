#!/usr/bin/env node
/**
 * Digest a production inventory so a pre-release and post-release state can be
 * compared mechanically, and diff them when they differ.
 *
 * The inventory is captured with `production-inventory.sql`. This tool does not talk
 * to a database: it takes the captured JSON and answers two questions.
 *   1. What is the fingerprint of this state? (per-section, so a change names itself)
 *   2. What exactly changed between two captures?
 *
 * Stable-key sorting matters: JSON object order is not part of the data, and a digest
 * that changes when a query returns rows in a different order would report a
 * difference where none exists -- which is how a comparison becomes noise and then
 * gets ignored.
 *
 * Usage:
 *   node scripts/db/inventory-digest.mjs <inventory.json>            # print digests
 *   node scripts/db/inventory-digest.mjs --diff <before> <after>     # print differences
 *   node scripts/db/inventory-digest.mjs --self-check                # validate the committed baseline
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

/** Deterministic JSON: object keys sorted, arrays preserved. */
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object')
    return `{${Object.keys(value)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`)
      .join(',')}}`;
  return JSON.stringify(value ?? null);
}

const sha256 = (text) => createHash('sha256').update(text).digest('hex');

/** Sections worth fingerprinting separately, so a change names its own area. */
const SECTIONS = [
  'roles',
  'default_privileges',
  'relations',
  'functions',
  'policies',
  'triggers',
  'views',
  'storage',
  'extensions',
  'migration_ledger',
  'column_grants',
  // Sections of the committed redacted baseline. Kept in the same list so the baseline
  // and a raw inventory are digested by the same canonicaliser.
  'counts',
  'privilege_facts',
  'relations_fully_open_to_anon',
  'annotations',
];

function digests(inventory) {
  const out = {};
  for (const section of SECTIONS) {
    const value = inventory[section];
    if (value === undefined) continue;
    // Sort array members so row order from the database cannot affect the digest.
    const stable = Array.isArray(value) ? [...value].map((v) => canonical(v)).sort() : value;
    out[section] = sha256(canonical(stable));
  }
  out._combined = sha256(SECTIONS.map((s) => out[s] ?? '').join(':'));
  return out;
}

const path = process.argv[2];

if (path === '--diff') {
  const before = digests(JSON.parse(readFileSync(process.argv[3], 'utf8')));
  const after = digests(JSON.parse(readFileSync(process.argv[4], 'utf8')));
  const changed = Object.keys(before).filter((k) => before[k] !== after[k]);
  console.log(
    JSON.stringify(
      {
        identical: changed.length === 0,
        changedSections: changed,
        before,
        after,
      },
      null,
      2,
    ),
  );
  process.exit(changed.length === 0 ? 0 : 1);
}

// The committed baseline is the reference the release is measured against. If it stops
// hashing -- a truncated file, a section dropped by a bad edit, a merge artefact in the
// JSON -- then every later comparison silently degrades to "no difference" because the
// sections are missing rather than unchanged. Fail loudly instead.
if (path === '--self-check') {
  const baselinePath = 'docs/qa-2026-12-06/evidence/production-baseline-2026-12-10.json';
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const sectionDigests = digests(baseline);
  const have = Object.keys(sectionDigests).filter((k) => k !== '_combined');
  // The committed baseline is a redacted SUMMARY, not a raw inventory dump, so its
  // section names are its own. What must hold is that every security-bearing section
  // is present and hashes -- dropping one would make a later comparison report
  // "unchanged" for a section it never looked at.
  const REQUIRED = [
    'roles',
    'default_privileges',
    'privilege_facts',
    'relations_fully_open_to_anon',
    'counts',
    'annotations',
  ];
  const missing = REQUIRED.filter((s) => !have.includes(s));
  const problems = [];
  if (missing.length) problems.push(`baseline is missing sections: ${missing.join(', ')}`);
  for (const [name, digest] of Object.entries(sectionDigests)) {
    if (!/^[0-9a-f]{64}$/.test(digest)) problems.push(`${name} did not hash to a sha256`);
  }
  // A digest that does not distinguish two different states is not a digest. Prove the
  // function is sensitive before trusting it to report "unchanged".
  const probe = digests({ ...baseline, roles: [{ role: 'canary' }] });
  if (probe.roles === sectionDigests.roles)
    problems.push('digest is insensitive: changing roles did not change the roles digest');
  const identical = JSON.stringify(digests(baseline)) === JSON.stringify(sectionDigests);
  if (!identical) problems.push('digesting the same input twice produced different output');

  console.log(
    JSON.stringify(
      {
        baseline: baselinePath,
        sections: have.length,
        combined: sectionDigests._combined,
        digestSensitive: probe.roles !== sectionDigests.roles,
        problems,
      },
      null,
      2,
    ),
  );
  process.exit(problems.length ? 1 : 0);
}

if (!path) {
  console.error('usage: inventory-digest.mjs <inventory.json> | --diff <before.json> <after.json>');
  process.exit(2);
}

const inventory = JSON.parse(readFileSync(path, 'utf8'));
console.log(JSON.stringify({ digests: digests(inventory) }, null, 2));
