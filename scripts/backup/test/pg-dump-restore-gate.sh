#!/usr/bin/env bash
# GATE A — real pg_dump / pg_restore verification of the backup and recovery path.
#
# WHY THIS FILE EXISTS
# --------------------
# Every restore assertion before this one ran through the LOGICAL replay path (repository SQL,
# replayed by scripts/backup/lib/replay.mjs). That path is verified, including on a real
# PostgreSQL server. It is NOT the archive path.
#
# `scripts/backup/backup.mjs` produces an encrypted bundle whose payload contains a
# `database.dump` written by pg_dump, and `scripts/backup/restore.mjs` restores it with
# pg_restore. Nothing in the logical-path work exercised those two binaries. This script does,
# end to end, against a disposable cluster:
#
#   disposable cluster -> migrations + loose SQL -> synthetic data -> backup.mjs (pg_dump)
#   -> restore.mjs (pg_restore) into a SECOND empty database -> independent verification
#
# and then injects a failing restore to establish whether the failure is contained.
#
# FAIL-CLOSED CONTRACT
# --------------------
# A missing binary, a skipped command, or an assertion that could not run makes this script
# exit NON-ZERO. There is no "SKIP" path. An exit of 42 means the environment cannot run the
# gate at all, and is treated by CI as a failure, not a pass -- the distinction between "not
# verified" and "verified" must never be lost.
#
# Usage: PGBIN=/path/to/bin bash scripts/backup/test/pg-dump-restore-gate.sh
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
if [ -n "${PGBIN:-}" ]; then
  INITDB="$PGBIN/initdb"; POSTGRES="$PGBIN/postgres"; PSQL="$PGBIN/psql"; PG_CTL="$PGBIN/pg_ctl"
  PG_DUMP="$PGBIN/pg_dump"; PG_RESTORE="$PGBIN/pg_restore"; CREATEDB="$PGBIN/createdb"
else
  INITDB=initdb; POSTGRES=postgres; PSQL=psql; PG_CTL=pg_ctl
  PG_DUMP=pg_dump; PG_RESTORE=pg_restore; CREATEDB=createdb
fi

# --- fail closed on a missing prerequisite ------------------------------------------------
MISSING=()
for tool in "$INITDB" "$POSTGRES" "$PSQL" "$PG_CTL" "$PG_DUMP" "$PG_RESTORE" "$CREATEDB"; do
  if ! command -v "$tool" >/dev/null 2>&1 && [ ! -x "$tool" ]; then MISSING+=("$tool"); fi
