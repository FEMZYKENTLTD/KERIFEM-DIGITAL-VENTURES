#!/usr/bin/env node
/**
 * PostgreSQL version compatibility for the backup/restore path.
 *
 * WHY THIS EXISTS
 * ---------------
 * Production runs PostgreSQL **17.12**. The archive gate and DR drill were built and verified
 * against **16.2**. A 16.2 `pg_dump` cannot dump a 17.12 server at all — it aborts:
 *
 *     pg_dump: error: aborting because of server version mismatch
 *     pg_dump: detail: server version: 17.12; pg_dump version: 16.2
 *
 * and it leaves a 0-byte file that looks like an artifact. Measured in
 * `evidence/pg-compat-2026-12-06/matrix-results.txt`. `backup.mjs` does fail closed on that
 * (exit 1, no bundle), but only at backup time, in production — the worst moment to discover it.
 *
 * WHAT IS CHECKED, AND WHAT IS NOT
 * --------------------------------
 * The rule below is PostgreSQL's documented rule, not an equality check. From the pg_dump
 * documentation (17):
 *
 *   "pg_dump can be expected to load into PostgreSQL server versions newer than pg_dump's
 *    version ... pg_dump can also dump from PostgreSQL servers older than its own version ...
 *    However, pg_dump cannot dump from PostgreSQL servers newer than its own major version; it
 *    will refuse to even try ... it is not guaranteed that pg_dump's output can be loaded into
 *    a server of an older major version."
 *
 * So exactly three comparisons matter, and a naive `client === server` would be wrong in both
 * directions — it would reject a supported newer-destination restore and a supported
 * dump-from-older-server. Per the four candidate comparisons:
 *
 *   1. dump client vs SOURCE server major   -> REQUIRED: client >= server (else pg_dump refuses)
 *   2. restore client vs archive version    -> ADVISORY: same major as the dump client is safest
 *   3. restore client vs DESTINATION server -> WARN ONLY: newer destination is supported
 *   4. destination server vs source server  -> WARN ONLY: downgrade restore is unsupported
 *
 * Minor versions are never compared: within a major version the archive format is stable and
 * the tools interoperate. Restricting on minor version would reject legitimate recoveries.
 *
 * Requirement 2 is advisory rather than fatal because `pg_restore` applies no version check of
 * its own and the archive records its producer. A restore client older than the archive's dump
 * client is a genuine hazard (it may not understand the newer TOC) but is not something
 * PostgreSQL refuses; we surface it loudly and let the operator decide.
 */
import { execFileSync } from 'node:child_process';

/** Parse "17.12", "PostgreSQL 17.12 on x86_64..." or 170012 into {major, minor}. */
export function parseVersion(input) {
  if (input == null) return null;
  if (typeof input === 'number') return { major: Math.floor(input / 10000), minor: input % 10000 };
  const m = String(input).match(/(\d+)(?:\.(\d+))?/);
  if (!m) return null;
  return { major: Number(m[1]), minor: m[2] === undefined ? 0 : Number(m[2]) };
}

export function formatVersion(v) {
  return v ? `${v.major}.${v.minor}` : 'unknown';
}

/**
 * Compare one side of the backup/restore path.
 *
 * @param {object} p
 * @param {{major:number}} p.sourceServer   database being dumped
 * @param {{major:number}} p.dumpClient     pg_dump doing the dumping
 * @param {{major:number}} [p.restoreClient] pg_restore doing the restoring
 * @param {{major:number}} [p.destServer]   database being restored into
 * @returns {{ok:boolean, failures:string[], warnings:string[]}}
 */
