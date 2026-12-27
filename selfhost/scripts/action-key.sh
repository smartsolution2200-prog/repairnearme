#!/usr/bin/env bash
# Adds NEXT_SERVER_ACTIONS_ENCRYPTION_KEY to selfhost/.env once and never changes it. With the same key
# in every build, forms and buttons on pages opened before an update still work after it.
set -euo pipefail
ENV_FILE="$(cd "$(dirname "$0")/.." && pwd)/.env"
if ! grep -q '^NEXT_SERVER_ACTIONS_ENCRYPTION_KEY=.\+' "$ENV_FILE"; then
  printf '\nNEXT_SERVER_ACTIONS_ENCRYPTION_KEY=%s\n' "$(openssl rand -base64 32 | tr -d '\r\n')" >> "$ENV_FILE"
fi
