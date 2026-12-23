#!/usr/bin/env bash
# Saves the database to /backups (deploy/backups on the server). Runs inside the "backup" container.
#   backup.sh           one backup now
#   backup.sh daily     one now, then one every 24 hours, deleting daily ones older than BACKUP_KEEP_DAYS
set -euo pipefail

backup() {
  local file="/backups/${1:-daily}-$(date -u +%Y%m%d-%H%M%S).archive.gz"
  # Written under another name first, so a half-finished file never looks like a backup.
  if mongodump --quiet --uri=mongodb://mongo:27017/course-service --archive="$file.partial" --gzip && gzip -t "$file.partial"; then
    mv "$file.partial" "$file"
    echo "Saved $(basename "$file") ($(du -h "$file" | cut -f1))"
  else
    rm -f "$file.partial"
    echo "BACKUP FAILED" >&2
    return 1
  fi
}

if [ "${1:-}" = "daily" ]; then
  while true; do
    # Old backups are only deleted after a new one worked.
    if backup daily; then
      find /backups -name 'daily-*.archive.gz' -mtime "+${BACKUP_KEEP_DAYS:-14}" -delete
      sleep 86400
    else
      sleep 600
    fi
  done
else
  backup "${1:-manual}"
fi
