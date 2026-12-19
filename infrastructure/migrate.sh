#!/usr/bin/env bash
# One-off job: apply database migrations as the database owner, then give the application role
# (redbelt_app, created by the first migration without login) its password from the environment.
# Safe to run on every release: migrations already applied are skipped.
set -euo pipefail
: "${MIGRATION_DATABASE_URL:?MIGRATION_DATABASE_URL is required}"
: "${APP_DB_PASSWORD:?APP_DB_PASSWORD is required}"
cd /repo/apps/api
npx prisma migrate deploy
# ALTER ROLE takes no bind parameters, so the password is quoted with the driver's escapeLiteral.
node --input-type=module -e '
import pg from "pg";
const c = new pg.Client({ connectionString: process.env.MIGRATION_DATABASE_URL });
await c.connect();
await c.query(`ALTER ROLE redbelt_app LOGIN PASSWORD ${c.escapeLiteral(process.env.APP_DB_PASSWORD)}`);
await c.end();
'
echo "migrations applied; redbelt_app login set"
