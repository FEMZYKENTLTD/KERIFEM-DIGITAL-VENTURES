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

  // --- capture completeness -----------------------------------------------
  // Every check below compares the dump against a re-capture of the restored
  // database. That comparison cannot see a capture that captured NOTHING: if the
  // dump has no grants, the restored database is compared against an equally empty
  // capture and "privileges match" passes. That is exactly how a switch from
  // information_schema to catalogue ACLs was once "verified" while the dump silently
  // contained zero grant rows.
  //
  // So the dump is inspected for required coverage independently of the restore.
  // A genuinely empty database has no grants to capture, and must not be reported as
  // an incomplete capture. The requirement is conditional on there being objects.
  const hasObjects = (dump.tables ?? []).length > 0 || (dump.functions ?? []).length > 0;
  const requiredCoverage = [
    [
      'grants',
      (d) => !hasObjects || (d.grants ?? []).length > 0,
      'no privilege rows captured at all',
    ],
    [
      'schema grants',
      (d) => !hasObjects || (d.grants ?? []).some((g) => g.object_type === 'schema'),
      'no schema-level grants captured (USAGE on public would be lost on restore)',
    ],
    [
      'a grant row for every table',
      (d) => {
        const withGrants = new Set(
          (d.grants ?? []).filter((g) => g.object_type === 'table').map((g) => g.object),
        );
        const missing = (d.tables ?? []).map((t) => t.tableName).filter((n) => !withGrants.has(n));
        return missing.length === 0 || missing.join(', ');
      },
      'tables with no captured grants',
    ],
    [
      'sequence ownership',
      (d) =>
        (d.sequences ?? []).length === 0 ||
        (d.sequences ?? []).every((s) => s.owned_by) ||
        'a sequence has no owner recorded',
      'sequence ownership not captured',
    ],
  ];
  for (const [label, predicate, failureDetail] of requiredCoverage) {
    let result;
    try {
      result = predicate(dump);
    } catch {
      result = false;
    }
    check(
      `capture is complete: ${label}`,
      result === true,
      result === true ? 'present' : String(result === false ? failureDetail : result),
    );
  }

  // New captures carry catalog counts computed independently of the JSON arrays.
  // Comparing those counts with both the source dump and the re-capture catches a
  // query accidentally narrowed in one place while the other still reports the
  // full catalog. Older format-1 bundles without this additive field remain readable.
  const checkInventory = (label, snapshot) => {
    const inventory = snapshot?.capture_inventory;
    if (!inventory || typeof inventory !== 'object') return;
    const observed = {
      schemas: Array.isArray(snapshot.schemas) ? snapshot.schemas.length : null,
      tables: Array.isArray(snapshot.tables) ? snapshot.tables.length : null,
      columns: Array.isArray(snapshot.tables)
        ? snapshot.tables.reduce((count, table) => count + (table.columns?.length ?? 0), 0)
        : null,
      materialized_views: Array.isArray(snapshot.views)
        ? snapshot.views.filter((view) => view.kind === 'materialized view').length
        : null,
      sequences: Array.isArray(snapshot.sequences) ? snapshot.sequences.length : null,
      views: Array.isArray(snapshot.views) ? snapshot.views.length : null,
      extensions: Array.isArray(snapshot.extensions) ? snapshot.extensions.length : null,
      functions: Array.isArray(snapshot.functions) ? snapshot.functions.length : null,
      triggers: Array.isArray(snapshot.triggers) ? snapshot.triggers.length : null,
      indexes: Array.isArray(snapshot.indexes) ? snapshot.indexes.length : null,
      constraints: Array.isArray(snapshot.constraints) ? snapshot.constraints.length : null,
      policies: Array.isArray(snapshot.policies) ? snapshot.policies.length : null,
      row_counts:
        snapshot.row_counts && typeof snapshot.row_counts === 'object'
          ? Object.keys(snapshot.row_counts).length
          : null,
    };
    check(
      `capture inventory ${label}: supported version`,
      inventory.version === 1,
      `expected inventory version 1, got ${String(inventory.version)}`,
    );
    for (const [key, actual] of Object.entries(observed)) {
      const expected = inventory[key];
      check(
        `capture inventory ${label}: ${key}`,
        Number.isInteger(expected) && actual === expected,
        `catalog reports ${String(expected)}; capture contains ${String(actual)}`,
      );
    }
    for (const field of ['partitioned_tables', 'foreign_tables', 'materialized_views']) {
      const count = field === 'materialized_views' ? observed.materialized_views : inventory[field];
      check(
        `capture inventory ${label}: no unsupported ${field}`,
        Number.isInteger(count) && count === 0,
        `found ${String(count)} unsupported ${field}; this restore path cannot reproduce them`,
      );
    }
  };
  checkInventory('source', dump);
  checkInventory('restored', restored);
  if (dump?.capture_inventory && !restored?.capture_inventory) {
    check(
      'capture inventory restored',
      false,
      'source includes an independent catalog inventory but the restored capture does not',
    );
  }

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

  // IDENTITY IS PART OF THE CONTRACT, so it is compared, not assumed.
  //
  // This comparison used to be `${name}:${type}:${notNull}` only. A restore that converted
  // every `generated always as identity` column into an ordinary `nextval` default -- losing
  // attidentity and making an explicit insert legal where PostgreSQL must reject it --
  // therefore passed the structure check with no complaint. It produced valid IDs and a
  // different database contract. attidentity and the generated-column flag are now part of
  // the compared key.
  const columnDiffs = [];
  const keyOf = (c) => `${c.name}:${c.type}:${c.notNull}`;
  const signature = (c) => `${keyOf(c)}:id=${c.identity ?? ''}:gen=${c.generated ?? ''}`;
  for (const [key, table] of dumpTables) {
    const got = restoredTables.get(key);
    if (!got) continue;
    const want = (table.columns ?? []).map(signature).sort();
    const have = (got.columns ?? []).map(signature).sort();
    if (want.join('|') !== have.join('|')) {
      const lost = want.filter((c) => !have.includes(c));
      const gained = have.filter((c) => !want.includes(c));
      columnDiffs.push(
        `${key} (lost ${lost.length}: ${lost.slice(0, 3).join(' ')}; gained ${gained.length})`,
      );
    }
  }
  check(
    'column names, types, NOT NULL, identity and generated flags match',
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

  // Every object type the database actually contains must appear in the capture. A
  // capture that silently covers only tables passes a dump-vs-restore comparison
  // (both sides equally empty for sequences/functions/schemas) while losing the
  // privileges that matter most: EXECUTE on the definer functions and USAGE on the
  // schema. This is the shape of the information_schema regression, which returned
  // object_types: ["table"] only.
  const capturedTypes = new Set((dump.grants ?? []).map((g) => g.object_type));
  const expectedTypes = [];
  if ((dump.tables ?? []).length) expectedTypes.push('table');
  if ((dump.sequences ?? []).length) expectedTypes.push('sequence');
  if ((dump.functions ?? []).length) expectedTypes.push('function');
  if ((dump.schemas ?? (dump.grants ?? []).some((g) => g.object_type === 'schema')) && hasObjects)
    expectedTypes.push('schema');
  const missingTypes = [...new Set(expectedTypes)].filter((t) => !capturedTypes.has(t));
  check(
    'capture covers every object type that has privileges',
    missingTypes.length === 0,
    missingTypes.length ? `no privileges captured for: ${missingTypes.join(', ')}` : 'all types',
  );

  // --- table ownership ----------------------------------------------------
  // Ownership is not cosmetic: the owner carries the full implicit privilege set, so a
  // table restored under a different role has different effective rights even when
  // every explicit grant matches. This compares the recorded owner, so it fails if the
  // replay drops the `alter table ... owner to` step.
  const dumpOwnerBy = new Map((dump.tables ?? []).map((t) => [t.tableName, t.owner]));
  const restoredOwnerBy = new Map((restored.tables ?? []).map((t) => [t.tableName, t.owner]));
  const tableOwnerDiffs = [...dumpOwnerBy.entries()]
    .filter(([k, v]) => v && restoredOwnerBy.has(k) && restoredOwnerBy.get(k) !== v)
    .map(([k, v]) => `${k}: ${v} -> ${restoredOwnerBy.get(k)}`);
  check(
    'every table keeps its owner',
    tableOwnerDiffs.length === 0,
    tableOwnerDiffs.length ? tableOwnerDiffs.join('; ') : 'owners match',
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

  // Sequence ownership is restored, not just the sequence. A restored sequence owned by
  // a different role carries different implicit privileges, so its effective ACL is a
  // superset of the backup's even when every explicit grant matches.
  const ownerDiffs = [...dumpSeq.entries()]
    .filter(
      ([k, v]) => restoredSeq.has(k) && v.owned_by && restoredSeq.get(k).owned_by !== v.owned_by,
    )
    .map(([k, v]) => `${k}: ${v.owned_by} -> ${restoredSeq.get(k).owned_by}`);
  check(
    'every sequence keeps its owner',
    ownerDiffs.length === 0,
    ownerDiffs.length ? ownerDiffs.join('; ') : 'owners match',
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
