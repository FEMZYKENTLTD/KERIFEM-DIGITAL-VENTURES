#!/usr/bin/env bash
# Local disposable-cluster integration test for the KERIFEM backup pipeline.
# Covers: real migrations on a disposable PostgreSQL, encrypted backup → upload
# (local adapter) → read-back verification → restore into a SECOND empty
# database → schema/row/RLS verification. All data is synthetic.
#
# Requires: PGBIN (path to pg binaries) or initdb/postgres/pg_dump/psql/pg_restore on PATH.
# Usage:  PGBIN=.arena-venv/lib/python3.11/site-packages/pgserver/pginstall/bin \
#         bash scripts/backup/test/local-pg-integration.sh
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
FIXTURE="$ROOT/scripts/backup/test/local-pg-fixture.sql"
SEED="$ROOT/scripts/backup/test/seed.sql"

if [ -n "${PGBIN:-}" ]; then
  INITDB="$PGBIN/initdb"; POSTGRES="$PGBIN/postgres"; PSQL="$PGBIN/psql"; PG_CTL="$PGBIN/pg_ctl"
  PG_DUMP="$PGBIN/pg_dump"; PG_RESTORE="$PGBIN/pg_restore"; CREATEDB="$PGBIN/createdb"
else
  INITDB=initdb; POSTGRES=postgres; PSQL=psql; PG_CTL=pg_ctl; PG_DUMP=pg_dump; PG_RESTORE=pg_restore; CREATEDB=createdb
fi

for tool in "$INITDB" "$POSTGRES" "$PSQL" "$PG_CTL" "$PG_DUMP" "$PG_RESTORE" "$CREATEDB"; do
  command -v "$tool" >/dev/null 2>&1 || [ -x "$tool" ] || { echo "SKIP: $tool not found (set PGBIN)"; exit 42; }
done

WORK="$(mktemp -d /tmp/kerifem-pgtest-XXXXXX)"
PORT="${PGPORT:-5599}"
DB_SRC=growthos_src
DB_DST=growthos_dst
export PGHOST=127.0.0.1 PGPORT=$PORT PGUSER=postgres PGCONNECT_TIMEOUT=5
DB_URL_SRC="postgresql://postgres@127.0.0.1:$PORT/$DB_SRC"
DB_URL_DST="postgresql://postgres@127.0.0.1:$PORT/$DB_DST"

cleanup() {
  "$PG_CTL" -D "$WORK/pg" -m fast stop >/dev/null 2>&1 || true
  if [ "${KEEP_TMP:-0}" != "1" ]; then rm -rf "$WORK"; else echo "kept: $WORK"; fi
}
trap cleanup EXIT

echo "== initdb (disposable cluster at $WORK)"
"$INITDB" -D "$WORK/pg" -U postgres --auth=trust --no-locale -E UTF8 >/dev/null
"$POSTGRES" --version

echo "== starting postgres on 127.0.0.1:$PORT"
"$PG_CTL" -D "$WORK/pg" -l "$WORK/postgres.log" -o "-p $PORT -k /tmp -c listen_addresses=127.0.0.1" -w start >/dev/null

echo "== applying fixture + real repo migrations"
"$CREATEDB" -h 127.0.0.1 -p "$PORT" -U postgres "$DB_SRC"
"$CREATEDB" -h 127.0.0.1 -p "$PORT" -U postgres "$DB_DST"
# The disposable TARGET gets the same Supabase-compatible surface (auth schema,
# roles, storage mock) — a disposable Supabase project provides these natively.
"$PSQL" -h 127.0.0.1 -p "$PORT" -U postgres -v ON_ERROR_STOP=1 -q -d "$DB_DST" -f "$FIXTURE" >/dev/null
"$PSQL" -h 127.0.0.1 -p "$PORT" -U postgres -v ON_ERROR_STOP=1 -q -d "$DB_SRC" -f "$FIXTURE" >/dev/null
echo "== applying production SQL bootstrap (supabase/*.sql)"
# ORDER MATTERS, and it used to be wrong.
#
# The four loose files under supabase/ all ALTER or GRANT ON `public.enquiries`, which the
# baseline migration creates (20261121000000_enquiries_baseline). Applying them BEFORE the
# migrations therefore failed on the first one with `relation "public.enquiries" does not exist`
# and `set -e` aborted the whole drill -- which is why this suite had never actually reached
# pg_dump. They are production-only patches to an EXISTING enquiries installation, so they belong
# after the migration that creates it, exactly as production would have applied them.
#
# The enquiries baseline goes first and on its own, because it is a real migration and every one
# of those loose files depends on the table it creates.
"$PSQL" -h 127.0.0.1 -p "$PORT" -U postgres -v ON_ERROR_STOP=1 -q -d "$DB_SRC" \
  -f "$ROOT/supabase/migrations/20261121000000_enquiries_baseline.sql" >/dev/null
