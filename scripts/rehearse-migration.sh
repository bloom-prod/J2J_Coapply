#!/bin/bash
# Rehearse the pending migrations on a COPY of production — never on prod itself.
#
#   1. On the server:  docker exec jobless-db-prod pg_dump -U "$JOBLESS_DB_USER" --no-owner "$JOBLESS_DB_NAME" > prod.sql
#   2. Copy prod.sql here, then:  scripts/rehearse-migration.sh prod.sql
#
# Restores the dump into a throwaway local database (bloom_prodcopy), fingerprints
# every pre-existing table (row count + md5 of all rows), runs `drizzle-kit migrate`,
# fingerprints again and fails if any existing data changed. Then start the new
# app against the copy:  DATABASE_URL=postgres://postgres@localhost:5433/bloom_prodcopy npx next dev -p 3001
set -euo pipefail
DUMP=${1:?usage: rehearse-migration.sh <dump.sql>}
HOSTPART=${REHEARSAL_PG:-postgres://postgres@localhost:5433}
DB=${REHEARSAL_DB:-bloom_prodcopy}
URL="$HOSTPART/$DB"
DIR="$(cd "$(dirname "$0")" && pwd)"
TMP=$(mktemp -d)

psql "$HOSTPART/postgres" -v ON_ERROR_STOP=1 -q -c "DROP DATABASE IF EXISTS $DB" -c "CREATE DATABASE $DB"
psql "$URL" -v ON_ERROR_STOP=1 -q -f "$DUMP" > /dev/null
echo "Restored. Applied migrations before: $(psql "$URL" -At -c 'select count(*) from drizzle.__drizzle_migrations')"

snapshot() {
  psql "$URL" -v ON_ERROR_STOP=1 -q -f "$DIR/migration-snapshot.sql" > "$1"
  # An empty fingerprint would compare equal to another empty one: refuse it.
  [ -s "$1" ] || { echo "❌ Fingerprint is empty — nothing was checked." >&2; exit 1; }
}

snapshot "$TMP/before.txt"
if ! DATABASE_URL="$URL" npx drizzle-kit migrate > "$TMP/migrate.log" 2>&1; then
  cat "$TMP/migrate.log" >&2
  echo "❌ Migration FAILED — do NOT deploy." >&2
  exit 1
fi
snapshot "$TMP/after.txt"

APPLIED=$(psql "$URL" -At -c 'select count(*) from drizzle.__drizzle_migrations')
EXPECTED=$(node -p "require('$DIR/../db/migrations/meta/_journal.json').entries.length")
echo "Applied migrations after:  $APPLIED (expected $EXPECTED)"
if [ "$APPLIED" != "$EXPECTED" ]; then
  echo "❌ Not every migration was applied — do NOT deploy." >&2
  exit 1
fi

if diff "$TMP/before.txt" "$TMP/after.txt"; then
  echo "✅ All pre-existing data identical after migrating ($(wc -l < "$TMP/before.txt" | tr -d ' ') tables fingerprinted)."
  cat "$TMP/after.txt"
else
  echo "❌ Existing data changed during migration — do NOT deploy." >&2
  exit 1
fi
DATABASE_URL="$URL" npx drizzle-kit check
