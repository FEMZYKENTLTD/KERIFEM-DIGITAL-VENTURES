#!/usr/bin/env node
/**
 * Tests for scripts/backup/lib/pg-compat.mjs.
 *
 * The point of these tests is not that the module returns a value — it is that the module
 * implements PostgreSQL's *documented* rule rather than a plausible-looking equality check.
 * An equality check would pass a naive review and would be wrong in both directions, so the
 * supported cross-version cases below are as important as the rejected one.
 *
 * Ground truth for the rejected case is a real measurement, not the documentation alone:
 * evidence/pg-compat-2026-12-06/matrix-results.txt records a 16.2 pg_dump against a live
 * 17.12 server exiting 1 with "aborting because of server version mismatch" and leaving a
 * 0-byte file.
 */
import assert from 'node:assert/strict';
import { checkCompatibility, parseVersion } from '../lib/pg-compat.mjs';

const results = [];
function test(name, fn) {
  try {
    fn();
    results.push({ name, ok: true });
  } catch (err) {
    results.push({ name, ok: false, detail: err.message });
  }
}

const v = (major, minor = 0) => ({ major, minor });

// ---------------------------------------------------------------- parsing
test('parses a bare version', () => {
  assert.deepEqual(parseVersion('17.12'), v(17, 12));
});
test('parses the full "PostgreSQL 17.12 on x86_64..." banner', () => {
  assert.deepEqual(
    parseVersion('PostgreSQL 17.12 on x86_64-pc-linux-gnu, compiled by gcc'),
    v(17, 12),
  );
});
test('parses a single-component version', () => {
  assert.deepEqual(parseVersion('16'), v(16, 0));
});
test('returns null for junk rather than guessing', () => {
  assert.equal(parseVersion('not-a-version'), null);
  assert.equal(parseVersion(null), null);
});

// ------------------------------------------- the production case must be refused
test('REFUSES pg_dump 16.2 against a 17.12 server (the measured production case)', () => {
  const r = checkCompatibility({ sourceServer: v(17, 12), dumpClient: v(16, 2) });
  assert.equal(r.ok, false, 'a 16.2 dump of a 17.12 server must not be considered compatible');
  assert.equal(r.failures.length, 1);
  assert.match(r.failures[0], /cannot dump server 17\.12/);
});
test('refuses a dump client one major BELOW the server', () => {
  const r = checkCompatibility({ sourceServer: v(18, 0), dumpClient: v(17, 5) });
  assert.equal(r.ok, false);
});
test('refuses when the source server version is unknown', () => {
  const r = checkCompatibility({ sourceServer: null, dumpClient: v(17, 0) });
  assert.equal(r.ok, false, 'an unverifiable path must not report compatible');
});
test('refuses when the dump client version is unknown', () => {
  const r = checkCompatibility({ sourceServer: v(17, 0), dumpClient: null });
  assert.equal(r.ok, false);
});

// --------------------------------- supported cases an equality check would wrongly reject
test('ACCEPTS matching major versions despite differing minors', () => {
  const r = checkCompatibility({ sourceServer: v(17, 12), dumpClient: v(17, 2) });
  assert.equal(r.ok, true, 'minor versions must not be compared');
  assert.equal(r.warnings.length, 0);
});
test('ACCEPTS a newer dump client than the server (upgrade path)', () => {
  const r = checkCompatibility({ sourceServer: v(16, 2), dumpClient: v(17, 12) });
  assert.equal(r.ok, true);
  assert.match(r.warnings.join(' '), /newer than server/);
});
test('ACCEPTS restoring into a newer destination server', () => {
  const r = checkCompatibility({
    sourceServer: v(16, 2),
    dumpClient: v(16, 2),
    restoreClient: v(16, 2),
    destServer: v(17, 12),
  });
  assert.equal(r.ok, true, 'restoring into a newer server is supported and must not fail');
  assert.match(r.warnings.join(' '), /older than destination server/);
});
test('ACCEPTS same-major restore end to end', () => {
  const r = checkCompatibility({
    sourceServer: v(17, 12),
    dumpClient: v(17, 12),
    restoreClient: v(17, 12),
    destServer: v(17, 12),
  });
  assert.equal(r.ok, true);
  assert.equal(r.warnings.length, 0);
  assert.equal(r.failures.length, 0);
});

// --------------------------------------------------------- hazards, not refusals
test('WARNS (does not fail) when the restore client is older than the dumping client', () => {
  const r = checkCompatibility({
    sourceServer: v(17, 12),
    dumpClient: v(17, 12),
    restoreClient: v(16, 2),
  });
  assert.equal(r.ok, true, 'pg_restore applies no version refusal of its own');
  assert.match(r.warnings.join(' '), /older than the dumping client/);
});
test('WARNS on a down-major restore (newer dump into older server)', () => {
  const r = checkCompatibility({
    sourceServer: v(17, 12),
    dumpClient: v(17, 12),
    restoreClient: v(17, 12),
    destServer: v(16, 2),
  });
  assert.equal(r.ok, true);
  assert.match(r.warnings.join(' '), /not supported by PostgreSQL/);
});

// -------------------------------------------------------------------- reporting
const failed = results.filter((r) => !r.ok);
const passed = results.length - failed.length;
console.log(JSON.stringify({ passed, total: results.length, failures: failed }, null, 2));
process.exit(failed.length === 0 ? 0 : 1);