"$PSQL" -h 127.0.0.1 -p "$PORT" -U postgres -q -d "$DB_SRC" \
  -c "insert into supabase_migrations.schema_migrations(version, name) values ('20261121000000', '20261121000000_enquiries_baseline.sql') on conflict do nothing;" >/dev/null
for sql in "$ROOT"/supabase/*.sql; do
  "$PSQL" -h 127.0.0.1 -p "$PORT" -U postgres -v ON_ERROR_STOP=1 -q -d "$DB_SRC" -f "$sql" >/dev/null
done
for migration in "$ROOT"/supabase/migrations/*.sql; do
  case "$(basename "$migration")" in
    20261121000000_enquiries_baseline.sql) continue ;; # already applied above
  esac
  version="$(basename "$migration" | cut -d_ -f1)"
  "$PSQL" -h 127.0.0.1 -p "$PORT" -U postgres -v ON_ERROR_STOP=1 -q -d "$DB_SRC" -f "$migration" >/dev/null
  "$PSQL" -h 127.0.0.1 -p "$PORT" -U postgres -q -d "$DB_SRC" \
    -c "insert into supabase_migrations.schema_migrations(version, name) values ('$version', '$(basename "$migration")') on conflict do nothing;" >/dev/null
done

if [ "${GROWTHOS_DB_DRILL:-0}" = 1 ]; then
  echo "== reapply document identity migration on disposable schema"
  "$PSQL" -v ON_ERROR_STOP=1 -q -d "$DB_SRC" -f "$ROOT/supabase/migrations/20261201000006_document_event_identity.sql"
fi

echo "== seeding synthetic data with tricky values"
"$PSQL" -h 127.0.0.1 -p "$PORT" -U postgres -v ON_ERROR_STOP=1 -d "$DB_SRC" -f "$SEED" >/dev/null
if [ "${GROWTHOS_DB_DRILL:-0}" = 1 ]; then
  echo "== isolated database-backed GrowthOS lifecycle and RLS"
  "$PSQL" -v ON_ERROR_STOP=1 -d "$DB_SRC" -f "$ROOT/scripts/growthos/postgres-lifecycle-check.sql"
  "$PSQL" -v ON_ERROR_STOP=1 -d "$DB_SRC" -f "$ROOT/scripts/growthos/document-identity-check.sql"
  "$PSQL" -v ON_ERROR_STOP=1 -d "$DB_SRC" -f "$ROOT/scripts/growthos/audit-integrity-check.sql"
  "$PSQL" -v ON_ERROR_STOP=1 -d "$DB_SRC" -f "$ROOT/scripts/growthos/anon-privilege-check.sql"
  "$PSQL" -v ON_ERROR_STOP=1 -d "$DB_SRC" -f "$ROOT/scripts/growthos/analytics-purge-check.sql"
fi
SOURCE_COUNT=$("$PSQL" -h 127.0.0.1 -p "$PORT" -U postgres -At -d "$DB_SRC" -c 'select count(*) from public.growth_prospects;')
echo "seeded growth_prospects: $SOURCE_COUNT rows"

if [ "${STORAGE_DRILL:-0}" = 1 ]; then
  # This test must never contact an external Storage service.
  for url in "${BACKUP_STORAGE_BASE_URL:-}" "${TEST_STORAGE_TARGET_URL:-}"; do
    [[ "$url" =~ ^http://127\.0\.0\.1:[0-9]+$ ]] || { echo "unsafe mock storage URL"; exit 1; }
  done
  export BACKUP_STORAGE_SERVICE_KEY=synthetic-test-key
  "$PSQL" -v ON_ERROR_STOP=1 -q -d "$DB_SRC" -c "select set_config('app.uid', 'c4bc43b2-d5bd-448e-bac8-02f87df9dcc8', false); insert into public.growth_documents (entity_type,entity_id,file_name,content_type,size_bytes,storage_path) select 'prospect',id,'brief.txt','text/plain',21,'synthetic/brief.txt' from public.growth_prospects order by id limit 1;"
  echo "== synthetic document reference seeded"
fi

echo "== running encrypted backup (local destination)"
BACKUP_KEY="$(openssl rand -hex 32)"
export BACKUP_ENCRYPTION_KEY="$BACKUP_KEY"
export BACKUP_DATABASE_URL="$DB_URL_SRC"
export BACKUP_LOCAL_DIR="$WORK/dest"
export PGBIN PSQL_BIN="$PSQL" PG_DUMP_BIN="$PG_DUMP" PG_RESTORE_BIN="$PG_RESTORE" PSQL="$PSQL"
BACKUP_FLAGS=(--destination local)
if [ "${STORAGE_DRILL:-0}" != 1 ]; then BACKUP_FLAGS+=(--no-storage); fi
BACKUP_OUTPUT="$(node "$ROOT/scripts/backup/backup.mjs" "${BACKUP_FLAGS[@]}" 2>&1)" || { echo "$BACKUP_OUTPUT"; echo "BACKUP FAILED"; exit 1; }
echo "$BACKUP_OUTPUT" | tail -25
BACKUP_ID="$(printf '%s\n' "$BACKUP_OUTPUT" | grep -o 'kerifem-backup-[0-9TZ]*' | head -1)"
ARTIFACT="$WORK/dest/${BACKUP_ID}.kern"
test -f "$ARTIFACT" || { echo "artifact not found: $ARTIFACT"; exit 1; }
echo "artifact: $ARTIFACT ($(stat -c%s "$ARTIFACT") bytes)"

echo "== verifying dump excludes the auth schema (decrypt + pg_restore --list)"
DUMP_LIST="$WORK/dump-list.txt"
VERIFY_DIR="$WORK/verify"
mkdir -p "$VERIFY_DIR"
node --input-type=module -e "
import { parseEncryptionKey, decryptBackup } from '$ROOT/scripts/backup/lib/crypto.mjs';
import fs from 'node:fs';
const key = parseEncryptionKey(process.env.BACKUP_ENCRYPTION_KEY);
const out = decryptBackup(fs.readFileSync('$ARTIFACT'), key);
fs.writeFileSync('$VERIFY_DIR/payload.tar.gz', out);
console.log('decrypted', out.length, 'bytes');
"
tar -xzf "$VERIFY_DIR/payload.tar.gz" -C "$VERIFY_DIR"
DBDUMP="$(find "$VERIFY_DIR" -name database.dump | head -1)"
"$PG_RESTORE" --list "$DBDUMP" > "$DUMP_LIST" 2>&1 || { cat "$DUMP_LIST"; echo "pg_restore --list failed"; exit 1; }
if grep -iE 'TABLE DATA.*auth\.|auth\.users|auth\.identities' "$DUMP_LIST"; then
  echo "AUTH SCHEMA OBJECT/DATA PRESENT IN DUMP — FAIL"; exit 1
else
  echo "auth schema not present in dump objects — ok"
fi
if grep -q 'growth_prospects' "$DUMP_LIST"; then echo "app tables present in dump — ok"; else echo "app tables MISSING from dump — FAIL"; exit 1; fi

echo "== restoring into SECOND empty database (disposable)"
RESTORE_FLAGS=(--artifact "$ARTIFACT" --target-url "$DB_URL_DST" --confirm disposable)
if [ "${STORAGE_DRILL:-0}" = 1 ]; then
  export BACKUP_STORAGE_BASE_URL="$TEST_STORAGE_TARGET_URL"
else
  RESTORE_FLAGS+=(--skip-storage)
fi
if [ "${STORAGE_FAILURE_DRILL:-0}" = 1 ]; then
  [ "${STORAGE_DRILL:-0}" = 1 ] || { echo "failure drill requires mock storage"; exit 1; }
  BEFORE_SHA=$(sha256sum "$ARTIFACT" | cut -d' ' -f1)
  set +e
  failed_output="$(node "$ROOT/scripts/backup/restore.mjs" "${RESTORE_FLAGS[@]}" 2>&1)"
  failed_status=$?
  set -e
  [ "$failed_status" -ne 0 ] || { echo "unexpected storage failure success"; exit 1; }
  [[ "$failed_output" == *"database restored via pg_restore"* ]] || { echo "database did not reach expected stage"; exit 1; }
  [[ "$failed_output" == *"STORAGE RESTORE FAILED"* ]] || { echo "missing storage failure indication"; exit 1; }
  [ "$(sha256sum "$ARTIFACT" | cut -d' ' -f1)" = "$BEFORE_SHA" ] || { echo "backup changed after failure"; exit 1; }
  [ "$("$PSQL" -At -d "$DB_DST" -c 'select count(*) from public.growth_prospects')" = "$SOURCE_COUNT" ] || { echo "expected database partial state absent"; exit 1; }
  echo "PASS: failed Storage returned nonzero after DB restoration; backup unchanged; partial target remains"
  # Retry is explicitly destructive to this disposable target only.
  RESTORE_FLAGS+=(--wipe-target)
fi
restore_output="$(node "$ROOT/scripts/backup/restore.mjs" "${RESTORE_FLAGS[@]}" 2>&1)" || { echo "$restore_output"; echo "RESTORE FAILED"; exit 1; }
echo "$restore_output"

if [ "${STORAGE_DRILL:-0}" = 1 ]; then
  DOC_REF=$("$PSQL" -At -d "$DB_DST" -c "select storage_path from public.growth_documents where file_name='brief.txt';")
  [ "$DOC_REF" = 'synthetic/brief.txt' ] || { echo "DOCUMENT REFERENCE MISMATCH"; exit 1; }
  echo "restored document path: $DOC_REF"
fi

echo "== independent schema verification (not trusting restore.mjs's own report)"
# restore.mjs prints "tables: source=34 target=34". That is the tool grading its own
# homework. These counts come from psql against the restored database and are compared
# to numbers queried from the SOURCE database, so a restore that dropped or duplicated
# objects fails here even if restore.mjs reports success.
indep() {
  "$PSQL" -h 127.0.0.1 -p "$PORT" -U postgres -At -d "$1" -c "$2"
}
for probe in "tables|select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r'" \
             "policies|select count(*) from pg_policies where schemaname='public'" \
             "indexes|select count(*) from pg_indexes where schemaname='public'" \
             "functions|select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'"; do
  label="${probe%%|*}"; sql="${probe#*|}"
  src="$(indep "$DB_SRC" "$sql")"; dst="$(indep "$DB_DST" "$sql")"
  [ "$src" = "$dst" ] && [ "$src" != "" ] || { echo "INDEPENDENT SCHEMA MISMATCH ($label): src=$src dst=$dst"; exit 1; }
  echo "  $label: $src restored = $src source"
done

# Every public table present in the source must exist in the target by name, not just
# by count -- a count alone would pass a restore that swapped one table for another.
missing="$("$PSQL" -h 127.0.0.1 -p "$PORT" -U postgres -At -d "$DB_DST" -c "
  select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace
   where n.nspname='public' and c.relkind='r'
     and c.relname not in (
       select c2.relname from pg_class c2 join pg_namespace n2 on n2.oid=c2.relnamespace
        where n2.nspname='public' and c2.relkind='r')")"
src_tables="$("$PSQL" -h 127.0.0.1 -p "$PORT" -U postgres -At -d "$DB_SRC" -c \
  "select string_agg(c.relname, ',' order by c.relname) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r'")"
dst_tables="$("$PSQL" -h 127.0.0.1 -p "$PORT" -U postgres -At -d "$DB_DST" -c \
  "select string_agg(c.relname, ',' order by c.relname) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r'")"
[ "$src_tables" = "$dst_tables" ] || { echo "TABLE NAME SET MISMATCH"; echo "src: $src_tables"; echo "dst: $dst_tables"; exit 1; }
echo "  table name sets identical"

echo "== row-count verification"
TARGET_COUNT=$("$PSQL" -h 127.0.0.1 -p "$PORT" -U postgres -At -d "$DB_DST" -c 'select count(*) from public.growth_prospects;')
[ "$SOURCE_COUNT" = "$TARGET_COUNT" ] || { echo "ROW COUNT MISMATCH: src=$SOURCE_COUNT dst=$TARGET_COUNT"; exit 1; }
echo "row counts match: $SOURCE_COUNT"

echo "== tricky-value round-trip check"
"$PSQL" -h 127.0.0.1 -p "$PORT" -U postgres -At -d "$DB_DST" -c "select notes from public.growth_prospects where name like 'Unicode Test%';" | grep -q '₦2,500,000' || { echo "unicode value lost"; exit 1; }
"$PSQL" -h 127.0.0.1 -p "$PORT" -U postgres -At -d "$DB_DST" -c "select notes from public.growth_prospects where name like 'Acme%';" | grep -q 'quotes' || { echo "multiline notes lost"; exit 1; }
echo "tricky values intact"

echo "== RLS verification on restored database (as authenticated, non-owner)"
NON_OWNER="11111111-1111-4111-8111-111111111111"
RLS_COUNT=$("$PSQL" -h 127.0.0.1 -p "$PORT" -U postgres -At -d "$DB_DST" \
  -c "set role authenticated" -c "set app.uid = '$NON_OWNER'" -c "select count(*) from public.growth_prospects;" | tail -n 1)
[ "$RLS_COUNT" = "0" ] || { echo "RLS FAILED: non-owner sees $RLS_COUNT rows"; exit 1; }
echo "non-owner (authenticated role) sees 0 rows — RLS enforced"

OWNER_COUNT=$("$PSQL" -h 127.0.0.1 -p "$PORT" -U postgres -At -d "$DB_DST" \
  -c "set role authenticated" -c "set app.uid = 'c4bc43b2-d5bd-448e-bac8-02f87df9dcc8'" -c "select count(*) from public.growth_prospects;" | tail -n 1)
[ "$OWNER_COUNT" = "$SOURCE_COUNT" ] || { echo "OWNER PATH FAILED: owner sees $OWNER_COUNT (want $SOURCE_COUNT)"; exit 1; }
echo "owner sees $OWNER_COUNT rows"

echo "== RLS verification: anon role must see nothing"
ANON_COUNT=$("$PSQL" -h 127.0.0.1 -p "$PORT" -U postgres -At -d "$DB_DST" \
  -c "set role anon" -c "select count(*) from public.growth_prospects;" 2>&1 | tail -n 1 || true)
if [ "$ANON_COUNT" = "0" ]; then
  echo "anon sees 0 rows — ok"
elif [[ "$ANON_COUNT" == *"permission denied for table growth_prospects"* ]]; then
  echo "anon permission denied — ok"
else
  echo "ANON CHECK FAILED: $ANON_COUNT"; exit 1
fi

echo ""
echo "=================================================="
echo " LOCAL INTEGRATION TEST: ALL STAGES PASSED"
echo " - encrypted backup created + read-back verified"
echo " - restored into a SECOND empty database"
echo " - row counts, tricky values, RLS verified"
echo " NOTE: this is LOCAL verification. It is NOT proof of"
echo " off-site backup or production disaster recovery."
echo "=================================================="
