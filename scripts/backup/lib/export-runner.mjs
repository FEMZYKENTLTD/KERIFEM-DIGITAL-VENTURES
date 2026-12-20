/**
 * Run the catalog-driven data export against a database and assemble a bundle `tables` map.
 *
 * `data-export.sql` is a GENERATOR: it emits one extraction statement per table found in
 * `pg_catalog`. Something has to run those statements and collect the results, and that is
 * this module. Keeping it separate from the SQL means the export is testable without a
 * backup, and the SQL stays a single tool-agnostic artifact that the read-only SQL channel
 * can execute.
 */

/**
 * @param {object} db a database handle with `.query(sql, params)`
 * @param {string} generatorSql contents of `data-export.sql`
 * @returns {Promise<{tables: Record<string, unknown[]>, table_count: number, captured_at: string, truncated: string[]}>}
 */
export async function runDataExport(db, generatorSql) {
  const plans = (await db.query(generatorSql)).rows;
  if (!Array.isArray(plans) || plans.length === 0) {
    throw new Error(
      'the data export generator returned no tables. Either the schema is empty or the ' +
        'generator is broken; either way this export cannot be trusted.',
    );
  }

  const tables = {};
  const truncated = [];

  for (const plan of plans) {
    if (typeof plan.export_sql !== 'string' || !plan.export_sql.trim()) {
      throw new Error(`the generator produced no statement for ${plan.table_name}`);
    }
    const result = (await db.query(plan.export_sql)).rows[0];
    if (!result || result.table_name !== plan.table_name) {
      throw new Error(
        `extraction for ${plan.table_name} returned ${result?.table_name ?? 'nothing'}; the ` +
          `generated statement does not match the table it was generated for`,
      );
    }
    tables[result.table_name] = result.rows ?? [];
    if (tables[result.table_name].length === 100000) {
      // The limit is a runaway guard, not a target. A table at the cap is reported, because
      // a silently truncated export is the same class of bug as a missing table.
      truncated.push(result.table_name);
    }
  }

  return {
    tables,
    table_count: Object.keys(tables).length,
    captured_at: new Date().toISOString(),
    truncated,
  };
}

/**
 * Execute the per-sequence state probes from a captured dump and merge the answers back into
 * `dump.sequences`.
 *
 * WHY A SECOND PASS IS NEEDED
 * ---------------------------
 * `is_called` is not in `pg_sequences` (its 11 columns are schemaname, sequencename,
 * sequenceowner, data_type, start_value, min_value, max_value, increment_by, cycle, cache_size,
 * last_value). It exists only inside the sequence relation, so it needs
 * `select last_value, is_called from <seq>` — one statement per sequence, which a single
 * catalog query cannot express. `logical-dump.sql` therefore emits the statements, and this
 * function runs them.
 *
 * If a probe fails (most likely: no SELECT on the sequence), `last_value` and `is_called` are
 * left null and recorded in `unknown`. The replay treats unknown as "do not reset", which is
 * safer than resetting to 1 and colliding with restored rows — but it is still a degraded
 * restore, so it is reported rather than swallowed.
 *
 * @param {object} db database handle with `.query(sql)`
 * @param {object} dump a captured dump (mutated in place, and returned)
 * @returns {Promise<{dump: object, unknown: string[]}>}
 */
export async function captureSequenceState(db, dump) {
  const probes = dump.sequence_state ?? [];
  const byName = new Map((dump.sequences ?? []).map((s) => [s.name, s]));
  const unknown = [];

  for (const probe of probes) {
    const seq = byName.get(probe.name);
    if (!seq) continue;
    try {
      const r = (await db.query(probe.probe_sql)).rows[0];
      if (!r) {
        unknown.push(`${probe.name}: probe returned no row`);
        continue;
      }
      // The sequence relation reports bigint as a string through some drivers; keep it as a
      // string so values beyond 2^53 survive, and let the replay BigInt() it.
      seq.last_value =
        r.last_value === null || r.last_value === undefined ? null : String(r.last_value);
      seq.is_called =
        r.is_called === null || r.is_called === undefined ? null : Boolean(r.is_called);
    } catch (err) {
      unknown.push(`${probe.name}: ${String(err.message || err).split('\n')[0]}`);
    }
  }

  // A sequence the dump lists but never probed is also unknown.
  for (const seq of dump.sequences ?? []) {
    if (seq.last_value === undefined) {
      seq.last_value = null;
      seq.is_called = null;
      if (!unknown.some((u) => u.startsWith(`${seq.name}:`)))
        unknown.push(`${seq.name}: no state probe in the capture`);
    }
  }
  delete dump.sequence_state;
  return { dump, unknown };
}
