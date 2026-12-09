#!/usr/bin/env bash
# Nightly backup: full database dump (all schemas, including logins) plus uploaded pictures.
# Keeps the newest $KEEP_DAYS days. Windows Task Scheduler runs this through Git Bash
# (see selfhost/windows/setup-windows.ps1).
set -euo pipefail
export MSYS_NO_PATHCONV=1

REPO_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
RNM_HOME="${RNM_HOME:-$(dirname "$REPO_DIR")}"
BACKUP_DIR="${BACKUP_DIR:-$RNM_HOME/backups}"
KEEP_DAYS="${KEEP_DAYS:-14}"
stamp="$(date +%Y-%m-%d_%H%M)"
mkdir -p "$BACKUP_DIR"

docker exec supabase-db pg_dump -U supabase_admin -d postgres -Fc --no-owner > "$BACKUP_DIR/db_$stamp.dump.part"
mv "$BACKUP_DIR/db_$stamp.dump.part" "$BACKUP_DIR/db_$stamp.dump"

if [ -d "$RNM_HOME/supabase/volumes/storage" ]; then
  tar -czf "$BACKUP_DIR/files_$stamp.tar.gz" -C "$RNM_HOME/supabase/volumes" storage
fi

find "$BACKUP_DIR" -name 'db_*.dump' -mtime +"$KEEP_DAYS" -delete
find "$BACKUP_DIR" -name 'files_*.tar.gz' -mtime +"$KEEP_DAYS" -delete
echo "$(date '+%F %T') backup ok: $(du -h "$BACKUP_DIR/db_$stamp.dump" | cut -f1)" >> "$BACKUP_DIR/backup.log"
