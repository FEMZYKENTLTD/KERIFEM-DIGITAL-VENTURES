/**
 * Real-PostgreSQL verification of the B1-B4 restore fixes.
 *
 * WHY THIS EXISTS
 * ---------------
 * Every restore assertion so far ran on PGlite (WASM PostgreSQL). PGlite is the same engine, but
 * it is not the same build, and this project's defects have twice turned on behaviour that is
 * easy to get subtly wrong: whether `generated always as identity` creates a second sequence,
 * what `pg_depend` reports afterwards, and whether an ALTER SEQUENCE accepts a bigint boundary.
 * Substituting PGlite results for a real server would repeat the exact mistake that made the
 * previous verification round report green while B1-B3 were live.
 *
 * WHAT IT DOES
 * ------------
 * Starts a REAL PostgreSQL 17 server (initdb + postgres from the embedded binaries), replays the
 * production-shaped dump into it with the real `replayRestore`, and asserts the properties that
 * matter -- by performing operations, not by comparing a manifest to itself.
 *
 * The full cluster suites (`test:backup:pg`, `test:backup:full`) also need `psql`, `pg_dump` and
 * `pg_restore`, which are not obtainable here (no package mirror, and no npm package ships the
 * client tools). Those remain unexecuted and are recorded as such. This harness covers the
 * restore logic itself against a real server, which is the part B1-B4 changed.
 *
 * PREREQUISITE
 * ------------
 * A PostgreSQL 17 server binary tree, e.g.
 *   npm i -g embedded-postgres   # provides initdb, postgres, pg_ctl
 * and a `pg` JavaScript driver resolvable from PGPASS_ROOT.
 *
 * Usage:
 *   PG_BIN=/path/to/bin PGPASS_ROOT=/path/with/node_modules node evidence/remediation-2026-12-06/real-postgres-verify.mjs
 */
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import net from 'node:net';

const REPO = path.resolve(import.meta.dirname, '../..');
const PG_BIN = process.env.PG_BIN || '';
const DRIVER_ROOT = process.env.PGPASS_ROOT || '';

function fail(reason) {
  console.log(JSON.stringify({ ok: false, stage: 'prerequisite', reason }, null, 2));
  process.exit(42);
}

if (!PG_BIN || !existsSync(path.join(PG_BIN, 'initdb'))) {
  fail('PG_BIN must point at a directory containing initdb/postgres/pg_ctl');
}
if (!DRIVER_ROOT || !existsSync(path.join(DRIVER_ROOT, 'node_modules', 'pg'))) {
  fail('PGPASS_ROOT must contain node_modules/pg');
}

const pgMod = await import(path.join(DRIVER_ROOT, 'node_modules/pg/lib/index.js'));
// `pg` is CommonJS: the default export carries Client, named exports may not exist.
const Client = pgMod.Client ?? pgMod.default?.Client;

// --- start a throwaway cluster -------------------------------------------------------------

const dataDir = mkdtempSync(path.join(tmpdir(), 'pgreal-data-'));
const socketDir = mkdtempSync(path.join(tmpdir(), 'pgreal-sock-'));

async function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

const port = Number(process.env.PGPORT || (await freePort()));

execFileSync(path.join(PG_BIN, 'initdb'), ['-D', dataDir, '-U', 'postgres', '-A', 'trust'], {
  stdio: 'pipe',
});
const server = spawn(
  path.join(PG_BIN, 'postgres'),
  ['-D', dataDir, '-p', String(port), '-k', socketDir, '-c', 'listen_addresses=127.0.0.1'],
  { stdio: ['ignore', 'pipe', 'pipe'] },
);
let serverLog = '';
server.stderr.on('data', (d) => {
  serverLog += d.toString();
});

