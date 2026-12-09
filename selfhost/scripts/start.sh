#!/usr/bin/env bash
# Start everything (used at Windows sign-in; containers also restart on their own when Docker starts).
set -euo pipefail
export MSYS_NO_PATHCONV=1
REPO_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
RNM_HOME="${RNM_HOME:-$(dirname "$REPO_DIR")}"
for i in $(seq 1 60); do docker info > /dev/null 2>&1 && break; sleep 5; done
(cd "$RNM_HOME/supabase" && docker compose up -d)
cd "$REPO_DIR/selfhost"
if grep -q '^CLOUDFLARE_TUNNEL_TOKEN=.\+' .env; then docker compose --profile tunnel up -d; else docker compose up -d; fi
