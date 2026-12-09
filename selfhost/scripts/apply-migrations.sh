#!/usr/bin/env bash
# Apply every file in supabase/migrations (in name order) to the self-hosted database.
# Already-applied files are skipped: they are recorded in supabase_migrations.schema_migrations,
# the same table the Supabase CLI uses, so `supabase db push` keeps working later.
#
# Usage: selfhost/scripts/apply-migrations.sh            (run from anywhere)
set -euo pipefail
export MSYS_NO_PATHCONV=1   # Git Bash on Windows: don't rewrite /paths in docker arguments

REPO_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
DB_CONTAINER="${DB_CONTAINER:-supabase-db}"
psql_admin() { docker exec -i "$DB_CONTAINER" psql -v ON_ERROR_STOP=1 -q -U supabase_admin -d postgres "$@"; }

psql_admin <<'SQL'
set client_min_messages = warning;
create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (
  version text primary key, statements text[], name text
);
SQL

applied=0
for file in "$REPO_DIR"/supabase/migrations/*.sql; do
  base="$(basename "$file" .sql)"
  version="${base%%_*}"
  name="${base#*_}"
  done_already="$(psql_admin -tA -c "select 1 from supabase_migrations.schema_migrations where version = '$version'")"
  if [ "$done_already" = "1" ]; then continue; fi
  echo "Applying $base"
  {
    echo "begin;"
    echo "set local role postgres;"   # objects are owned by postgres, as on Supabase Cloud
    cat "$file"
    echo
    echo "reset role;"
    echo "insert into supabase_migrations.schema_migrations (version, name) values ('$version', '$name');"
    echo "commit;"
  } | psql_admin
  applied=$((applied + 1))
done
echo "Migrations applied: $applied"