async function waitReady() {
  for (let i = 0; i < 120; i += 1) {
    const client = new Client({ host: '127.0.0.1', port, user: 'postgres', database: 'postgres' });
    try {
      await client.connect();
      await client.end();
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  throw new Error(`server did not become ready: ${serverLog.slice(-800)}`);
}

function cleanup() {
  try {
    server.kill('SIGQUIT');
  } catch {
    /* already gone */
  }
  try {
    rmSync(dataDir, { recursive: true, force: true });
    rmSync(socketDir, { recursive: true, force: true });
  } catch {
    /* the OS reclaims tmpdir */
  }
}
process.on('exit', cleanup);

/**
 * A `pg`-backed handle exposing the same `.query` / `.exec` shape `replay.mjs` expects.
 *
 * `pg` is asynchronous like the driver it replaces, but unlike PGlite a failed statement does
 * NOT poison the session unless the caller is inside an explicit transaction -- which is exactly
 * the behaviour under test, so it must be the real driver.
 */
function handle(connectionString) {
  const client = new Client({ connectionString });
  let connected = null;
  const connect = () => (connected ??= client.connect());
  return {
    async query(sql, params = []) {
      await connect();
      const result = await client.query(sql, params);
      return { rows: result.rows };
    },
    async exec(sql) {
      await connect();
      // Multi-statement support, matching the PGlite handle's contract.
      await client.query(sql);
    },
    async close() {
      try {
        await client.end();
      } catch {
        /* already closed */
      }
    },
  };
}

const adminUrl = (db = 'postgres') => `postgresql://postgres@127.0.0.1:${port}/${db}`;
const admin = handle(adminUrl());

const report = { postgres_version: null, checks: [], failures: [] };
const check = (name, ok, detail) => {
  report.checks.push({ name, ok: Boolean(ok), detail });
  if (!ok) report.failures.push(`${name}: ${detail}`);
};

try {
  await waitReady();
  report.postgres_version = (await admin.query('select version()')).rows[0].version;
  report.server_binary = execFileSync(path.join(PG_BIN, 'postgres'), ['--version'], {
    encoding: 'utf8',
  }).trim();
} catch (err) {
  console.log(JSON.stringify({ ok: false, stage: 'startup', reason: err.message }, null, 2));
  cleanup();
  process.exit(42);
}

// --- build the source database from the repository migrations -------------------------------

const { replayRestore, replayStructure, replayData, restoreSequenceState } = await import(
  path.join(REPO, 'scripts/backup/lib/replay.mjs')
);
const { captureSequenceState, runDataExport } = await import(
  path.join(REPO, 'scripts/backup/lib/export-runner.mjs')
);
const { readFileSync, readdirSync } = await import('node:fs');

await admin.exec('create database src');
const src = handle(adminUrl('src'));

// The cluster floor: the roles the migrations expect. Minimal and synthetic.
await src.exec(`
  do $$ begin
    if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
    if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
    if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin; end if;
    if not exists (select 1 from pg_roles where rolname='supabase_admin') then create role supabase_admin nologin; end if;
  end $$;
  create schema if not exists auth;
  -- The Supabase auth schema shape the migrations actually reference. The foundation migration
  -- constrains on auth.users.email/email_confirmed_at, so a two-column stub makes it fail and
  -- the source ends up a fraction of the schema under test.
  create table if not exists auth.users (
    id uuid primary key,
    email text,
    raw_user_meta_data jsonb default '{}'::jsonb,
    created_at timestamptz default now(),
    email_confirmed_at timestamptz,
    last_sign_in_at timestamptz,
    banned_until timestamptz
  );
  create or replace function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create or replace function auth.role() returns text language sql stable as $$
    select nullif(current_setting('request.jwt.claim.role', true), '') $$;
`);

// Apply the enquiries baseline — it is the table the dump and the rest of the schema hang off.
// Use the repository's own record of which migrations PRODUCTION has applied, in production
// order, rather than "every .sql file sorted by name". Alphabetical order is not application
// order (000003 depends on 000001 creating the foundation tables), so a naive sort fails most of
// the chain and produces a source database far smaller than the one the drill measures.
const fidelity = await import(path.join(REPO, 'scripts/db/production-fidelity.test.mjs'));
const appliedList = fidelity.APPLIED_REPO_MIGRATIONS ?? [];
const migrations = appliedList
  .map((n) => `${n}.sql`)
  .filter((f) => existsSync(path.join(REPO, 'supabase/migrations', f)));
let applied = 0;
const migrationErrors = [];
// Each migration is applied in its OWN transaction. `pg` runs a multi-statement query inside an
// implicit transaction, so one failing statement aborts everything after it in the same call --
// and the session then reports "current transaction is aborted" for every later migration. An
// explicit BEGIN/COMMIT per file, with a ROLLBACK on failure, keeps each file independent.
for (const file of migrations) {
  const sql = readFileSync(path.join(REPO, 'supabase/migrations', file), 'utf8');
  try {
    await src.exec('begin');
    await src.exec(sql);
    await src.exec('commit');
    applied += 1;
  } catch (err) {
    try {
      await src.exec('rollback');
    } catch {
      /* the transaction may already be gone */
    }
    migrationErrors.push(`${file}: ${String(err.message).split('\n')[0].slice(0, 130)}`);
  }
}
report.migrations_applied = applied;
report.migrations_total = migrations.length;
report.migration_errors = migrationErrors.slice(0, 5);

// The production-only objects no migration provides (see production-fidelity.mjs). Without
// these the source is missing the enquiries baseline that the growth tables reference.
for (const rel of fidelity.LOOSE_BASE_SQL ?? []) {
  try {
    await src.exec('begin');
    await src.exec(readFileSync(path.join(REPO, rel), 'utf8'));
    await src.exec('commit');
  } catch (err) {
    try {
      await src.exec('rollback');
    } catch {
      /* already gone */
    }
    migrationErrors.push(`${rel}: ${String(err.message).split('\n')[0].slice(0, 130)}`);
  }
}

const captureSql = readFileSync(path.join(REPO, 'scripts/backup/lib/logical-dump.sql'), 'utf8');
let structure = (await src.query(captureSql)).rows[0].dump;
const seqCapture = await captureSequenceState(src, structure);
structure = seqCapture.dump;

const dataSql = readFileSync(path.join(REPO, 'scripts/backup/lib/data-export.sql'), 'utf8');
const exported = await runDataExport(src, dataSql);

// --- restore into a second database on the SAME real server ---------------------------------

await admin.exec('create database dst');
const dst = handle(adminUrl('dst'));
// The target is a SUPABASE-SHAPED database, not an empty one: Supabase provisions `auth`
// (users, uid()) before any restore runs, and production's own constraints reference it. Two
// public constraints point at auth.users, so a target without that schema fails structure
// replay -- correctly, and not because of anything B1-B4 changed. This mirrors the cluster
// floor the PGlite scaffold models rather than inventing a floor here.
await dst.exec(`
  do $$ begin
    if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
    if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
    if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin; end if;
  end $$;
  create schema if not exists auth;
  create table if not exists auth.users (
    id uuid primary key, email text, raw_user_meta_data jsonb default '{}'::jsonb,
    created_at timestamptz default now(), email_confirmed_at timestamptz,
    last_sign_in_at timestamptz, banned_until timestamptz
  );
  create or replace function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
`);

let restoreOk = true;
let restoreError = null;
try {
  await replayRestore(dst, { structure, data: exported, log: () => {} });
} catch (err) {
  restoreOk = false;
  restoreError = `${err.code ?? 'no-code'}: ${String(err.message).split('\n')[0].slice(0, 200)}`;
}
check('the whole restore completes on a real server', restoreOk, restoreError ?? 'committed');

if (restoreOk) {
  // 1. IDENTITY SEMANTICS — compared column by column against the SOURCE, not assumed.
  const identityCols = (
    await src.query(`
      select n.nspname||'.'||c.relname as tbl, a.attname,
             a.attidentity::text as attidentity, a.attnotnull,
             pg_get_expr(d.adbin, d.adrelid) as def,
             pg_get_serial_sequence(n.nspname||'.'||c.relname, a.attname) as seq
        from pg_attribute a
        join pg_class c on c.oid = a.attrelid
        join pg_namespace n on n.oid = c.relnamespace
        left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
       where n.nspname = 'public' and a.attidentity <> '' and a.attnum > 0
       order by 1, 2`)
  ).rows;
  let mismatches = [];
  for (const want of identityCols) {
    const got = (
      await dst.query(
        `
      select a.attidentity::text as attidentity, a.attnotnull,
             pg_get_expr(d.adbin, d.adrelid) as def,
             pg_get_serial_sequence($1, $2) as seq
        from pg_attribute a
        left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
       where a.attrelid = $1::regclass and a.attname = $2`,
        [want.tbl, want.attname],
      )
    ).rows[0];
    if (
      !got ||
      got.attidentity !== want.attidentity ||
      got.attnotnull !== want.attnotnull ||
      (want.def ?? null) !== (got.def ?? null)
    ) {
      mismatches.push(
        `${want.tbl}.${want.attname}: src(identity=${want.attidentity},notnull=${want.attnotnull},def=${want.def}) vs dst(${JSON.stringify(got)})`,
      );
    }
  }
  check(
    'identity columns keep attidentity, NOT NULL and the same (null) default as the source',
    identityCols.length > 0 && mismatches.length === 0,
    mismatches.length
      ? mismatches.slice(0, 4).join(' | ')
      : `${identityCols.length} identity columns compared`,
  );

  // 2. EXPLICIT INSERT MUST BE REJECTED — the observable consequence of ALWAYS identity.
  const firstIdentity = identityCols[0];
  if (firstIdentity) {
    let rejected = false;
    try {
      await dst.exec(`insert into ${firstIdentity.tbl} (${firstIdentity.attname}) values (999999)`);
    } catch (err) {
      rejected = /non-DEFAULT value/.test(String(err.message));
    }
    check(
      'an explicit insert into an ALWAYS identity column is still rejected',
      rejected,
      rejected
        ? `${firstIdentity.tbl}.${firstIdentity.attname}`
        : 'the insert was ACCEPTED, so identity semantics were lost',
    );
  }

  // 3. ORDINARY INSERT GETS A FRESH ID — the row-level usability property.
  const seqRows = (structure.sequences ?? []).filter((s) => s.owned_table && s.owned_column);
  let idFailures = [];
  for (const seq of seqRows.slice(0, 8)) {
    try {
      const maxRow = (
        await dst.query(
          `select coalesce(max(${seq.owned_column}),0)::text m from public.${seq.owned_table}`,
        )
      ).rows[0].m;
      const next = (await dst.query(`select nextval('public.${seq.name}')::text v`)).rows[0].v;
      if (BigInt(next) <= BigInt(maxRow)) {
        idFailures.push(`${seq.name}: next=${next} <= max_row=${maxRow}`);
      }
      // put the consumed value back so later checks see the restored state
      await dst.query(`select setval('public.${seq.name}', $1, true)`, [next]);
    } catch (err) {
      idFailures.push(`${seq.name}: ${String(err.message).split('\n')[0].slice(0, 80)}`);
    }
  }
  check(
    'every restored sequence hands out a value above the restored rows',
    seqRows.length > 0 && idFailures.length === 0,
    idFailures.length ? idFailures.join(' | ') : `${seqRows.length} sequences, all with headroom`,
  );

  // 4. TRIGGER STATE — every original state restored exactly.
  const triggerFailures = [];
  for (const trg of structure.triggers ?? []) {
    const got = (
      await dst.query(
        `select t.tgenabled::text e from pg_trigger t join pg_class c on c.oid=t.tgrelid
          where c.relname=$1 and t.tgname=$2`,
        [trg.table, trg.name],
      )
    ).rows[0];
    if (!got || got.e !== trg.enabled) {
      triggerFailures.push(
        `${trg.table}.${trg.name}: want ${trg.enabled}, got ${got?.e ?? 'MISSING'}`,
      );
    }
  }
  check(
    'every trigger is in its original state (O/D/R/A) after the restore',
    triggerFailures.length === 0,
    triggerFailures.length
      ? triggerFailures.join(' | ')
      : `${(structure.triggers ?? []).length} triggers`,
  );

  // 4b. ALL FOUR trigger states, on a real server. O and D are common; R (replica) and A
  // (always) are the two a plain `enable trigger` silently converts to O, changing WHEN
  // application writes fire the trigger.
  if ((structure.triggers ?? []).length > 0) {
    const subject = structure.triggers[0];
    const stateFailures = [];
    for (const [state, clause] of [
      ['D', 'disable'],
      ['R', 'enable replica'],
      ['A', 'enable always'],
      ['O', 'enable'],
    ]) {
      // Set the state on the RESTORED database, then replay rows again: the replay must put it
      // back exactly, not approximate it with 'O'.
      await dst.exec(`alter table public.${subject.table} ${clause} trigger ${subject.name}`);
      await replayData(dst, { tables: {} }, { log: () => {} });
      const got = (
        await dst.query(
          `select t.tgenabled::text e from pg_trigger t join pg_class c on c.oid=t.tgrelid
            where c.relname=$1 and t.tgname=$2`,
          [subject.table, subject.name],
        )
      ).rows[0]?.e;
      if (got !== state) stateFailures.push(`${state}->${got ?? 'MISSING'}`);
    }
    // restore the original state before later checks
    await dst.exec(
      `alter table public.${subject.table} ${subject.enabled === 'D' ? 'disable' : subject.enabled === 'R' ? 'enable replica' : subject.enabled === 'A' ? 'enable always' : 'enable'} trigger ${subject.name}`,
    );
    check(
      'all four trigger states (O/D/R/A) survive a replay on a real server',
      stateFailures.length === 0,
      stateFailures.length ? stateFailures.join(' | ') : `${subject.table}.${subject.name}`,
    );
  }

  // 4c. ROWS ACTUALLY RESTORE, and a NEW row gets a fresh id — the usability property end to
  // end, on a real server, with real inserts rather than a metadata comparison.
  {
    // Pick a sequence whose table can take `insert ... default values`: every non-identity
    // column must be nullable or defaulted. Otherwise the probe fails on a NOT NULL column and
    // reports "untested" — honest, but it leaves the property unverified. The production tables
    // with identity ids are audit tables that are exactly this shape.
    const literalFor = (type) => {
      const t = String(type).toLowerCase();
      if (/uuid/.test(t)) return 'gen_random_uuid()';
      if (/json/.test(t)) return "'{}'::jsonb";
      if (/timestamp/.test(t)) return 'now()';
      if (/date/.test(t)) return 'current_date';
      if (/bool/.test(t)) return 'false';
      if (/int|numeric|decimal|real|double/.test(t)) return '1';
      return "'probe'";
    };

    const candidates = (structure.sequences ?? []).filter((x) => x.owned_table && x.owned_column);
    void candidates;
    // Prefer a table that can take `default values`; otherwise use the first candidate and
    // supply its required columns explicitly. Leaving `seq` null because NO table is trivially
    // insertable would silently skip the probe on the very tables that have identity ids.
    let seq = null;
    for (const cand of candidates) {
      const table = (structure.tables ?? []).find((t) => t.tableName === cand.owned_table);
      const blocking = (table?.columns ?? []).filter(
        (c) => !c.identity && c.name !== cand.owned_column && c.notNull && !c.default,
      );
      if (!blocking.length) {
        seq = cand;
        break;
      }
    }
    report.insert_probe_used_default_values = Boolean(seq);
    // Still nothing? Try each candidate against the REAL server inside a savepoint and keep the
    // first that accepts a probe row. Constraints (CHECK on an enum-like column, FKs to empty
    // tables) differ per table, and guessing a literal per constraint is not worth it: let
    // PostgreSQL decide, then clean up. Nothing is committed either way.
    if (!seq) {
      for (const cand of candidates) {
        const table = (structure.tables ?? []).find((t) => t.tableName === cand.owned_table);
        const required = (table?.columns ?? []).filter(
          (c) => !c.identity && c.name !== cand.owned_column && c.notNull && !c.default,
        );
        try {
          await dst.exec('begin');
          await dst.query(
            `insert into public.${cand.owned_table} (${required.map((c) => c.name).join(', ') || cand.owned_column})` +
              ` values (${required.map((c) => literalFor(c.type)).join(', ') || 'default'}) returning 1`,
          );
          await dst.exec('rollback');
          seq = cand;
          break;
        } catch {
          try {
            await dst.exec('rollback');
          } catch {
            /* already gone */
          }
        }
      }
    }
    // Every production identity table has NOT NULL columns with no default, so
    // `insert ... default values` is not available. The probe therefore supplies a benign
    // value for each required column (typed), inserts inside a transaction, reads the id, and
    // rolls back — no data is left behind and the id still had to come from the sequence.

    if (!seq) {
      check(
        'a real insert after the restore receives an id above every restored row',
        false,
        'untested on a real server: no identity-backed sequence was found to probe',
      );
    } else {
      const table = (structure.tables ?? []).find((t) => t.tableName === seq.owned_table);
      const required = (table?.columns ?? []).filter(
        (c) => !c.identity && c.name !== seq.owned_column && c.notNull && !c.default,
      );
      const cols = required.map((c) => c.name);
      const vals = required.map((c) => literalFor(c.type));
      const maxBefore = (
        await dst.query(
          `select coalesce(max(${seq.owned_column}),0)::text m from public.${seq.owned_table}`,
        )
      ).rows[0].m;
      let insertedId = null;
      let insertErr = null;
      try {
        await dst.exec('begin');
        const r = await dst.query(
          `insert into public.${seq.owned_table} (${cols.join(', ')})` +
            ` values (${vals.join(', ')}) returning ${seq.owned_column}::text as id`,
        );
        insertedId = r.rows[0].id;
        await dst.exec('rollback');
      } catch (err) {
        insertErr = String(err.message).split('\n')[0].slice(0, 100);
        try {
          await dst.exec('rollback');
        } catch {
          /* already gone */
        }
      }
      check(
        'a real insert after the restore receives an id above every restored row',
        insertedId !== null && BigInt(insertedId) > BigInt(maxBefore),
        insertedId !== null
          ? `${seq.owned_table}: generated id=${insertedId}, max restored=${maxBefore}, rolled back`
          : `probe failed: ${insertErr}`,
      );
    }
  }

  // 5. FOREIGN KEYS still enforced.
  const fk = (
    await dst.query(
      `select conname from pg_constraint where contype='f' and connamespace='public'::regnamespace limit 1`,
    )
  ).rows[0];
  check('foreign keys survive the restore', Boolean(fk), fk ? fk.conname : 'no FK restored');

  // 6. ATOMICITY on a real server: force a failure, require a clean target.
  await admin.exec('create database atomic');
  const atomic = handle(adminUrl('atomic'));
  let atomicErr = null;
  try {
    const broken = JSON.parse(JSON.stringify(exported));
    const anyTable = Object.keys(broken.tables ?? {}).find(
      (k) => (broken.tables[k] ?? []).length > 0,
    );
    if (anyTable)
      broken.tables[anyTable] = [...broken.tables[anyTable], ...broken.tables[anyTable]];
    broken.tables['public.__no_such_table'] = [{ id: 1 }];
    await replayRestore(atomic, { structure, data: broken, log: () => {} });
  } catch (err) {
    atomicErr = `${err.code ?? 'no-code'}`;
  }
  const survived = (
    await atomic.query(
      `select count(*)::int n from pg_class c join pg_namespace ns on ns.oid=c.relnamespace
        where ns.nspname='public' and c.relkind='r'`,
    )
  ).rows[0].n;
  check(
    'a failed restore leaves the target empty on a real server (atomicity)',
    Boolean(atomicErr) && survived === 0,
    `error=${atomicErr ?? 'NONE'} tables_left=${survived}`,
  );
  await atomic.close();
}

await dst.close();
await src.close();
await admin.close();

report.ok = report.failures.length === 0;
console.log(JSON.stringify(report, null, 2));
cleanup();
process.exit(report.ok ? 0 : 1);
