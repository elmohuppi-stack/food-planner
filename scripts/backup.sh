#!/usr/bin/env bash
# Nächtliche Sicherung: Datenbank-Dump und Bilder, 14 Tage rotierend.
#   BACKUP_DIR=/srv/backups/myfood ./scripts/backup.sh
# Cron-Beispiel (täglich 03:15):  15 3 * * * cd /opt/myfood && ./scripts/backup.sh >> backup.log 2>&1
set -euo pipefail

cd "$(dirname "$0")/.."
BACKUP_DIR="${BACKUP_DIR:-./backups}"
KEEP_DAYS="${KEEP_DAYS:-14}"
COMPOSE=(docker compose --env-file "${ENV_FILE:-.env.production}")
STAMP="$(date +%Y%m%d-%H%M%S)"

mkdir -p "$BACKUP_DIR"
umask 077

echo "[$(date '+%Y-%m-%d %H:%M:%S')] Datenbank sichern …"
"${COMPOSE[@]}" exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom' \
  > "$BACKUP_DIR/db-$STAMP.dump"

echo "[$(date '+%Y-%m-%d %H:%M:%S')] Bilder sichern …"
"${COMPOSE[@]}" exec -T api tar -C /data -cf - uploads > "$BACKUP_DIR/uploads-$STAMP.tar"

# Leere oder abgeschnittene Dateien sind ein Fehler, kein Backup
for f in "$BACKUP_DIR/db-$STAMP.dump" "$BACKUP_DIR/uploads-$STAMP.tar"; do
  [ -s "$f" ] || { echo "FEHLER: $f ist leer" >&2; exit 1; }
done

find "$BACKUP_DIR" -maxdepth 1 -type f \( -name 'db-*.dump' -o -name 'uploads-*.tar' \) -mtime "+$KEEP_DAYS" -delete
echo "[$(date '+%Y-%m-%d %H:%M:%S')] Fertig: $BACKUP_DIR/db-$STAMP.dump, uploads-$STAMP.tar"
