import { createHash } from 'node:crypto';

/**
 * Backup bundle envelope, compatibility and integrity.
 *
 * A backup has two independent failure modes that look identical from the outside:
 * the file is damaged, and the file is fine but was written by a different version
 * of this tool. The first is corruption; the second is a restore that runs to
 * completion and produces a database that is subtly not the one that was backed
 * up. Both must be refused before replay starts, not discovered afterwards.
 *
 * So a bundle carries an explicit format version and a self-describing scope, and
 * this module decides whether the current reader understands it.
 */

/** Bump when the bundle's shape changes in a way older readers cannot handle. */
export const FORMAT_VERSION = 1;

/**
 * Oldest format version this reader can still restore.
 *
 * Kept as a separate number so that a reader can accept bundles written before a
 * change that only added fields. A reader must never accept a bundle *newer* than
 * itself: unknown fields are how a restore quietly loses objects.
 */
export const MIN_READABLE_VERSION = 1;

export class BackupIntegrityError extends Error {
  constructor(code, message, detail = {}) {
    super(message);
    this.name = 'BackupIntegrityError';
    this.code = code;
    this.detail = detail;
  }
}

/**
 * Validate a parsed bundle before any of it is replayed.
 *
 * Ordered from cheapest to most expensive, and every check names the thing that is
 * wrong so an operator reading the error knows what to do about it.
 *
 * @param {object} bundle
 * @param {{expectVersion?: number}} [options]
 * @returns {{ok: true, bundle: object, warnings: string[]}}
 */
export function validateBundle(bundle, { expectVersion } = {}) {
  const warnings = [];
  if (!bundle || typeof bundle !== 'object')
    throw new BackupIntegrityError('NOT_AN_OBJECT', 'backup bundle is not a JSON object');

  // --- version ------------------------------------------------------------
  const version = bundle.formatVersion;
  if (version === undefined || version === null)
    throw new BackupIntegrityError(
      'NO_FORMAT_VERSION',
      'backup bundle has no formatVersion; it cannot be proven restorable by this reader',
    );
  if (!Number.isInteger(version))
    throw new BackupIntegrityError(
      'BAD_FORMAT_VERSION',
      `backup bundle formatVersion is not an integer: ${JSON.stringify(version)}`,
      { version },
    );
  if (expectVersion !== undefined && version !== expectVersion)
    throw new BackupIntegrityError(
      'FORMAT_VERSION_MISMATCH',
      `expected bundle formatVersion ${expectVersion}, found ${version}`,
      { expected: expectVersion, found: version },
    );
  if (version > FORMAT_VERSION)
    throw new BackupIntegrityError(
      'BUNDLE_TOO_NEW',
      `backup bundle was written by a newer writer (formatVersion ${version}, this reader understands ${FORMAT_VERSION}); refusing to restore it rather than silently drop fields it does not know about`,
      { version, supported: FORMAT_VERSION },
    );
  if (version < MIN_READABLE_VERSION)
    throw new BackupIntegrityError(
      'BUNDLE_TOO_OLD',
      `backup bundle formatVersion ${version} is below the readable minimum ${MIN_READABLE_VERSION}`,
      { version, minimum: MIN_READABLE_VERSION },
    );

  // --- structure ----------------------------------------------------------
  const dump = bundle.dump;
  if (!dump || typeof dump !== 'object')
    throw new BackupIntegrityError('NO_STRUCTURE', 'backup bundle has no structure section');
  if (!Array.isArray(dump.tables))
    throw new BackupIntegrityError('NO_TABLES', 'backup bundle structure has no tables array');

  // New captures include independent catalog counts. Refuse unsupported relation
  // kinds before replay rather than quietly omitting their rows or changing their
  // semantics (for example, turning a materialized view into a regular view).
  if (dump.capture_inventory !== undefined) {
    const inventory = dump.capture_inventory;
    if (!inventory || typeof inventory !== 'object' || Array.isArray(inventory))
      throw new BackupIntegrityError(
        'BAD_CAPTURE_INVENTORY',
        'capture_inventory must be an object of catalog counts',
      );
    if (inventory.version !== 1)
      throw new BackupIntegrityError(
        'BAD_CAPTURE_INVENTORY',
        `unsupported capture_inventory version ${String(inventory.version)}`,
      );
    const inventoryFields = [
      'schemas',
      'tables',
      'partitioned_tables',
      'foreign_tables',
      'columns',
      'sequences',
      'views',
      'materialized_views',
      'extensions',
      'functions',
      'triggers',
      'indexes',
      'constraints',
      'policies',
      'row_counts',
    ];
    for (const field of inventoryFields) {
      if (!Number.isInteger(inventory[field]) || inventory[field] < 0)
        throw new BackupIntegrityError(
          'BAD_CAPTURE_INVENTORY',
          `capture_inventory.${field} must be a non-negative integer`,
          { field, value: inventory[field] },
        );
    }
    const unsupported = Object.fromEntries(
      ['partitioned_tables', 'foreign_tables', 'materialized_views']
        .map((field) => [field, inventory[field]])
        .filter(([, count]) => count > 0),
    );
    if (Object.keys(unsupported).length) {
      throw new BackupIntegrityError(
        'UNSUPPORTED_RELATION_KIND',
        `backup contains relation kinds this restore path cannot reproduce: ${Object.entries(
          unsupported,
        )
          .map(([kind, count]) => `${kind}=${count}`)
          .join(', ')}; refusing to omit data or alter their semantics`,
        unsupported,
      );
    }
  }

  // A structure that claims tables but has no row counts cannot be verified; a
  // restore would report success with the verifier comparing nothing.
  if (dump.tables.length > 0 && !dump.row_counts)
    throw new BackupIntegrityError(
      'NO_ROW_COUNTS',
      'backup bundle has tables but no row_counts; a restore of it could not be verified',
    );

  const requiredArrays = ['functions', 'triggers', 'indexes', 'constraints', 'policies'];
  for (const key of requiredArrays) {
    if (dump[key] === undefined) warnings.push(`structure has no '${key}' section`);
    else if (!Array.isArray(dump[key]))
      throw new BackupIntegrityError('BAD_SECTION', `structure section '${key}' is not an array`);
  }
  if (!Array.isArray(dump.sequences)) warnings.push("structure has no 'sequences' section");
  if (!Array.isArray(dump.views)) warnings.push("structure has no 'views' section");
  if (!Array.isArray(dump.grants)) warnings.push("structure has no 'grants' section");

  // --- data ---------------------------------------------------------------
  const data = bundle.data;
  if (data !== undefined) {
    if (!data || typeof data !== 'object' || typeof data.tables !== 'object')
      throw new BackupIntegrityError(
        'BAD_DATA',
        'backup bundle data section is not { tables: {...} }',
      );
    for (const [table, rows] of Object.entries(data.tables)) {
      if (!Array.isArray(rows))
        throw new BackupIntegrityError('BAD_DATA_TABLE', `data for ${table} is not an array`, {
          table,
        });
    }
  }

  // --- plausibility -------------------------------------------------------
  // An empty database is legitimate. A database that claims tables, reports zero
  // rows everywhere, and has no exclusions is more likely a failed export than an
  // empty system, so surface it as a warning rather than a hard stop.
  const totalRows = Object.values(dump.row_counts ?? {}).reduce((a, b) => a + Number(b || 0), 0);
  if (dump.tables.length > 0 && totalRows === 0)
    warnings.push('structure declares tables but every row count is zero');

  return { ok: true, bundle, warnings };
}