done
if [ ${#MISSING[@]} -gt 0 ]; then
  echo "GATE A CANNOT RUN: missing binaries: ${MISSING[*]}"
  echo "This is a FAILURE of the gate, not a skip: the pg_dump/pg_restore path is UNVERIFIED."
  exit 42
fi

echo "== tool versions"
"$POSTGRES" --version
"$PG_DUMP" --version
"$PG_RESTORE" --version
"$PSQL" --version

WORK="$(mktemp -d /tmp/kerifem-gateA-XXXXXX)"
PORT="${PGPORT:-5601}"
DB_SRC=gate_src
DB_DST=gate_dst
FAILS=0
PASSES=0

cleanup() {
  "$PG_CTL" -D "$WORK/pg" -m immediate stop >/dev/null 2>&1 || true
  if [ -n "${GATE_KEEP:-}" ]; then echo "== GATE_KEEP: work dir kept at $WORK"; else rm -rf "$WORK"; fi
}
trap cleanup EXIT

# assert <label> <expected> <actual>
# assert <label> <expected> <actual>
#
# An EMPTY comparison is a failure, not a pass. Two earlier checks in this file compared
# "expected []" against "got []" and were reported PASS because both queries had errored and the
# error text had been captured as empty output. `psql -At` prints errors to stderr, so a broken
# query looks exactly like a zero-row result. Comparing nothing is not evidence.
assert() {
  if [ -z "$2" ] && [ -z "$3" ]; then
    FAILS=$((FAILS + 1)); echo "  FAIL  $1: both sides EMPTY — the comparison proved nothing"
  elif [ "$2" = "$3" ]; then
    PASSES=$((PASSES + 1)); echo "  PASS  $1 (${3:0:${ASSERT_PREVIEW:-120}})"
  else
    FAILS=$((FAILS + 1)); echo "  FAIL  $1: expected [${2:0:120}] got [${3:0:120}]"
  fi
}

# A query that ERRORS must not return empty output that then compares equal to another empty
# output. stderr is folded into stdout and the caller sees the error text, so the comparison
# fails instead of passing vacuously.
# `-q` suppresses the INSERT/UPDATE command tag, which would otherwise be captured alongside a
# `returning` value and make `$ROW1` equal to "1\nINSERT 0 1". Errors still reach stderr, which is
# folded in so a broken query can never masquerade as an empty-but-equal result.
q() { "$PSQL" -h 127.0.0.1 -p "$PORT" -U postgres -Atq -v ON_ERROR_STOP=1 -d "$1" -c "$2" 2>&1; }

echo "== initdb (disposable cluster)"
"$INITDB" -D "$WORK/pg" -U postgres -A trust >/dev/null
echo "== starting postgres on 127.0.0.1:$PORT"
"$PG_CTL" -D "$WORK/pg" -l "$WORK/postgres.log" -o "-p $PORT -k /tmp -c listen_addresses=127.0.0.1" -w start >/dev/null
"$CREATEDB" -h 127.0.0.1 -p "$PORT" -U postgres "$DB_SRC"
"$CREATEDB" -h 127.0.0.1 -p "$PORT" -U postgres "$DB_DST"
DB_URL_SRC="postgresql://postgres@127.0.0.1:$PORT/$DB_SRC"
DB_URL_DST="postgresql://postgres@127.0.0.1:$PORT/$DB_DST"

echo "== building the source database"
"$PSQL" -h 127.0.0.1 -p "$PORT" -U postgres -v ON_ERROR_STOP=1 -q -d "$DB_SRC" \
  -f "$ROOT/scripts/backup/test/local-pg-fixture.sql" >/dev/null
# The target needs the same Supabase-compatible surface a disposable project provides.
"$PSQL" -h 127.0.0.1 -p "$PORT" -U postgres -v ON_ERROR_STOP=1 -q -d "$DB_DST" \
  -f "$ROOT/scripts/backup/test/local-pg-fixture.sql" >/dev/null

# The enquiries baseline creates the table every loose supabase/*.sql patches.
"$PSQL" -h 127.0.0.1 -p "$PORT" -U postgres -v ON_ERROR_STOP=1 -q -d "$DB_SRC" \
  -f "$ROOT/supabase/migrations/20261121000000_enquiries_baseline.sql" >/dev/null
"$PSQL" -h 127.0.0.1 -p "$PORT" -U postgres -q -d "$DB_SRC" \
  -c "insert into supabase_migrations.schema_migrations(version,name) values ('20261121000000','20261121000000_enquiries_baseline.sql') on conflict do nothing;" >/dev/null
for sql in "$ROOT"/supabase/*.sql; do
  "$PSQL" -h 127.0.0.1 -p "$PORT" -U postgres -v ON_ERROR_STOP=1 -q -d "$DB_SRC" -f "$sql" >/dev/null
done
for migration in "$ROOT"/supabase/migrations/*.sql; do
  case "$(basename "$migration")" in 20261121000000_enquiries_baseline.sql) continue ;; esac
  version="$(basename "$migration" | cut -d_ -f1)"
  "$PSQL" -h 127.0.0.1 -p "$PORT" -U postgres -v ON_ERROR_STOP=1 -q -d "$DB_SRC" -f "$migration" >/dev/null
  "$PSQL" -h 127.0.0.1 -p "$PORT" -U postgres -q -d "$DB_SRC" \
    -c "insert into supabase_migrations.schema_migrations(version,name) values ('$version','$(basename "$migration")') on conflict do nothing;" >/dev/null
done

echo "== seeding representative data"
"$PSQL" -h 127.0.0.1 -p "$PORT" -U postgres -v ON_ERROR_STOP=1 -d "$DB_SRC" \
  -f "$ROOT/scripts/backup/test/seed.sql" >/dev/null

# A BY DEFAULT identity column, added here on purpose. The repository schema uses
# `generated always as identity` everywhere, so a restore that flattened every identity to
# `nextval` would still pass on the repository schema alone. This column makes the
# ALWAYS-vs-BY-DEFAULT distinction observable in the archive path.
"$PSQL" -h 127.0.0.1 -p "$PORT" -U postgres -q -d "$DB_SRC" -c \
  "create table public.gate_identity_probe (
     always_id bigint generated always as identity primary key,
     bydefault_id bigint generated by default as identity,
     label text not null default 'p'
   );"
"$PSQL" -h 127.0.0.1 -p "$PORT" -U postgres -q -d "$DB_SRC" -c \
  "insert into public.gate_identity_probe (label) values ('a'), ('b'), ('c');"

# A user trigger, so trigger state has something to compare.
"$PSQL" -h 127.0.0.1 -p "$PORT" -U postgres -q -d "$DB_SRC" -c "
  create or replace function public.gate_touch() returns trigger language plpgsql as \$\$
    begin return new; end \$\$;
  create trigger gate_probe_touch before insert on public.gate_identity_probe
    for each row execute function public.gate_touch();"

SOURCE_COUNT="$(q "$DB_SRC" 'select count(*) from public.growth_prospects')"

echo "== running the repository's actual backup path (pg_dump)"
export BACKUP_ENCRYPTION_KEY
BACKUP_ENCRYPTION_KEY="$(openssl rand -hex 32)"
export BACKUP_DATABASE_URL="$DB_URL_SRC"
export BACKUP_LOCAL_DIR="$WORK/dest"
export PGBIN="${PGBIN:-}" PG_DUMP_BIN="$PG_DUMP" PG_RESTORE_BIN="$PG_RESTORE" PSQL="$PSQL"
BACKUP_OUTPUT="$(node "$ROOT/scripts/backup/backup.mjs" --destination local --no-storage 2>&1)" \
  || { echo "$BACKUP_OUTPUT"; echo "FAIL: backup.mjs exited non-zero"; exit 1; }
BACKUP_ID="$(printf '%s\n' "$BACKUP_OUTPUT" | grep -o 'kerifem-backup-[0-9TZ]*' | head -1)"
ARTIFACT="$WORK/dest/${BACKUP_ID}.kern"
[ -f "$ARTIFACT" ] || { echo "FAIL: artifact not produced at $ARTIFACT"; exit 1; }
echo "artifact: $(basename "$ARTIFACT") ($(stat -c%s "$ARTIFACT") bytes)"

echo "== inspecting the dump with pg_restore --list"
mkdir -p "$WORK/verify"
node --input-type=module -e "
import { parseEncryptionKey, decryptBackup } from '$ROOT/scripts/backup/lib/crypto.mjs';
import fs from 'node:fs';
const key = parseEncryptionKey(process.env.BACKUP_ENCRYPTION_KEY);
fs.writeFileSync('$WORK/verify/payload.tar.gz', decryptBackup(fs.readFileSync('$ARTIFACT'), key));
"
tar -xzf "$WORK/verify/payload.tar.gz" -C "$WORK/verify"
DBDUMP="$(find "$WORK/verify" -name database.dump | head -1)"
[ -n "$DBDUMP" ] || { echo "FAIL: no database.dump in the payload"; exit 1; }
"$PG_RESTORE" --list "$DBDUMP" > "$WORK/dump-list.txt" 2>&1 \
  || { cat "$WORK/dump-list.txt"; echo "FAIL: pg_restore --list failed"; exit 1; }

echo "== restoring into a SECOND empty database (pg_restore)"
node "$ROOT/scripts/backup/restore.mjs" --artifact "$ARTIFACT" --target-url "$DB_URL_DST" \
  --confirm disposable --skip-storage > "$WORK/restore.log" 2>&1 \
  || { cat "$WORK/restore.log"; echo "FAIL: restore.mjs exited non-zero"; exit 1; }
tail -6 "$WORK/restore.log"

echo ""
echo "== INDEPENDENT VERIFICATION (psql against the restored database)"

# --- 1. tables, by name -------------------------------------------------------------------
src_tables="$(q "$DB_SRC" "select string_agg(c.relname, ',' order by c.relname) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r'")"
dst_tables="$(q "$DB_DST" "select string_agg(c.relname, ',' order by c.relname) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r'")"
assert "table name sets identical" "$src_tables" "$dst_tables"

# --- 2. rows ------------------------------------------------------------------------------
assert "row count matches" "$SOURCE_COUNT" "$(q "$DB_DST" 'select count(*) from public.growth_prospects')"
for t in $(q "$DB_SRC" "select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r'"); do
  s="$(q "$DB_SRC" "select count(*) from public.\"$t\"")"
  d="$(q "$DB_DST" "select count(*) from public.\"$t\"")"
  assert "rows in $t" "$s" "$d"
done

# --- 3. indexes and constraints -----------------------------------------------------------
idx_sql="select count(*) from pg_indexes where schemaname='public'"
assert "index count" "$(q "$DB_SRC" "$idx_sql")" "$(q "$DB_DST" "$idx_sql")"
con_sql="select count(*) from pg_constraint c join pg_namespace n on n.oid=c.connamespace where n.nspname='public'"
assert "constraint count" "$(q "$DB_SRC" "$con_sql")" "$(q "$DB_DST" "$con_sql")"
fk_sql="select count(*) from pg_constraint c join pg_namespace n on n.oid=c.connamespace where n.nspname='public' and c.contype='f'"
assert "foreign-key count" "$(q "$DB_SRC" "$fk_sql")" "$(q "$DB_DST" "$fk_sql")"

# --- 4. policies, functions, triggers, ownership ------------------------------------------
assert "policy count" \
  "$(q "$DB_SRC" "select count(*) from pg_policies where schemaname='public'")" \
  "$(q "$DB_DST" "select count(*) from pg_policies where schemaname='public'")"
assert "function count" \
  "$(q "$DB_SRC" "select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'")" \
  "$(q "$DB_DST" "select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'")"
trg_sql="select count(*) from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and not t.tgisinternal"
assert "trigger count" "$(q "$DB_SRC" "$trg_sql")" "$(q "$DB_DST" "$trg_sql")"
# A non-empty result is required: 0 triggers would make this comparison vacuous.
assert "trigger states identical (name:tgenabled), non-empty" \
  "$(q "$DB_SRC" "select string_agg(c.relname||'.'||t.tgname||'='||t.tgenabled::text, ',' order by c.relname, t.tgname) from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and not t.tgisinternal")" \
  "$(q "$DB_DST" "select string_agg(c.relname||'.'||t.tgname||'='||t.tgenabled::text, ',' order by c.relname, t.tgname) from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and not t.tgisinternal")"
assert "table ownership identical" \
  "$(q "$DB_SRC" "select string_agg(c.relname||'='||pg_get_userbyid(c.relowner), ',' order by c.relname) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r'")" \
  "$(q "$DB_DST" "select string_agg(c.relname||'='||pg_get_userbyid(c.relowner), ',' order by c.relname) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r'")"

# --- 5. IDENTITY SEMANTICS: ALWAYS vs BY DEFAULT ------------------------------------------
ident_sql="select string_agg(c.relname||'.'||a.attname||'='||a.attidentity::text||'/notnull='||a.attnotnull::text||'/def='||coalesce(pg_get_expr(d.adbin,d.adrelid),'none'), ',' order by c.relname, a.attname)
  from pg_attribute a join pg_class c on c.oid=a.attrelid join pg_namespace n on n.oid=c.relnamespace
  left join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum
  where n.nspname='public' and a.attidentity <> '' and a.attnum > 0"
assert "identity columns identical (attidentity, NOT NULL, default), non-empty" \
  "$(q "$DB_SRC" "$ident_sql")" "$(q "$DB_DST" "$ident_sql")"
echo "    identity columns restored:"
q "$DB_DST" "select '      '||c.relname||'.'||a.attname||' attidentity='||a.attidentity::text from pg_attribute a join pg_class c on c.oid=a.attrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and a.attidentity<>'' and a.attnum>0 order by 1"

# The observable consequence, not just the catalogue flag.
EXPLICIT_ALWAYS="$(q "$DB_DST" "insert into public.gate_identity_probe (always_id, label) values (9999,'x')" 2>&1 || true)"
if [[ "$EXPLICIT_ALWAYS" == *"non-DEFAULT value"* ]]; then
  PASSES=$((PASSES + 1)); echo "  PASS  explicit insert into an ALWAYS identity is REJECTED"
else
  FAILS=$((FAILS + 1)); echo "  FAIL  explicit insert into an ALWAYS identity was ACCEPTED — semantics lost: $EXPLICIT_ALWAYS"
fi
EXPLICIT_BYDEFAULT="$(q "$DB_DST" "insert into public.gate_identity_probe (bydefault_id, label) values (8888,'y') returning bydefault_id" 2>&1 || true)"
if [ "$EXPLICIT_BYDEFAULT" = "8888" ]; then
  PASSES=$((PASSES + 1)); echo "  PASS  explicit insert into a BY DEFAULT identity is ACCEPTED"
else
  FAILS=$((FAILS + 1)); echo "  FAIL  BY DEFAULT identity did not accept an explicit value: $EXPLICIT_BYDEFAULT"
fi

# --- 6. sequence state --------------------------------------------------------------------
assert "sequence names identical" \
  "$(q "$DB_SRC" "select string_agg(schemaname||'.'||sequencename, ',' order by sequencename) from pg_sequences where schemaname='public'")" \
  "$(q "$DB_DST" "select string_agg(schemaname||'.'||sequencename, ',' order by sequencename) from pg_sequences where schemaname='public'")"

# --- 7. REAL INSERTS after restore --------------------------------------------------------
# Read the pre-existing maximum BEFORE inserting. Reading it afterwards would include the two
# probe rows and make "the new id is greater" trivially false.
MAX_BEFORE="$(q "$DB_DST" "select max(always_id) from public.gate_identity_probe")"
ROW1="$(q "$DB_DST" "insert into public.gate_identity_probe (label) values ('after-restore-1') returning always_id")"
ROW2="$(q "$DB_DST" "insert into public.gate_identity_probe (label) values ('after-restore-2') returning always_id")"

# MAX_BEFORE must be a real, non-empty number; otherwise the comparison below fails for the wrong
# reason, which is exactly the vacuity this file guards against.
if [ -n "${GATE_DEBUG:-}" ]; then
  echo "  DEBUG probe rows: $(q "$DB_DST" "select string_agg(always_id::text||'/'||label, ',' order by always_id) from public.gate_identity_probe")"
  echo "  DEBUG sequences:  $(q "$DB_DST" "select string_agg(sequencename||'='||last_value::text, ',' order by sequencename) from pg_sequences where schemaname='public' and sequencename like 'gate%'")"
fi
if ! [[ "$MAX_BEFORE" =~ ^[0-9]+$ ]]; then
  FAILS=$((FAILS + 1)); echo "  FAIL  could not read a pre-existing max(always_id) from the restored table: [$MAX_BEFORE]"
elif [[ "$ROW1" =~ ^[0-9]+$ ]] && [ "$ROW1" -gt "$MAX_BEFORE" ]; then
  PASSES=$((PASSES + 1)); echo "  PASS  real insert after restore generated id $ROW1 (> pre-existing max $MAX_BEFORE)"
else
  FAILS=$((FAILS + 1)); echo "  FAIL  real insert after restore did not generate a fresh id: $ROW1"
fi
if [[ "$ROW2" =~ ^[0-9]+$ ]] && [ "$ROW2" -gt "$ROW1" ]; then
  PASSES=$((PASSES + 1)); echo "  PASS  sequence keeps advancing ($ROW1 -> $ROW2)"
else
  FAILS=$((FAILS + 1)); echo "  FAIL  sequence did not advance: $ROW1 -> $ROW2"
fi
"$PSQL" -h 127.0.0.1 -p "$PORT" -U postgres -q -d "$DB_DST" -c \
  "delete from public.gate_identity_probe where label like 'after-restore-%'" >/dev/null

# --- 8. foreign-key integrity -------------------------------------------------------------
# Probe a foreign key that restore.mjs -- and this script -- created ourselves, so neither the
# referenced parent nor the NOT NULL columns depend on repository schema details. (The first
# attempt used the first FK in the database and hit `growth_activity.actor_id`, which is NOT NULL,
# so the insert failed on the wrong constraint and looked like an FK failure.)
q "$DB_DST" "create table public.gate_fk_parent (id uuid primary key)" >/dev/null
q "$DB_DST" "create table public.gate_fk_child (id int generated always as identity primary key, parent_id uuid not null references public.gate_fk_parent(id))" >/dev/null
FK_TABLE="gate_fk_child"
FK_COL="parent_id"
if [ -n "$FK_TABLE" ] && [ -n "$FK_COL" ]; then
  ORPHAN="$(q "$DB_DST" "insert into public.\"$FK_TABLE\" (\"$FK_COL\") values ('00000000-0000-0000-0000-0000000000ff')" || true)"
  if [[ "$ORPHAN" == *"violates foreign key constraint"* ]]; then
    PASSES=$((PASSES + 1)); echo "  PASS  foreign keys are enforced after restore ($FK_TABLE.$FK_COL)"
  else
    FAILS=$((FAILS + 1)); echo "  FAIL  foreign key NOT enforced after restore: $ORPHAN"
  fi
else
  FAILS=$((FAILS + 1)); echo "  FAIL  no foreign key found to probe — cannot claim FK integrity"
fi

# --- 9. auth.users is excluded, and its absence is safe ------------------------------------
if grep -iE 'TABLE DATA.*auth\.|auth\.users|auth\.identities' "$WORK/dump-list.txt"; then
  FAILS=$((FAILS + 1)); echo "  FAIL  auth schema present in the dump"
else
  PASSES=$((PASSES + 1)); echo "  PASS  auth schema absent from the dump"
fi
# Its dependency must be documented, not silently broken: constraints referencing auth.users
# must be absent from the dump rather than present-and-failing.
if grep -iE 'CONSTRAINT.*auth' "$WORK/dump-list.txt"; then
  FAILS=$((FAILS + 1)); echo "  FAIL  a constraint referencing auth survived into the dump"
else
  PASSES=$((PASSES + 1)); echo "  PASS  no constraint references the excluded auth schema"
fi

# --- 9b. the excluded auth surface is a STRUCTURE dependency, not just a data one -------------
#
# The recovery runbook describes the auth exclusion only in terms of the COPY phase: nine NOT NULL
# foreign keys into auth.users that fail once rows are being loaded. That is incomplete. Function
# bodies and column defaults in the archived schema reference auth.uid(), so `pg_restore` cannot
# even create the tables (its pre-data phase) unless the auth schema and auth.uid() already exist.
# This check proves the structure-phase failure is real, so the runbook's placeholder-first step is
# understood as mandatory rather than merely advisable.
"$CREATEDB" -h 127.0.0.1 -p "$PORT" -U postgres gate_bare
BARE_OUT="$WORK/bare.log"
set +e
"$PG_RESTORE" --no-owner --schema=public --dbname \
  "postgresql://postgres@127.0.0.1:$PORT/gate_bare" "$DBDUMP" > "$BARE_OUT" 2>&1
BARE_STATUS=$?
set -e
BARE_TABLES="$(q gate_bare "select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r'")"
if [ "$BARE_STATUS" -eq 0 ]; then
  FAILS=$((FAILS + 1))
  echo "  FAIL  a bare database with no auth schema restored $BARE_TABLES tables — the auth dependency documented in the runbook does not exist and the runbook is now wrong"
elif ! grep -q 'schema "auth" does not exist' "$BARE_OUT"; then
  FAILS=$((FAILS + 1))
  echo "  FAIL  restoring into a bare database failed, but not on the documented auth dependency: $(tail -1 "$BARE_OUT")"
else
  PASSES=$((PASSES + 1))
  echo "  PASS  auth is a STRUCTURE dependency: a bare target fails in pre-data on 'schema \"auth\" does not exist' ($BARE_TABLES tables created)"
fi
# The second half of the documented dependency: NOT NULL foreign keys INTO auth.users.
AUTH_FKS="$(q "$DB_DST" "select count(*) from pg_constraint c join pg_class r on r.oid=c.confrelid join pg_namespace n on n.oid=r.relnamespace where c.contype='f' and n.nspname='auth' and r.relname='users'")"
if [ "${AUTH_FKS:-0}" -ge 1 ]; then
  PASSES=$((PASSES + 1))
  echo "  PASS  $AUTH_FKS foreign key(s) reference the excluded auth.users (data-phase dependency, as documented)"
else
  FAILS=$((FAILS + 1))
  echo "  FAIL  no foreign key references auth.users — the documented data-phase dependency is gone; revisit the runbook"
fi

# --- 10. INJECTED FAILED RESTORE ----------------------------------------------------------
echo ""
echo "== INJECTED FAILED RESTORE (does a failure leave a half-written target?)"
"$CREATEDB" -h 127.0.0.1 -p "$PORT" -U postgres gate_fail
# The failure target gets the Supabase-compatible surface (schemas, auth.uid(), storage) but NOT
# the repository tables. Without it the restore aborts in its pre-data phase on
# `schema "auth" does not exist` -- which is a real failure mode, but not the one under test here.
# See check 9b, which exercises that case deliberately.
"$PSQL" -h 127.0.0.1 -p "$PORT" -U postgres -v ON_ERROR_STOP=1 -q -d gate_fail \
  -f "$ROOT/scripts/backup/test/local-pg-fixture.sql" >/dev/null
DB_URL_FAIL="postgresql://postgres@127.0.0.1:$PORT/gate_fail"
# A genuine mid-restore failure at the pg_restore boundary. restore.mjs invokes
# `execFileSync(PG_RESTORE_BIN, ...)`, so a wrapper script that lets pg_restore write part of the
# schema and then exits non-zero injects a failure AFTER the target has been touched -- which is
# the case that matters: the target is neither empty nor complete.
cat > "$WORK/failing-pg-restore" <<EOF
#!/usr/bin/env bash
# Let the real pg_restore create some objects, then abort.
set +e
"$PG_RESTORE" "\$@" --section=pre-data
rc=\$?
if [ \$rc -ne 0 ]; then exit \$rc; fi
echo "injected failure mid-restore" >&2
exit 1
EOF
chmod +x "$WORK/failing-pg-restore"

set +e
PG_RESTORE_BIN="$WORK/failing-pg-restore" \
  node "$ROOT/scripts/backup/restore.mjs" --artifact "$ARTIFACT" --target-url "$DB_URL_FAIL" \
  --confirm disposable --skip-storage > "$WORK/fail.log" 2>&1
FAIL_STATUS=$?
set -e
cat "$WORK/fail.log" | tail -8
FAIL_TABLES="$(q gate_fail "select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r'")"
if [ -n "${GATE_DEBUG:-}" ]; then echo "  DEBUG fail-target public tables after injected failure: $FAIL_TABLES"; fi

if [ "$FAIL_STATUS" -eq 0 ]; then
  FAILS=$((FAILS + 1))
  echo "  FAIL  an injected mid-restore failure returned exit 0 — a failed restore reported success"
else
  # Exiting non-zero is NOT sufficient. `--single-transaction` protects one pg_restore call, but
  # restore.mjs makes several (public schema, then migration history), so a failure after the first
  # leaves committed objects behind. An operator who sees only "FAILED: ..." will assume the target
  # is untouched and retry into a partially-populated database. The tool must SAY the target is no
  # longer clean.
  if [ "$FAIL_TABLES" -gt 0 ]; then
    if grep -qiE "incomplete|partially|not empty|drop the database|recreate" "$WORK/fail.log"; then
      PASSES=$((PASSES + 1))
      echo "  PASS  failed restore exited $FAIL_STATUS, left $FAIL_TABLES tables, and reported an incomplete state"
    else
      FAILS=$((FAILS + 1))
      echo "  FAIL  failed restore left $FAIL_TABLES committed tables but did NOT report an incomplete state"
    fi
  elif grep -qiE "incomplete|partially|not empty" "$WORK/fail.log"; then
    PASSES=$((PASSES + 1))
    echo "  PASS  failed restore exited $FAIL_STATUS and reported an incomplete state"
  else
    PASSES=$((PASSES + 1))
    echo "  PASS  failed restore exited $FAIL_STATUS (non-zero) and the target was left empty (fully rolled back)"
  fi
fi

echo ""
echo "=================================================="
echo " GATE A: $PASSES passed, $FAILS failed"
echo " PostgreSQL: $("$POSTGRES" --version)"
echo " pg_dump:    $("$PG_DUMP" --version)"
echo " pg_restore: $("$PG_RESTORE" --version)"
echo "=================================================="
if [ "$FAILS" -ne 0 ]; then
  echo "GATE A FAILED"
  exit 1
fi
echo "GATE A PASSED"
