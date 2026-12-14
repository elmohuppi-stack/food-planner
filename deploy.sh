#!/bin/bash
set -euo pipefail

# Deploy von MyFood nach dem Muster von games/deploy.sh.
#
# Voraussetzungen auf dem Server (docs/betrieb.md, „Plattform-Server“):
#   - /var/www/myfood ist ein Git-Checkout dieses Repos, .env (Mode 600) liegt dort
#   - Datenbank und Rolle in pg-shared sind angelegt
#   - nginx-Vhost in sites-available UND Symlink in sites-enabled, Zertifikat per certbot
#   - Portblock 3171/3172 ist vergeben

APP_SLUG="${APP_SLUG:-myfood}"
REMOTE_DIR="/var/www/${APP_SLUG}"
REPO_MATCH="food-planner"

if [[ "${1:-}" == *"@"* ]]; then
  HOST="$1"
  BRANCH="${2:-main}"
else
  BRANCH="${1:-main}"
  HOST="${2:-${DEPLOY_HOST:-}}"
fi

if [ -z "${HOST:-}" ]; then
  cat <<'USAGE'
Usage: ./deploy.sh [branch] [host]

  ./deploy.sh main elmarhepp
  DEPLOY_HOST=elmarhepp ./deploy.sh
USAGE
  exit 1
fi

echo "🚀 myfood → $HOST:$REMOTE_DIR (Branch: $BRANCH)"

ssh -o BatchMode=yes -o ConnectTimeout=10 "$HOST" "
  set -e
  test -d '$REMOTE_DIR/.git' || { echo '❌ $REMOTE_DIR ist kein Git-Checkout – Abbruch.' >&2; exit 1; }
  cd '$REMOTE_DIR'
  test -f .env || { echo '❌ .env fehlt – Abbruch.' >&2; exit 1; }
  case \"\$(git remote get-url origin)\" in
    *'$REPO_MATCH'*) ;;
    *) echo \"❌ origin zeigt auf \$(git remote get-url origin), nicht auf $REPO_MATCH – Abbruch.\" >&2; exit 1 ;;
  esac
  git fetch origin
  git checkout '$BRANCH'
  git pull origin '$BRANCH'
  if grep -qE 'image: (pgvector|postgres)' docker-compose.yml; then
    echo '❌ docker-compose.yml enthält einen eigenen Postgres-Service – Abbruch.' >&2
    exit 1
  fi
  docker compose up -d --build
  docker ps --filter name=myfood --format '{{.Names}}\t{{.Status}}'
"

echo "✅ Deployt. Prüfen:"
echo "   curl -s https://${APP_SLUG}.elmarhepp.de/api/v1/health/ready   # {\"status\":\"ok\",\"database\":\"ok\"}"
echo "   curl -sI https://${APP_SLUG}.elmarhepp.de/ | head -1           # 200"
