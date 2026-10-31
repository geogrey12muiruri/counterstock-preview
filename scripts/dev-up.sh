#!/usr/bin/env bash
# Start local BKG Stock: Postgres + migrate + Next.js dev server.
# Usage:
#   ./scripts/dev-up.sh           # normal day-to-day start
#   ./scripts/dev-up.sh --seed    # also (re)seed explore demo data
#   ./scripts/dev-up.sh --install # npm install first
#   ./scripts/dev-up.sh --reset   # wipe DB + explore seed, then start (destructive)
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

SEED=0
INSTALL=0
RESET=0
for arg in "$@"; do
  case "$arg" in
    --seed) SEED=1 ;;
    --install) INSTALL=1 ;;
    --reset) RESET=1 ;;
    -h|--help)
      cat <<'EOF'
Usage: ./scripts/dev-up.sh [--seed] [--install] [--reset]

  (default)   Start Postgres, migrate, run Next.js
  --seed      Also run explore db seed
  --install   Run npm install first
  --reset     Wipe DB + explore seed, then start (destructive)

Or: npm run dev:up | npm run dev:up:seed | npm run dev:down
EOF
      exit 0
      ;;
    *)
      echo "Unknown flag: $arg (try --help)" >&2
      exit 1
      ;;
  esac
done

need() {
  command -v "$1" >/dev/null 2>&1 || {
    echo "Missing required command: $1" >&2
    exit 1
  }
}

need docker
need npm
need npx

if [[ ! -f .env ]]; then
  echo "→ Creating .env from .env.example"
  cp .env.example .env
  if command -v openssl >/dev/null 2>&1; then
    secret="$(openssl rand -base64 32)"
    # Replace placeholder JWT_SECRET in place (portable enough for GNU/BSD sed via temp)
    tmp="$(mktemp)"
    sed "s|JWT_SECRET=\".*\"|JWT_SECRET=\"${secret}\"|" .env >"$tmp" && mv "$tmp" .env
    echo "→ Generated JWT_SECRET"
  else
    echo "⚠ JWT_SECRET still placeholder — set it in .env (openssl rand -base64 32)"
  fi
fi

if [[ "$INSTALL" -eq 1 ]] || [[ ! -d node_modules ]]; then
  echo "→ npm install"
  npm install
fi

echo "→ Starting Postgres (docker compose, host :5435)"
docker compose up -d

echo "→ Waiting for Postgres…"
for i in $(seq 1 30); do
  if docker exec bkg-stock-postgres pg_isready -U bkg -d bkg_stock >/dev/null 2>&1; then
    break
  fi
  if [[ "$i" -eq 30 ]]; then
    echo "Postgres did not become ready in time." >&2
    docker compose ps >&2 || true
    exit 1
  fi
  sleep 1
done
echo "→ Postgres ready"

if [[ "$RESET" -eq 1 ]]; then
  echo "→ Resetting DB + explore seed (destructive)"
  npm run demo:reset:explore
else
  echo "→ Applying migrations"
  npx prisma migrate deploy
  npx prisma generate >/dev/null
  if [[ "$SEED" -eq 1 ]]; then
    echo "→ Seeding explore demo data"
    npm run db:seed
  fi
fi

echo ""
echo "→ Dev server: http://localhost:3000/login"
echo "   admin@bkg.local / 12345678"
echo "   Health: http://localhost:3000/api/health"
echo ""

exec npm run dev
