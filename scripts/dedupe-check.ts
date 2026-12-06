/** Duplicate-detection regression tests. Run with: npm run test:dedupe */
import assert from 'node:assert/strict';
import {
  findPossibleDuplicates,
  matchCandidate,
  normalizeDomain,
  normalizeEmail,
  normalizeName,
  normalizePhone,
} from '../lib/growth/dedupe';

let passed = 0;
const check = (condition: unknown, message: string) => {
  assert.ok(condition, message);
  passed += 1;
};

console.log('— GrowthOS dedupe checks —\n');

/* Domain normalisation */
check(normalizeDomain('https://www.Example.co.uk/about') === 'example.co.uk', 'co.uk handled');
check(normalizeDomain('http://app.kerifem.net/') === 'kerifem.net', 'subdomain collapsed');
check(normalizeDomain('WWW.KERIFEM.NG') === 'kerifem.ng', 'case + www');
check(normalizeDomain('not a url') === '', 'invalid domain rejected');
check(normalizeDomain('https://shop.jumia.com.ng/') === 'jumia.com.ng', 'com.ng handled');

/* Name normalisation */
check(
  JSON.stringify(normalizeName('KERIFEM Digital Ventures Ltd')) ===
    JSON.stringify(normalizeName('kerifem digital ventures')),
  'suffixes stripped',
);
check(normalizeName('FEMZYK ENTERPRISES LTD').join(' ') === 'femzyk', 'femzyk normalises');
check(
  normalizeName('The Resume Rank').includes('resumerank') ||
    normalizeName('The Resume Rank').join(' ').includes('resume'),
  'tokenise',
);

/* Email + phone */
check(normalizeEmail('  FemZyk@Gmail.com ') === 'femzyk@gmail.com', 'email lower-trimmed');
check(normalizeEmail('nope') === '', 'invalid email rejected');
check(normalizePhone('+234 902 115 6310') === '2349021156310', 'phone intl kept');
check(normalizePhone('0902 115 6310') === '2349021156310', 'ng local converted');
check(normalizePhone('+1 (555) 010-2233') === '15550102233', 'us phone');

/* Strong matches */
const strong = matchCandidate(
  { name: 'Knowledge Land CBT', website: 'https://www.knowledgeland.ng' },
  { name: 'Completely Different Name', website: 'https://knowledgeland.ng/about' },
);
check(
  strong && strong.severity === 'likely' && strong.reasons.some((r) => r.includes('domain')),
  'domain match is likely',
);

const emailMatch = matchCandidate(
  { name: 'X', email: 'ceo@example.com' },
  { name: 'Y', email: 'ceo@example.com' },
);
check(emailMatch && emailMatch.score >= 0.6, 'email match scores high');

const phoneMatch = matchCandidate(
  { name: 'X', phone: '+234 902 115 6310' },
  { name: 'Y', phone: '09021156310' },
);
check(
  phoneMatch && phoneMatch.reasons.some((r) => r.includes('phone')),
  'phone local vs intl matches',
);

/* Fuzzy name matching */
const fuzzy = matchCandidate(
  { name: 'Knowledge Land CBT Suite' },
  { name: 'Knowledge Land CBT Suites' },
);
check(fuzzy && fuzzy.reasons.some((r) => r.includes('name')), 'plural tolerance in fuzzy name');

/* Name-only without support should be possible, not likely */
const weak = matchCandidate(
  { name: 'Ada Stores' },
  { name: 'Ada Stores Nigeria', location: 'Lagos' },
);
check(weak === null || weak.severity !== 'likely', 'weak name-only match is not likely');

/* Unrelated records produce no match */
const noMatch = matchCandidate(
  { name: 'Orange Juice Logistics', website: 'https://orangejuice-logistics.net' },
  { name: 'Pineapple Furniture', website: 'https://pineapplefurniture.io' },
);
check(noMatch === null, 'unrelated businesses produce no match');

/* List ranking + limit */
const matches = findPossibleDuplicates({ name: 'FEMZYK', website: 'https://femzyk.com' }, [
  { name: 'FEMZYK', website: 'https://femzyk.com' },
  { name: 'FEMZYK Digital Ventures', website: 'https://unrelated.io' },
  { name: 'Different Co', website: 'https://different.io' },
]);
check(
  matches.length >= 1 && matches[0].score >= matches[matches.length - 1].score,
  'ranked matches',
);
check(matches[0].severity === 'likely', 'exact duplicate ranked first');

console.log(`\nAll dedupe checks passed: ${passed} assertions.`);
