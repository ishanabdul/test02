#!/usr/bin/env bash
# DEMO ONLY: runs the whole ERP in one container for a free test site (render.yaml + a Neon database).
# On every start: apply migrations, set the app role's password, seed roles, activities and the
# fictional SAMPLE branches, create the demo owner once (temporary password printed ONCE in the log;
# it must be changed at first sign-in), then run the API on 127.0.0.1:4000 and the web app on $PORT.
# Not for real data: real use follows infrastructure/README.md.
set -euo pipefail
: "${DEMO_DATABASE_URL:?DEMO_DATABASE_URL is required (database owner connection string)}"
: "${APP_DB_PASSWORD:?APP_DB_PASSWORD is required}"
: "${DEMO_OWNER_EMAIL:?DEMO_OWNER_EMAIL is required}"
cd /repo

export MIGRATION_DATABASE_URL="$(node infrastructure/demo-db-url.mjs owner)"
bash infrastructure/migrate.sh

# Sample branches are refused in production mode on purpose; this seed run is the documented demo path.
(cd apps/api && NODE_ENV=development SEED_SAMPLE=true SEED_OWNER_EMAIL="$DEMO_OWNER_EMAIL" node dist/seed/seed.js)

# The API connects as the non-owner role, subject to row-level security.
DATABASE_URL="$(node infrastructure/demo-db-url.mjs app "$APP_DB_PASSWORD")"
export DATABASE_URL
export WEB_ORIGINS="${WEB_ORIGINS:-${RENDER_EXTERNAL_URL:-http://localhost:${PORT:-10000}}}"
export TRUST_PROXY_HOPS="${TRUST_PROXY_HOPS:-1}"
export PAYMENT_PROVIDER="${PAYMENT_PROVIDER:-sandbox}"

(cd apps/api && PORT=4000 exec node --enable-source-maps dist/main.js) &
(cd apps/web && exec node_modules/.bin/next start --port "${PORT:-10000}") &
# If either stops, stop the container so the host restarts it.
wait -n
exit 1
