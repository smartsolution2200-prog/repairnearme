#!/usr/bin/env bash
# One-command install of RepairNearMe on this computer (Linux, or Windows with Docker Desktop + Git Bash).
#
#   selfhost/scripts/install.sh [--data /path/to/exported-data]
#
# What it does (safe to run again; finished steps are skipped):
#   1. Gets the official self-hosted Supabase files (pinned version) into $RNM_HOME/supabase
#   2. Creates secrets and settings for repairnearme.dk the first time
#   3. Starts Supabase (database, login, API, realtime, storage, dashboard)
#   4. Applies all database migrations from supabase/migrations
#   5. Imports the exported data (only with --data, only into an empty database)
#   6. Builds and starts the website, and the Cloudflare tunnel when a token is set
set -euo pipefail
export MSYS_NO_PATHCONV=1

REPO_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
RNM_HOME="${RNM_HOME:-$(dirname "$REPO_DIR")}"
SUPA_DIR="$RNM_HOME/supabase"
SUPABASE_REF="${SUPABASE_REF:-efe05ab012adce3b54fc772b7fa957afbaa9cfae}"  # supabase/supabase docker/ tested 2026-12-09
DOMAIN="${DOMAIN:-repairnearme.dk}"
DATA_DIR=""
[ "${1:-}" = "--data" ] && DATA_DIR="${2:?folder missing after --data}"

say() { printf '\n== %s\n' "$*"; }
set_env() { # set_env FILE KEY VALUE  (replace or append KEY=VALUE)
  if grep -q "^$2=" "$1"; then
    awk -v k="$2" -v v="$3" 'BEGIN{FS=OFS="="} $1==k{print k"="v; next} {print}' "$1" > "$1.tmp" && mv "$1.tmp" "$1"
  else echo "$2=$3" >> "$1"; fi
}
get_env() { grep "^$2=" "$1" | head -1 | cut -d= -f2-; }

docker info > /dev/null 2>&1 || { echo "Docker is not running. Start Docker Desktop and try again."; exit 1; }

say "1/6 Supabase files"
if [ ! -f "$SUPA_DIR/docker-compose.yml" ]; then
  tmp="$(mktemp -d)"
  git clone --quiet --filter=blob:none --no-checkout https://github.com/supabase/supabase.git "$tmp/supabase"
  git -C "$tmp/supabase" sparse-checkout set docker
  git -C "$tmp/supabase" checkout --quiet "$SUPABASE_REF"
  mkdir -p "$SUPA_DIR" && cp -r "$tmp/supabase/docker/." "$SUPA_DIR/"
  rm -rf "$tmp"
fi

say "2/6 Settings and secrets"
if [ ! -f "$SUPA_DIR/.env" ]; then
  cp "$SUPA_DIR/.env.example" "$SUPA_DIR/.env"
  (cd "$SUPA_DIR" && sh utils/generate-keys.sh --update-env > /dev/null)
  E="$SUPA_DIR/.env"
  set_env "$E" SUPABASE_PUBLIC_URL "https://api.$DOMAIN"
  set_env "$E" API_EXTERNAL_URL "https://api.$DOMAIN/auth/v1"
  set_env "$E" SITE_URL "https://$DOMAIN"
  set_env "$E" ADDITIONAL_REDIRECT_URLS "https://$DOMAIN/**,https://www.$DOMAIN/**,http://localhost:3000/**"
  set_env "$E" ENABLE_PHONE_SIGNUP false
  set_env "$E" ENABLE_ANONYMOUS_USERS false
  set_env "$E" DASHBOARD_USERNAME admin
  set_env "$E" SMTP_ADMIN_EMAIL "info@$DOMAIN"
  set_env "$E" SMTP_SENDER_NAME "RepairNearMe"
  set_env "$E" COMPOSE_PATH_SEPARATOR ":"
  set_env "$E" COMPOSE_FILE "docker-compose.yml:docker-compose.repairnearme.yml"
  echo "Created $E (secrets stay on this computer)."
fi

cp "$REPO_DIR/selfhost/supabase-overrides.yml" "$SUPA_DIR/docker-compose.repairnearme.yml"

say "3/6 Starting Supabase"
(cd "$SUPA_DIR" && docker compose up -d --wait)

say "4/6 Database migrations"
"$REPO_DIR/selfhost/scripts/apply-migrations.sh"

if [ -n "$DATA_DIR" ]; then
  say "5/6 Importing data from $DATA_DIR"
  users="$(docker exec supabase-db psql -U supabase_admin -d postgres -tA -c 'select count(*) from auth.users')"
  if [ "$users" != "0" ]; then
    echo "The database already has $users users: import skipped to avoid duplicates."
  else
    "$REPO_DIR/selfhost/scripts/import-data.sh" "$DATA_DIR"
  fi
else
  say "5/6 No --data given: import skipped"
fi

say "6/6 Website"
W="$REPO_DIR/selfhost/.env"
[ -f "$W" ] || cp "$REPO_DIR/selfhost/.env.example" "$W"
set_env "$W" ANON_KEY "$(get_env "$SUPA_DIR/.env" ANON_KEY)"
set_env "$W" SUPABASE_PUBLIC_URL "$(get_env "$SUPA_DIR/.env" SUPABASE_PUBLIC_URL)"
set_env "$W" SITE_URL "$(get_env "$SUPA_DIR/.env" SITE_URL)"
set_env "$W" SUPABASE_SERVICE_ROLE_KEY "$(get_env "$SUPA_DIR/.env" SERVICE_ROLE_KEY)"
cd "$REPO_DIR/selfhost"
"$REPO_DIR/selfhost/scripts/action-key.sh"
if [ -n "$(get_env "$W" CLOUDFLARE_TUNNEL_TOKEN)" ]; then
  docker compose --profile tunnel up -d --build
else
  docker compose up -d --build
  echo "No CLOUDFLARE_TUNNEL_TOKEN in $W yet: the site runs on http://localhost:3000 only."
fi
echo
echo "Done. Website: http://localhost:3000   Supabase dashboard: http://localhost:8000 (user 'admin', password: DASHBOARD_PASSWORD in $SUPA_DIR/.env)"
