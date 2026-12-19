#!/usr/bin/env bash
# Nightly logical backup of the single-server setup (compose "db" service).
#   infrastructure/backup.sh            writes backups/redbelt-YYYYMMDD-HHMMSS.dump and keeps 14 days
# Schedule with cron, e.g.  15 2 * * *  cd /opt/redbelt/infrastructure && ./backup.sh >> backup.log 2>&1
# Copy the backups folder off the server too (another provider/account); a backup on the same disk
# does not survive losing the server. A managed database with point-in-time recovery is preferred
# for production (docs/DISASTER-RECOVERY.md).
set -euo pipefail
cd "$(dirname "$0")"
KEEP_DAYS="${KEEP_DAYS:-14}"
mkdir -p backups
chmod 700 backups
file="backups/redbelt-$(date -u +%Y%m%d-%H%M%S).dump"
docker compose exec -T db pg_dump -U postgres -d redbelt --format=custom --no-owner > "$file.part"
mv "$file.part" "$file"
chmod 600 "$file"
# Quick integrity check: the archive must list its contents.
docker compose exec -T db pg_restore --list < "$file" > /dev/null
echo "backup written: $file ($(du -h "$file" | cut -f1))"
find backups -name 'redbelt-*.dump' -mtime +"$KEEP_DAYS" -print -delete
