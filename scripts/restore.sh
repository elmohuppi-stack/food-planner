#!/usr/bin/env bash
# Stellt eine Sicherung wieder her. ÜBERSCHREIBT die laufende Datenbank und die Bilder.
#   ./scripts/restore.sh backups/db-20260101-031500.dump [backups/uploads-20260101-031500.tar]
set -euo pipefail

cd "$(dirname "$0")/.."
DUMP="${1:?Aufruf: restore.sh <db-dump> [uploads-tar]}"
UPLOADS="${2:-}"
COMPOSE=(docker compose --env-file "${ENV_FILE:-.env.production}")

[ -s "$DUMP" ] || { echo "Dump nicht gefunden: $DUMP" >&2; exit 1; }
read -r -p "Das ersetzt alle aktuellen Daten. Fortfahren? (ja/nein) " answer
[ "$answer" = "ja" ] || { echo "Abgebrochen."; exit 1; }

"${COMPOSE[@]}" stop api web
"${COMPOSE[@]}" exec -T db sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --no-owner' < "$DUMP"
if [ -n "$UPLOADS" ]; then
  "${COMPOSE[@]}" run --rm --no-deps -T api sh -c 'rm -rf /data/uploads/* && tar -C /data -xf -' < "$UPLOADS"
fi
"${COMPOSE[@]}" up -d
echo "Wiederhergestellt."