export function checkCompatibility({ sourceServer, dumpClient, restoreClient, destServer }) {
  const failures = [];
  const warnings = [];

  if (!sourceServer || !dumpClient) {
    failures.push(
      'cannot verify compatibility without both the source server and pg_dump versions',
    );
    return { ok: false, failures, warnings };
  }

  // 1. REQUIRED — pg_dump refuses a newer server outright.
  if (dumpClient.major < sourceServer.major) {
    failures.push(
      `pg_dump ${formatVersion(dumpClient)} cannot dump server ${formatVersion(sourceServer)}: ` +
        'pg_dump refuses a server newer than its own major version. ' +
        `Use pg_dump ${sourceServer.major}.x or newer.`,
    );
  }
  if (dumpClient.major > sourceServer.major) {
    // Supported, but worth stating: this is the upgrade path, not the steady state.
    warnings.push(
      `pg_dump ${formatVersion(dumpClient)} is newer than server ${formatVersion(sourceServer)}; ` +
        'supported, but a dump taken with a newer client cannot be loaded into an older server',
    );
  }

  if (restoreClient) {
    // 2. ADVISORY — pg_restore does not refuse, but an older reader of a newer TOC is risky.
    if (restoreClient.major < dumpClient.major) {
      warnings.push(
        `pg_restore ${formatVersion(restoreClient)} is older than the dumping client ` +
          `${formatVersion(dumpClient)}; the archive may contain a TOC this client cannot read`,
      );
    }
    // 3. WARN ONLY — restoring into a newer server is explicitly supported.
    if (destServer && restoreClient.major < destServer.major) {
      warnings.push(
        `pg_restore ${formatVersion(restoreClient)} is older than destination server ` +
          `${formatVersion(destServer)}; permitted, but use a matching client where possible`,
      );
    }
  }

  // 4. WARN ONLY — downgrade restore is not guaranteed by PostgreSQL.
  if (destServer && sourceServer.major > destServer.major) {
    warnings.push(
      `restoring a ${formatVersion(sourceServer)} dump into an older ${formatVersion(destServer)} ` +
        'server is not supported by PostgreSQL; the archive may need manual editing',
    );
  }

  return { ok: failures.length === 0, failures, warnings };
}

/** Read `show server_version;` from a live database through psql. */
export function readServerVersion(psql, dbUrl) {
  const out = execFileSync(
    psql,
    [dbUrl, '-At', '-v', 'ON_ERROR_STOP=1', '-c', 'show server_version;'],
    {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  return parseVersion(out.trim());
}

/** Read the client version reported by a pg_* binary. */
export function readClientVersion(binary) {
  const out = execFileSync(binary, ['--version'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return parseVersion(out.trim());
}

/**
 * Read both provenance fields out of a custom-format archive, without a server.
 * This is what makes a restore-time check possible from the artifact alone.
 */
export function readArchiveProvenance(pgRestore, archivePath) {
  let listing;
  try {
    listing = execFileSync(pgRestore, ['--list', archivePath], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch {
    return null; // not a readable archive
  }
  const from = listing.match(/Dumped from database version:\s*([0-9.]+)/);
  const by = listing.match(/Dumped by pg_dump version:\s*([0-9.]+)/);
  const fmt = listing.match(/Dump Version:\s*([0-9.]+)/);
  if (!from || !by) return null;
  return {
    sourceServer: parseVersion(from[1]),
    dumpClient: parseVersion(by[1]),
    archiveVersion: fmt ? fmt[1] : null,
  };
}

// ---------------------------------------------------------------- CLI
if (import.meta.url === `file://${process.argv[1]}`) {
  const args = Object.fromEntries(
    process.argv.slice(2).map((a) => {
      const [k, v] = a.replace(/^--/, '').split('=');
      return [k, v ?? true];
    }),
  );
  const num = (s) => (s ? parseVersion(s) : null);
  const result = checkCompatibility({
    sourceServer: num(args['source-server']),
    dumpClient: num(args['dump-client']),
    restoreClient: num(args['restore-client']),
    destServer: num(args['dest-server']),
  });
  for (const w of result.warnings) console.error(`warning: ${w}`);
  for (const f of result.failures) console.error(`error: ${f}`);
  console.log(
    JSON.stringify({ ...result, verdict: result.ok ? 'compatible' : 'incompatible' }, null, 2),
  );
  process.exit(result.ok ? 0 : 1);
}
