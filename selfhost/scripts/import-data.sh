#!/usr/bin/env bash
# Load exported data (*.sql, in name order) into the self-hosted database.
# Run once, after apply-migrations.sh, on an empty database.
#
# Usage: selfhost/scripts/import-data.sh /path/to/data-folder
set -euo pipefail
export MSYS_NO_PATHCONV=1

DATA_DIR="${1:?Give the folder that holds the exported .sql files}"
DB_CONTAINER="${DB_CONTAINER:-supabase-db}"

for file in "$DATA_DIR"/*.sql; do
  echo "Importing $(basename "$file")"
  docker exec -i "$DB_CONTAINER" psql -v ON_ERROR_STOP=1 -q -U supabase_admin -d postgres < "$file"
done

docker exec -i "$DB_CONTAINER" psql -U supabase_admin -d postgres -tA <<'SQL'
select 'users: '    || (select count(*) from auth.users)
    || ', shops: '  || (select count(*) from public.partners)
    || ', models: ' || (select count(*) from public.device_models)
    || ', prices: ' || (select count(*) from public.partner_model_prices);
SQL
