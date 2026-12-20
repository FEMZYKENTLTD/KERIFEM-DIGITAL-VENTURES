#!/usr/bin/env node
/**
 * KERIFEM Backup & Recovery System — restore into a DISPOSABLE target only.
 *
 * Hard guards (not configurable away):
 *   - The production project ref (enhvqlqsuulfjyvmqxxv) is refused as a target.
 *   - Target equal to BACKUP_DATABASE_URL is refused.
 *   - Requires --confirm disposable. The target must contain no user tables
 *     unless --wipe-target is given (wipe affects ONLY the explicit target).
 *   - Provenance gate (F10): manifest must carry a provenance block (or pass
 *     --allow-legacy-manifest). Production-class artifacts require
 *     --expect-environment production --expect-project-ref <manifest ref>.
 *     Flags: --expect-environment <local|staging|production|any>,
 *     --expect-backup-class <test|production|any>, --expect-project-ref <ref>.
 *   - Every restore writes recovery-report-<stamp>.md with evidence.
 *
 * This tool never talks to production on its own; the operator points it at
 * the disposable project explicitly (runbook: docs/backup-recovery-runbook-2026-12-01.md).
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseEncryptionKey, decryptBackup, sha256Hex } from './lib/crypto.mjs';
import { checkCompatibility, readArchiveProvenance, readClientVersion } from './lib/pg-compat.mjs';
import { verifyManifestAgainstFiles, assertManifestExpectation } from './lib/manifest.mjs';
import { restoreStorage, storageRestoreVerified } from './lib/storage.mjs';
import { prepareStorageRestore } from './lib/storage-preflight.mjs';

export const PRODUCTION_PROJECT_REF = 'enhvqlqsuulfjyvmqxxv';

/** Exported for tests. Throws unless the target is clearly not production. */
export function assertSafeTarget(targetUrl) {
  const url = String(targetUrl ?? '');
  if (!url) throw new Error('target URL is empty');
  if (url.includes(PRODUCTION_PROJECT_REF)) {
    throw new Error(
      `refusing to restore: target contains the production project ref (${PRODUCTION_PROJECT_REF})`,
    );
  }
  const source = process.env.BACKUP_DATABASE_URL;
  if (source && url === source) {
    throw new Error('refusing to restore: target equals BACKUP_DATABASE_URL');
  }
  return true;
}

function arg(name, fallback = undefined) {
  const idx = process.argv.indexOf(`--${name}`);
  if (idx !== -1 && process.argv[idx + 1] && !process.argv[idx + 1].startsWith('--'))
    return process.argv[idx + 1];
  const inline = process.argv.find((a) => a.startsWith(`--${name}=`));
  return inline ? inline.slice(name.length + 3) : fallback;
}
function flag(name) {
  return process.argv.includes(`--${name}`);
}