/**
 * Detect a truncated or damaged artifact by comparing its bytes against the
 * checksum recorded when it was written.
 *
 * This is the check that catches an interrupted upload, which is the commonest way
 * a backup that "exists" is not a backup.
 */
export function verifyArtifactDigest(buffer, expectedSha256, label = 'artifact') {
  if (typeof expectedSha256 !== 'string' || !/^[0-9a-f]{64}$/i.test(expectedSha256))
    throw new BackupIntegrityError(
      'NO_EXPECTED_DIGEST',
      `no valid sha256 was recorded for ${label}; cannot prove it is intact`,
    );
  const actual = createHash('sha256').update(buffer).digest('hex');
  if (actual !== expectedSha256.toLowerCase())
    throw new BackupIntegrityError(
      'DIGEST_MISMATCH',
      `${label} is corrupt or incomplete: expected sha256 ${expectedSha256}, computed ${actual}`,
      { expected: expectedSha256, actual },
    );
  return { ok: true, sha256: actual };
}

/**
 * Decide whether a restore may proceed, and refuse clearly when it may not.
 *
 * Kept as one function so that every caller applies the same bar: a restore is
 * allowed only when the bundle is understood, intact, and carries enough
 * information to prove the result afterwards.
 */
export function assertRestorable({ bundle, artifactBuffer, expectedSha256 }) {
  const { warnings } = validateBundle(bundle);
  if (artifactBuffer !== undefined)
    verifyArtifactDigest(artifactBuffer, expectedSha256, 'backup artifact');
  if (!Array.isArray(bundle.dump.row_counts) && !bundle.dump.row_counts)
    throw new BackupIntegrityError(
      'UNVERIFIABLE',
      'bundle has no row counts, so a restore could not be proven correct',
    );
  return { ok: true, warnings, formatVersion: bundle.formatVersion };
}
