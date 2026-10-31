#!/usr/bin/env bash
# Stop local Postgres for BKG Stock (does not kill Next.js — Ctrl+C that terminal).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

docker compose stop
echo "Postgres stopped (container kept). Start again with: npm run dev:up"