async function main() {
  const artifact = arg('artifact');
  const targetUrl = arg('target-url', process.env.RESTORE_TARGET_URL);
  const confirm = arg('confirm', '');
  const skipStorage = flag('skip-storage');
  const wipeTarget = flag('wipe-target');
  const keepStaging = flag('keep-staging');
  // F10 expectations (env fallbacks): a restore declares what it EXPECTS.
  // Production-class artifacts require explicit matching expectations.
  const expectEnvironment = arg(
    'expect-environment',
    process.env.RESTORE_EXPECT_ENVIRONMENT ?? 'any',
  );
  const expectBackupClass = arg(
    'expect-backup-class',
    process.env.RESTORE_EXPECT_BACKUP_CLASS ?? 'any',
  );
  const expectProjectRef = arg(
    'expect-project-ref',
    process.env.RESTORE_EXPECT_PROJECT_REF ?? undefined,
  );
  const allowLegacyManifest = flag('allow-legacy-manifest');

  if (!artifact) throw new Error('--artifact <file.kern> is required');
  if (confirm !== 'disposable') {
    throw new Error(
      'Refusing to restore without --confirm disposable. This tool restores into disposable projects only — see the runbook.',
    );
  }
  assertSafeTarget(targetUrl);

  const key = parseEncryptionKey(process.env.BACKUP_ENCRYPTION_KEY);
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'kerifem-restore-'));
  const stage = path.join(work, 'restore');
  fs.mkdirSync(stage, { recursive: true });
  try {
    const report = [];
    const log = (line) => {
      report.push(line);
      console.log('[restore]', line);
    };

    // 1) checksum vs sidecar (if the operator supplies it)
    const sidecar = arg('artifact-sha256', `${artifact}.sha256`);
    if (fs.existsSync(sidecar)) {
      const expected = fs.readFileSync(sidecar, 'utf8').trim().split(/\s+/)[0];
      const actual = sha256Hex(fs.readFileSync(artifact));
      if (expected !== actual)
        throw new Error(
          `artifact sha256 mismatch (expected ${expected.slice(0, 16)}…, got ${actual.slice(0, 16)}…)`,
        );
      log(`artifact sha256 verified against ${path.basename(sidecar)}`);
    } else {
      log(
        'WARNING: no .sha256 sidecar found next to the artifact; continuing with decrypt-only verification',
      );
    }

    // 2) decrypt + untar + manifest check
    const artifactBytes = fs.readFileSync(artifact);
    const tarBytes = decryptBackup(artifactBytes, key);
    const tarPath = path.join(work, 'payload.tar.gz');
    fs.writeFileSync(tarPath, tarBytes);
    // Defence in depth: confine every archive member to the extraction dir.
    const members = execFileSync('tar', ['-tzf', tarPath], { encoding: 'utf8' }).split('\n');
    for (const member of members) {
      if (!member.trim()) continue;
      const normalized = member.replace(/\\/g, '/');
      if (normalized.startsWith('/') || normalized.split('/').includes('..')) {
        throw new Error(`unsafe path in backup archive: ${member}`);
      }
    }
    execFileSync('tar', ['-xzf', tarPath, '-C', stage, '--no-same-owner'], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const root = fs.readdirSync(stage).find((n) => n.startsWith('kerifem-backup-'));
    if (!root) throw new Error('bundle does not contain kerifem-backup-* root');
    const bundleDir = path.join(stage, root);
    const fileMap = {};
    const walk = (dir, prefix = '') => {
      for (const name of fs.readdirSync(dir)) {
        const full = path.join(dir, name);
        const rel = prefix ? `${prefix}/${name}` : name;
        const stat = fs.statSync(full);
        if (stat.isDirectory()) walk(full, rel);
        else fileMap[rel] = fs.readFileSync(full);
      }
    };
    walk(bundleDir);
    const manifestOnDisk = JSON.parse(
      fs.readFileSync(path.join(bundleDir, 'MANIFEST.json'), 'utf8'),
    );
    // F10 gate — verify the artifact's provenance BEFORE any target interaction
    // beyond local file handling. No flags => defaults: test-class passes,
    // production-class is REFUSED without --expect-environment production
    // --expect-project-ref <manifest ref>.
    let expectation;
    try {
      expectation = assertManifestExpectation(manifestOnDisk, {
        expectEnvironment,
        expectBackupClass,
        expectProjectRef,
        allowLegacyManifest,
      });
    } catch (err) {
      throw new Error(`provenance gate refused: ${err.message}`);
    }
    if (expectation.legacy) {
      log(
        'WARNING: legacy manifest without provenance — expecting pre-2 artifact; restore continues by explicit operator choice',
      );
    } else {
      const p = expectation.provenance;
      log(
        `provenance gate ok — environment=${p.environment} backup_class=${p.backup_class} project_ref=${p.project_ref ?? 'null'} migration_version=${p.migration_version ?? 'unknown'} workflow_run_id=${p.workflow_run_id ?? 'local'}`,
      );
    }
    const check = verifyManifestAgainstFiles(manifestOnDisk, fileMap);
    if (!check.ok) throw new Error(`manifest verification failed: ${check.errors.join('; ')}`);
    log(
      `bundle decrypted and verified (${Object.keys(fileMap).length} files, backup_id=${manifestOnDisk.backup_id})`,
    );

    // Validate the storage manifest and its declared bytes before any target mutation.
    let storagePlan = null;
    const storageManifestPath = 'storage/storage-manifest.json';
    if (
      !skipStorage &&
      manifestOnDisk.kind === 'full' &&
      !Object.hasOwn(fileMap, storageManifestPath)
    ) {
      throw new Error('full backup has no storage manifest; storage restore incomplete');
    }
    if (!skipStorage && Object.hasOwn(fileMap, storageManifestPath)) {
      const declared = new Set(manifestOnDisk.artifacts.map((entry) => entry.path));
      if (!declared.has(storageManifestPath)) {
        throw new Error('storage manifest is not declared by the backup manifest');
      }
      const declaredFiles = Object.fromEntries(
        Object.entries(fileMap).filter(([name]) => declared.has(name)),
      );
      storagePlan = prepareStorageRestore(
        JSON.parse(fileMap[storageManifestPath].toString('utf8')),
        declaredFiles,
      );
      log(`storage preflight passed (${storagePlan.objects.length} object(s))`);
    }

    const psqlBin =
      process.env.PSQL_BIN || (process.env.PGBIN ? path.join(process.env.PGBIN, 'psql') : 'psql');
    const pgRestoreBin =
      process.env.PG_RESTORE_BIN ||
      (process.env.PGBIN ? path.join(process.env.PGBIN, 'pg_restore') : 'pg_restore');

    // 3) refuse non-empty target unless explicitly wiped
    const existing = execFileSync(
      psqlBin,
      [
        targetUrl,
        '-At',
        '-c',
        "select count(*) from information_schema.tables where table_schema='public' and table_type='BASE TABLE';",
      ],
      { encoding: 'utf8' },
    ).trim();
    if (Number(existing) > 0 && !wipeTarget) {
      throw new Error(
        `target has ${existing} user tables; refusing to restore into a non-empty database (use --wipe-target only on a disposable project you control)`,
      );
    }
    if (Number(existing) > 0 && wipeTarget)
      log(`WARNING: wiping ${existing} user tables on the disposable target (--wipe-target given)`);

    // 3b) version compatibility, read from the artifact itself.
    // The archive records both the source server and the producing pg_dump, so this check needs
    // no external metadata. Restoring into a newer server is supported; a restore client older
    // than the dumping client is a hazard PostgreSQL will not refuse for us, so it is surfaced
    // and, if it is a down-major restore into an older destination, refused outright.
    {
      const prov = readArchiveProvenance(pgRestoreBin, path.join(bundleDir, 'database.dump'));
      if (!prov) {
        log('compat: archive provenance unreadable — continuing without a version check');
      } else {
        const restoreClient = readClientVersion(pgRestoreBin);
        const destServer = (() => {
          try {
            const out = execFileSync(psqlBin, [targetUrl, '-At', '-c', 'show server_version;'], {
              encoding: 'utf8',
              stdio: ['ignore', 'pipe', 'pipe'],
            });
            return out.trim();
          } catch {
            return null;
          }
        })();
        const compat = checkCompatibility({
          sourceServer: prov.sourceServer,
          dumpClient: prov.dumpClient,
          restoreClient,
          destServer: destServer
            ? {
                major: Number(destServer.split('.')[0]),
                minor: Number(destServer.split('.')[1] || 0),
              }
            : null,
        });
        for (const w of compat.warnings) log(`compat warning: ${w}`);
        if (!compat.ok) {
          for (const f of compat.failures) console.error(`compat error: ${f}`);
          throw new Error(`refusing to restore: ${compat.failures.join('; ')}`);
        }
        log(
          `compat ok archive from ${prov.sourceServer.major}.${prov.sourceServer.minor} ` +
            `dumped by pg_dump ${prov.dumpClient.major}.${prov.dumpClient.minor}` +
            ` restore client ${restoreClient.major}.${restoreClient.minor}`,
        );
      }
    }

    // 4) restore — scope: public schema (the application). The dump also carries
    // storage-schema DDL and supabase_migrations data, but targets that are real
    // disposable Supabase projects (or the local fixture) already own those
    // schemas, so restoring DDL there would conflict. Storage bytes are handled
    // by the Storage restore step; migration history is loaded best-effort.
    execFileSync(
      pgRestoreBin,
      [
        '--no-owner',
        '--schema=public',
        '--single-transaction',
        ...(wipeTarget ? ['--clean', '--if-exists'] : []),
        '--dbname',
        targetUrl,
        path.join(bundleDir, 'database.dump'),
      ],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );
    log('database restored via pg_restore (schema=public)');
    try {
      execFileSync(
        pgRestoreBin,
        [
          '--no-owner',
          '--no-privileges',
          '--schema=supabase_migrations',
          '--section=data',
          '--dbname',
          targetUrl,
          path.join(bundleDir, 'database.dump'),
        ],
        { stdio: ['ignore', 'pipe', 'pipe'] },
      );
      log('migration history (supabase_migrations.schema_migrations) restored');
    } catch (err) {
      log(
        `WARNING: migration history not restored (non-fatal): ${String(err.message).slice(0, 200)}`,
      );
    }

    // 5) verification probes vs manifest evidence
    const evidence = JSON.parse(fs.readFileSync(path.join(bundleDir, 'db-evidence.json'), 'utf8'));
    const countSql =
      "select count(*) from information_schema.tables where table_schema='public' and table_type='BASE TABLE';";
    const targetTables = Number(
      execFileSync(psqlBin, [targetUrl, '-At', '-c', countSql], { encoding: 'utf8' }).trim(),
    );
    const policies = Number(
      execFileSync(
        psqlBin,
        [targetUrl, '-At', '-c', "select count(*) from pg_policies where schemaname='public';"],
        { encoding: 'utf8' },
      ).trim(),
    );
    const functions = Number(
      execFileSync(
        psqlBin,
        [
          targetUrl,
          '-At',
          '-c',
          "select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public';",
        ],
        { encoding: 'utf8' },
      ).trim(),
    );
    const rlsTables = Number(
      execFileSync(
        psqlBin,
        [
          targetUrl,
          '-At',
          '-c',
          "select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and c.relrowsecurity;",
        ],
        { encoding: 'utf8' },
      ).trim(),
    );
    const countMismatches = [];
    for (const [qualified, expected] of Object.entries(evidence.counts ?? {})) {
      if (expected == null) continue;
      const [schema, name] = qualified.split('.');
      try {
        const actual = Number(
          execFileSync(
            psqlBin,
            [targetUrl, '-At', '-c', `select count(*) from "${schema}"."${name}";`],
            { encoding: 'utf8' },
          ).trim(),
        );
        if (actual !== expected)
          countMismatches.push(`${qualified}: source=${expected} target=${actual}`);
      } catch {
        countMismatches.push(`${qualified}: probe failed on target`);
      }
    }
    const integrityOk =
      countMismatches.length === 0 &&
      targetTables === (evidence.tables?.length ?? targetTables) &&
      policies === (evidence.policies ?? policies) &&
      functions === (evidence.functions ?? functions);
    log(
      `tables: source=${evidence.tables?.length ?? '?'} target=${targetTables}; policies: source=${evidence.policies} target=${policies}; functions: source=${evidence.functions} target=${functions}; RLS-enabled public tables: ${rlsTables}`,
    );
    if (countMismatches.length) log('ROW-COUNT MISMATCHES:', countMismatches.join(' | '));
    else log('row counts match the backup evidence for every probed table');

    // 6) storage restore (operator points BACKUP_STORAGE_* at the disposable target)
    let storageResult = {
      status: skipStorage ? 'skipped (--skip-storage)' : 'not-configured',
      objects: [],
    };
    if (storagePlan) {
      storageResult = await restoreStorage({ ...storagePlan, log: (m) => log(m) });
    }

    const storageAttempted = storagePlan !== null;
    const storageOk = !storageAttempted || storageRestoreVerified(storageResult);
    if (!storageOk)
      log('STORAGE RESTORE FAILED: at least one object was not uploaded and checksum-verified');

    // 7) recovery report
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const reportPath = path.join(process.cwd(), `recovery-report-${stamp}.md`);
    fs.writeFileSync(
      reportPath,
      [
        '# KERIFEM recovery drill report',
        '',
        `- backup_id: ${manifestOnDisk.backup_id}`,
        `- provenance: env=${manifestOnDisk.provenance?.environment ?? 'legacy'} class=${manifestOnDisk.provenance?.backup_class ?? 'legacy'} project_ref=${manifestOnDisk.provenance?.project_ref ?? 'legacy'} migration_version=${manifestOnDisk.provenance?.migration_version ?? 'unknown'} workflow_run_id=${manifestOnDisk.provenance?.workflow_run_id ?? 'local'}`,
        `- target: disposable project (ref NOT recorded here — keep it out of git)`,
        `- date: ${new Date().toISOString()}`,
        `- integrity vs manifest: ${integrityOk ? 'PASS' : 'FAIL'}`,
        `- tables: ${targetTables} (source ${evidence.tables?.length ?? '?'})`,
        `- RLS-enabled public tables: ${rlsTables} (source ${evidence.rlsEnabledTables})`,
        `- policies: ${policies} (source ${evidence.policies})`,
        `- functions: ${functions} (source ${evidence.functions})`,
        `- row-count mismatches: ${countMismatches.length ? countMismatches.join('; ') : 'none'}`,
        `- storage restore: ${storageResult.status ?? 'ran'} (${(storageResult.objects ?? []).filter((o) => o.ok).length}/${(storageResult.objects ?? []).length} uploaded; ${(storageResult.objects ?? []).filter((o) => o.verified).length}/${(storageResult.objects ?? []).length} checksum-verified)`,
        '',
        '## Residual manual checks (runbook §4)',
        '- Convert the placeholder auth.users shell to a signable account (Auth Admin API) BEFORE first sign-in.',
        '- Sign in and open GrowthOS: pipeline, proposals, projects, documents.',
        '- Run one authenticated smoke check of an owner-only page.',
        '',
        '## Verdict',
        integrityOk && storageOk
          ? storageAttempted
            ? 'Database checks passed and restored storage objects passed checksum verification; complete manual checks before reliance.'
            : 'Database checks passed; storage was not restored or verified.'
          : 'NOT restorable as-is — investigate database or storage mismatches before any reliance.',
      ].join('\n'),
    );
    log('recovery report written:', reportPath);
    process.exitCode = integrityOk && storageOk ? 0 : 1;
  } finally {
    if (!keepStaging) fs.rmSync(work, { recursive: true, force: true });
  }
}

const invokedDirectly =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (invokedDirectly) {
  main().catch((err) => {
    console.error('[restore] FAILED:', err.message);
    // A failed restore may still have committed objects. `--single-transaction` protects ONE
    // pg_restore call, but this tool makes several (public schema, then migration history), so a
    // later failure leaves everything the earlier call committed. Saying only "FAILED" invites an
    // operator to retry into a half-populated database, so state the target's condition explicitly.
    console.error(
      '[restore] INCOMPLETE: the restore did not finish. The target database may contain ' +
        'partially restored objects and is NOT in a known-good state. Verify it before reuse, ' +
        'and drop or recreate the target database before retrying.',
    );
    process.exit(1);
  });
}
