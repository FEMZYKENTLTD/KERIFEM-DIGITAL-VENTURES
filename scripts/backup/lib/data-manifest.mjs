/**
 * An INDEPENDENT completeness manifest for the logical backup.
 *
 * WHY INDEPENDENT MATTERS
 * -----------------------
 * The defect this exists to prevent: the old restore verifier compared the restored database
 * against the *bundle's own manifest*, which was derived from the same one-table export. The
 * manifest agreed with itself, so 27 of 28 tables could be missing and every check passed.
 *
 * A manifest must therefore be built from the AUTHORITATIVE schema — the catalog of the
 * database being exported — and never from the export's contents. This module does that: it
 * asks `pg_catalog` which tables exist and how many rows each holds, then compares that
 * against what the bundle claims.
 *
 * Two sources of truth, compared. If they are derived from one another, the comparison is
 * theatre.
 */

/**
 * Build a manifest from a live database handle.
 *
 * @param {object} db a database with `.query(sql, params)`
 * @param {{schema?: string}} [options]
 * @returns {Promise<{schema: string, tables: Array<{name: string, rows: number, has_identity: boolean, columns: string[]}>, total_rows: number}>}
 */
export async function buildManifest(db, { schema = 'public' } = {}) {
  const tables = (
    await db.query(
      `select c.oid, c.relname
         from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = $1 and c.relkind = 'r' and not c.relispartition
        order by c.relname`,
      [schema],
    )
  ).rows;

  const out = [];
  for (const t of tables) {
    const cols = (
      await db.query(
        `select a.attname, a.attidentity
           from pg_attribute a
          where a.attrelid = $1 and a.attnum > 0 and not a.attisdropped
          order by a.attnum`,
        [t.oid],
      )
    ).rows;
    const rows = (await db.query(`select count(*)::bigint n from ${schema}.${quote(t.relname)}`))
      .rows[0].n;
    out.push({
      name: `${schema}.${t.relname}`,
      rows: Number(rows),
      // Recorded because an identity column is what breaks a naive replay, and a manifest
      // that does not describe it cannot explain a failure.
      has_identity: cols.some((c) => c.attidentity !== ''),
      columns: cols.map((c) => c.attname),
    });
  }

  return {
    schema,
    tables: out,
    total_rows: out.reduce((n, t) => n + t.rows, 0),
  };
}

/**
 * Compare a manifest (derived from the database) against a bundle's claimed contents.
 *
 * This is the check that would have caught the original defect, because it does not trust the
 * bundle for the list of tables — it walks the MANIFEST and asks the bundle to account for
 * each one.
 *
 * @param {object} manifest result of buildManifest against the SOURCE database
 * @param {{tables: Record<string, unknown[]>}} bundleData the `tables` map from a bundle
 * @returns {{ok: boolean, checks: Array<{name: string, ok: boolean, detail?: string}>}}
 */
export function compareManifest(manifest, bundleData) {
  const checks = [];
  const claimed = Object.entries(bundleData?.tables ?? {});
  const claimedNames = new Set(claimed.map(([k]) => k));

  // 1. Every table the schema has must be present in the export.
  const missingTables = manifest.tables.filter((t) => !claimedNames.has(t.name)).map((t) => t.name);
  checks.push({
    name: 'every table in the schema is represented in the export',
    ok: missingTables.length === 0,
    detail: missingTables.length
      ? `missing ${missingTables.length}/${manifest.tables.length}: ${missingTables.join(', ')}`
      : `all ${manifest.tables.length} tables present`,
  });

  // 2. No table in the export that the schema does not have (a rename or stale key).
  const manifestNames = new Set(manifest.tables.map((t) => t.name));
  const unknown = [...claimedNames].filter((n) => !manifestNames.has(n));
  checks.push({
    name: 'the export contains no table absent from the schema',
    ok: unknown.length === 0,
    detail: unknown.length ? `unknown: ${unknown.join(', ')}` : 'none',
  });

  // 3. Row counts agree, table by table.
  const countMismatches = [];
  for (const t of manifest.tables) {
    const rows = bundleData?.tables?.[t.name];
    if (!Array.isArray(rows)) {
      // Present but not an array is CORRUPTION, not absence. The first version `continue`d
      // here (assuming absence was already reported above), so a bundle whose table body was
      // a string — a truncated or hand-edited artifact — passed every check. Mutation testing
      // found it.
      if (rows !== undefined)
        countMismatches.push(`${t.name}: body is ${typeof rows}, not an array`);
      continue; // genuinely absent: already reported by check 1
    }
    if (rows.length !== t.rows)
      countMismatches.push(`${t.name}: expected ${t.rows}, exported ${rows.length}`);
  }
  checks.push({
    name: 'exported row counts match the source table counts',
    ok: countMismatches.length === 0,
    detail: countMismatches.length ? countMismatches.join('; ') : 'all match',
  });

  // 4. Column completeness: the export must carry every column the schema declares.
  //    A dropped column here is how a restore silently narrows a table.
  const columnGaps = [];
  for (const t of manifest.tables) {
    const rows = bundleData?.tables?.[t.name];
    if (!Array.isArray(rows) || rows.length === 0) continue;
    const exported = new Set(Object.keys(rows[0]));
    const missing = t.columns.filter((c) => !exported.has(c));
    if (missing.length) columnGaps.push(`${t.name}: ${missing.join(',')}`);
  }
  checks.push({
    name: 'every declared column is present in the exported rows',
    ok: columnGaps.length === 0,
    detail: columnGaps.length ? columnGaps.join('; ') : 'all columns present',
  });

  return { ok: checks.every((c) => c.ok), checks };
}

/** Minimal identifier quoting, matching replay.mjs's own helper. */
function quote(name) {
  return `"${String(name).replace(/"/g, '""')}"`;
}
