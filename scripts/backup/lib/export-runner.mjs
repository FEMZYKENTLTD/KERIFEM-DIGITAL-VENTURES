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
