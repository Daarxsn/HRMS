#!/usr/bin/env bash
# Nightly logical backup of the HRMS database. Keeps the last 14 days on this server.
# Copy the files OFF this server too (see README): a backup on the same disk does not survive the disk.
# Schedule with cron, e.g.:  30 20 * * * /home/ubuntu/hrms-mysql/backup.sh >> /home/ubuntu/hrms-mysql/backup.log 2>&1
#   (20:30 UTC is 02:00 IST)
set -euo pipefail
cd "$(dirname "$0")"
set -a; . ./.env; set +a
mkdir -p backups
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT="backups/hrms-${STAMP}.sql.gz"
docker exec -e MYSQL_PWD="$MYSQL_ROOT_PASSWORD" hrms-mysql \
  mysqldump -uroot --single-transaction --routines --triggers --set-gtid-purged=OFF \
  --databases "$MYSQL_DATABASE" | gzip -9 > "${OUT}.part"
mv "${OUT}.part" "$OUT"
# A dump that ended early is not a backup: mysqldump writes this line only when it finishes.
gzip -dc "$OUT" | tail -n 1 | grep -q "Dump completed" || { echo "$(date -u) BACKUP INCOMPLETE: $OUT"; exit 1; }
find backups -name 'hrms-*.sql.gz' -mtime +14 -delete
echo "$(date -u) backup ok: $OUT ($(du -h "$OUT" | cut -f1))"
