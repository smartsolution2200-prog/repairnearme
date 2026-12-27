#!/usr/bin/env bash
# Nightly backup: full database dump (all schemas, including logins) plus uploaded pictures.
# Keeps the newest $KEEP_DAYS days. Windows Task Scheduler runs this through Git Bash
# (see selfhost/windows/setup-windows.ps1).
# BACKUP_COPY_DIR in selfhost/.env (e.g. /e/RepairNearMe-backups, a folder that already exists)
# gets a second copy on another disk. A failed copy is logged and never stops the main backup or update.sh.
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

COPY_DIR="${BACKUP_COPY_DIR:-$(sed -n 's/^BACKUP_COPY_DIR=//p' "$REPO_DIR/selfhost/.env" 2>/dev/null | tail -n 1 | tr -d '\r' || true)}"
[ -n "$COPY_DIR" ] || exit 0

copy_backup() {
  local name
  # The folder is never created here: a missing disk must show up as a failure.
  [ -d "$COPY_DIR" ] || return 1
  for name in "db_$stamp.dump" "files_$stamp.tar.gz"; do
    [ -f "$BACKUP_DIR/$name" ] || continue
    cp "$BACKUP_DIR/$name" "$COPY_DIR/$name.part" || return 1
    cmp -s "$BACKUP_DIR/$name" "$COPY_DIR/$name.part" || return 1
    mv "$COPY_DIR/$name.part" "$COPY_DIR/$name" || return 1
  done
  find "$COPY_DIR" -maxdepth 1 -name 'db_*.dump' -mtime +"$KEEP_DAYS" -delete || return 1
  find "$COPY_DIR" -maxdepth 1 -name 'files_*.tar.gz' -mtime +"$KEEP_DAYS" -delete || return 1
}

if copy_backup; then
  echo "$(date '+%F %T') copy ok: $COPY_DIR" >> "$BACKUP_DIR/backup.log"
else
  echo "$(date '+%F %T') COPY FAILED: $COPY_DIR" | tee -a "$BACKUP_DIR/backup.log" >&2
fi
