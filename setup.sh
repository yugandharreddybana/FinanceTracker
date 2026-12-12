#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js 22 is required" >&2
  exit 1
fi

if [[ ! -f .env ]]; then
  cp .env.example .env
  gen() { node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"; }
  sed -i "s/^JWT_ACCESS_SECRET=.*/JWT_ACCESS_SECRET=$(gen)/" .env
  sed -i "s/^JWT_REFRESH_SECRET=.*/JWT_REFRESH_SECRET=$(gen)/" .env
  sed -i "s/^CSRF_SECRET=.*/CSRF_SECRET=$(gen)/" .env
  sed -i "s/^KEY_ENCRYPTION_SECRET=.*/KEY_ENCRYPTION_SECRET=$(gen)/" .env
fi

if command -v docker >/dev/null 2>&1; then
  docker compose up -d --wait
else
  echo "Docker is not installed. Start PostgreSQL 16 yourself and set DATABASE_URL in .env."
fi

npm install
npx prisma generate
npx prisma migrate deploy
echo "Ready. Run npm run dev"
