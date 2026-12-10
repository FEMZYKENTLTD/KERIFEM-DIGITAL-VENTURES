/**
 * Compare a restored database against the dump it was restored from.
 *
 * The point is to catch the failure mode where a restore "succeeds" — every
 * statement ran — but the result is not the database that was backed up. That
 * happens when a policy silently fails to apply, a grant is dropped because the
 * role did not exist yet, an index was recreated by a constraint and skipped, or
 * a trigger came back disabled. All of those leave table counts looking perfect.
 *
 * So this compares structure and privilege state object-by-object, and reports
 * each difference rather than a single boolean.
 */

const keyed = (rows, keyFn) => {
  const out = new Map();
  for (const row of rows ?? []) {
    const k = keyFn(row);
    if (k !== null && k !== undefined) out.set(k, row);
  }
  return out;
};

/**
 * @returns {{ok: boolean, checks: Array<{name: string, ok: boolean, detail: string}>}}
 */
export function compareRestore(dump, restored) {
  const checks = [];
  const check = (name, ok, detail) => checks.push({ name, ok: Boolean(ok), detail });

  // --- tables and columns -------------------------------------------------
  const dumpTables = keyed(dump.tables, (t) => `${t.schemaName}.${t.tableName}`);
  const restoredTables = keyed(restored.tables, (t) => `${t.schemaName}.${t.tableName}`);
  const missingTables = [...dumpTables.keys()].filter((k) => !restoredTables.has(k));
  const extraTables = [...restoredTables.keys()].filter((k) => !dumpTables.has(k));
  check(
    'every table restored',
    missingTables.length === 0 && extraTables.length === 0,
    missingTables.length || extraTables.length
      ? `missing: ${missingTables.join(', ') || 'none'}; extra: ${extraTables.join(', ') || 'none'}`
      : `${dumpTables.size} tables`,
  );

  const columnDiffs = [];
  for (const [key, table] of dumpTables) {
    const got = restoredTables.get(key);
    if (!got) continue;
    const want = (table.columns ?? []).map((c) => `${c.name}:${c.type}:${c.notNull}`).sort();
    const have = (got.columns ?? []).map((c) => `${c.name}:${c.type}:${c.notNull}`).sort();
    if (want.join('|') !== have.join('|')) {
      const lost = want.filter((c) => !have.includes(c));
      const gained = have.filter((c) => !want.includes(c));
      columnDiffs.push(
        `${key} (lost ${lost.length}: ${lost.slice(0, 3).join(' ')}; gained ${gained.length})`,
      );
    }
  }
  check(
    'column names, types and NOT NULL match',
    columnDiffs.length === 0,
    columnDiffs.length
      ? columnDiffs.join('; ')
      : `${[...dumpTables.keys()].length} tables compared`,
  );

  // --- row counts ---------------------------------------------------------
  const countDiffs = [];
  for (const [table, expected] of Object.entries(dump.row_counts ?? {})) {
    const actual = restored.row_counts?.[table];
    if (Number(actual) !== Number(expected))
      countDiffs.push(`${table}: expected ${expected}, got ${actual}`);
  }
  check(
    'row counts match the manifest',
    countDiffs.length === 0,
    countDiffs.length
      ? countDiffs.join('; ')
      : `${Object.keys(dump.row_counts ?? {}).length} tables`,
  );

  // --- functions ----------------------------------------------------------
  const dumpFns = keyed(dump.functions, (f) => f.signature);
  const restoredFns = keyed(restored.functions, (f) => f.signature);
  const missingFns = [...dumpFns.keys()].filter((k) => !restoredFns.has(k));
  check(
    'every function restored with its signature',
    missingFns.length === 0,
    missingFns.length ? `missing: ${missingFns.join(', ')}` : `${dumpFns.size} functions`,
  );

  const secdefDiffs = [];
  for (const [sig, fn] of dumpFns) {
    const got = restoredFns.get(sig);
    if (!got) continue;
    if (Boolean(got.securityDefiner) !== Boolean(fn.securityDefiner))
      secdefDiffs.push(`${sig}: SECURITY DEFINER ${fn.securityDefiner} -> ${got.securityDefiner}`);
    const wantPath = (fn.config ?? []).find((c) => c.startsWith('search_path'));
    const havePath = (got.config ?? []).find((c) => c.startsWith('search_path'));
    if ((wantPath ?? null) !== (havePath ?? null))
      secdefDiffs.push(`${sig}: search_path ${wantPath ?? 'none'} -> ${havePath ?? 'none'}`);
  }
  check(
    'SECURITY DEFINER and search_path preserved',
    secdefDiffs.length === 0,
    secdefDiffs.length ? secdefDiffs.join('; ') : 'matched for every function',
  );

  // --- triggers -----------------------------------------------------------
  const dumpTrg = keyed(dump.triggers, (t) => `${t.table}.${t.name}`);
  const restoredTrg = keyed(restored.triggers, (t) => `${t.table}.${t.name}`);
  const missingTrg = [...dumpTrg.keys()].filter((k) => !restoredTrg.has(k));
  const disabledTrg = [...dumpTrg.entries()]
    .filter(([k, v]) => restoredTrg.has(k) && restoredTrg.get(k).enabled !== v.enabled)
    .map(([k, v]) => `${k}: ${v.enabled} -> ${restoredTrg.get(k).enabled}`);
  check(
    'triggers restored and still enabled',
    missingTrg.length === 0 && disabledTrg.length === 0,
    missingTrg.length || disabledTrg.length
      ? `missing: ${missingTrg.join(', ') || 'none'}; state changed: ${disabledTrg.join(', ') || 'none'}`
      : `${dumpTrg.size} triggers`,
  );

  // --- indexes and constraints -------------------------------------------
  const dumpIdx = keyed(dump.indexes, (i) => i.name);
  const restoredIdx = keyed(restored.indexes, (i) => i.name);
  const missingIdx = [...dumpIdx.keys()].filter((k) => !restoredIdx.has(k));
  check(
    'every index restored',
    missingIdx.length === 0,
    missingIdx.length ? `missing: ${missingIdx.join(', ')}` : `${dumpIdx.size} indexes`,
  );

  const dumpCon = keyed(dump.constraints, (c) => `${c.table}.${c.name}`);
  const restoredCon = keyed(restored.constraints, (c) => `${c.table}.${c.name}`);
  const missingCon = [...dumpCon.keys()].filter((k) => !restoredCon.has(k));
  check(
    'every constraint restored',
    missingCon.length === 0,
    missingCon.length ? `missing: ${missingCon.join(', ')}` : `${dumpCon.size} constraints`,
  );

  // --- RLS ----------------------------------------------------------------
  const rlsDiffs = [];
  for (const [key, table] of dumpTables) {
    const got = restoredTables.get(key);
    if (!got) continue;
    if (Boolean(got.rlsEnabled) !== Boolean(table.rlsEnabled))
      rlsDiffs.push(`${key}: RLS ${table.rlsEnabled} -> ${got.rlsEnabled}`);
  }
  check(
    'RLS enable state matches',
    rlsDiffs.length === 0,
    rlsDiffs.length
      ? rlsDiffs.join('; ')
      : `${[...dumpTables.values()].filter((t) => t.rlsEnabled).length} tables with RLS`,
  );

  const dumpPol = keyed(dump.policies, (p) => `${p.table}.${p.name}`);
  const restoredPol = keyed(restored.policies, (p) => `${p.table}.${p.name}`);
  const missingPol = [...dumpPol.keys()].filter((k) => !restoredPol.has(k));
  check(
    'every policy restored',
    missingPol.length === 0,
    missingPol.length ? `missing: ${missingPol.join(', ')}` : `${dumpPol.size} policies`,
  );

  // --- grants -------------------------------------------------------------
  const grantKey = (g) => `${g.object_type}:${g.object}:${g.grantee}`;
  const dumpGrants = keyed(dump.grants, grantKey);
  const restoredGrants = keyed(restored.grants, grantKey);
  const grantDiffs = [];
  for (const [k, g] of dumpGrants) {
    const got = restoredGrants.get(k);
    if (!got) {
      // A grant to a role that does not exist in the restore target cannot be
      // applied. That is reported, never silently accepted.
      grantDiffs.push(`${k}: missing (${g.privileges})`);
      continue;
    }
    if (got.privileges !== g.privileges)
      grantDiffs.push(`${k}: ${g.privileges} -> ${got.privileges}`);
  }
  check(
    'privileges match the manifest exactly',
    grantDiffs.length === 0,
    grantDiffs.length ? grantDiffs.slice(0, 8).join('; ') : `${dumpGrants.size} grant rows`,
  );

  // --- sequences ----------------------------------------------------------
  const dumpSeq = keyed(dump.sequences, (s) => s.name);
  const restoredSeq = keyed(restored.sequences, (s) => s.name);
  const missingSeq = [...dumpSeq.keys()].filter((k) => !restoredSeq.has(k));
  check(
    'every sequence restored',
    missingSeq.length === 0,
    missingSeq.length ? `missing: ${missingSeq.join(', ')}` : `${dumpSeq.size} sequences`,
  );

  // --- views --------------------------------------------------------------
  const dumpViews = keyed(dump.views, (v) => v.name);
  const restoredViews = keyed(restored.views, (v) => v.name);
  const missingViews = [...dumpViews.keys()].filter((k) => !restoredViews.has(k));
  const optionsDiffs = [...dumpViews.entries()]
    .filter(
      ([k, v]) =>
        restoredViews.has(k) &&
        JSON.stringify(v.options) !== JSON.stringify(restoredViews.get(k).options),
    )
    .map(
      ([k, v]) =>
        `${k}: options ${JSON.stringify(v.options)} -> ${JSON.stringify(restoredViews.get(k).options)}`,
    );
  check(
    'views restored with their options',
    missingViews.length === 0 && optionsDiffs.length === 0,
    missingViews.length || optionsDiffs.length
      ? `missing: ${missingViews.join(', ') || 'none'}; options changed: ${optionsDiffs.join(', ') || 'none'}`
      : `${dumpViews.size} views`,
  );

  // --- ledger -------------------------------------------------------------
  const dumpLedger = (dump.migration_ledger ?? [])
    .map((m) => `${m.version}`)
    .sort()
    .join(',');
  const restoredLedger = (restored.migration_ledger ?? [])
    .map((m) => `${m.version}`)
    .sort()
    .join(',');
  check(
    'migration ledger preserved',
    dumpLedger === restoredLedger,
    dumpLedger === restoredLedger
      ? `${(dump.migration_ledger ?? []).length} entries`
      : `ledger differs (${(dump.migration_ledger ?? []).length} vs ${(restored.migration_ledger ?? []).length} entries)`,
  );

  return { ok: checks.every((c) => c.ok), checks };
}
