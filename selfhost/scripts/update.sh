#!/usr/bin/env bash
# Update the website to the latest code: pull, apply new migrations, rebuild and restart.
set -euo pipefail
export MSYS_NO_PATHCONV=1
REPO_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
"$REPO_DIR/selfhost/scripts/backup.sh"
git -C "$REPO_DIR" pull --ff-only
"$REPO_DIR/selfhost/scripts/apply-migrations.sh"
cd "$REPO_DIR/selfhost"
"$REPO_DIR/selfhost/scripts/action-key.sh"
if grep -q '^CLOUDFLARE_TUNNEL_TOKEN=.\+' .env; then docker compose --profile tunnel up -d --build; else docker compose up -d --build; fi
