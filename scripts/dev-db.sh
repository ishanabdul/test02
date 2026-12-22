#!/usr/bin/env bash
# Local development / test PostgreSQL 16 for the Red Belt ERP.
#
#   scripts/dev-db.sh start      start Postgres on 127.0.0.1:${RB_PG_PORT:-55433}
#   scripts/dev-db.sh stop       stop it (data kept)
#   scripts/dev-db.sh bootstrap  create database + dev login for redbelt_app, migrate, seed
#
# Uses Docker when available (RB_PG_MODE=docker), otherwise local PostgreSQL 16 binaries
# (RB_PG_MODE=local, data under .local/pgdata). Local development only: trust auth on loopback,
# fixed dev password. Never use this for staging or production.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PORT="${RB_PG_PORT:-55433}"
DB="${RB_PG_DB:-redbelt_dev}"
APP_PASSWORD="${RB_APP_DB_PASSWORD:-redbelt_app_dev_only}"
CONTAINER="redbelt-pg-dev"
PGBIN="${RB_PGBIN:-/usr/lib/postgresql/16/bin}"
DATA="$ROOT/.local/pgdata"

mode() {
  if [[ -n "${RB_PG_MODE:-}" ]]; then echo "$RB_PG_MODE"; return; fi
  if command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then echo docker; else echo local; fi
}

as_pg() { if [[ "$(id -u)" == "0" ]]; then sudo -u postgres "$@"; else "$@"; fi; }

start() {
  case "$(mode)" in
    docker)
      if docker ps -a --format '{{.Names}}' | grep -qx "$CONTAINER"; then docker start "$CONTAINER" >/dev/null
      else
        docker run -d --name "$CONTAINER" -p "127.0.0.1:$PORT:5432" \
          -e POSTGRES_HOST_AUTH_METHOD=trust postgres:16 >/dev/null
      fi ;;
    local)
      mkdir -p "$ROOT/.local"
      if [[ ! -f "$DATA/PG_VERSION" ]]; then
        mkdir -p "$DATA"
        [[ "$(id -u)" == "0" ]] && chown -R postgres "$ROOT/.local"
        as_pg "$PGBIN/initdb" -D "$DATA" -U postgres --auth=trust -E UTF8 --locale=C.UTF-8 >/dev/null
      fi
      as_pg "$PGBIN/pg_ctl" -D "$DATA" -o "-p $PORT -k /tmp -c listen_addresses=127.0.0.1" \
        -l "$ROOT/.local/postgres.log" -w start >/dev/null ;;
  esac
  for _ in $(seq 1 30); do
    psql "postgresql://postgres@127.0.0.1:$PORT/postgres" -Atqc 'select 1' >/dev/null 2>&1 && { echo "postgres up on $PORT"; return; }
    sleep 1
  done
  echo "postgres did not start" >&2; exit 1
}

stop() {
  case "$(mode)" in
    docker) docker stop "$CONTAINER" >/dev/null ;;
    local) as_pg "$PGBIN/pg_ctl" -D "$DATA" -w stop >/dev/null ;;
  esac
  echo "stopped"
}

bootstrap() {
  local admin="postgresql://postgres@127.0.0.1:$PORT"
  psql "$admin/postgres" -v ON_ERROR_STOP=1 -Atqc "select 1 from pg_database where datname='$DB'" | grep -q 1 \
    || psql "$admin/postgres" -v ON_ERROR_STOP=1 -qc "create database $DB"
  export MIGRATION_DATABASE_URL="$admin/$DB"
  (cd "$ROOT/apps/api" && npx prisma migrate deploy)
  psql "$admin/$DB" -v ON_ERROR_STOP=1 -qc "alter role redbelt_app login password '$APP_PASSWORD'"
  export DATABASE_URL="postgresql://redbelt_app:$APP_PASSWORD@127.0.0.1:$PORT/$DB"
  (cd "$ROOT/apps/api" && pnpm run db:seed)
}

case "${1:-}" in
  start) start ;;
  stop) stop ;;
  bootstrap) bootstrap ;;
  *) echo "usage: $0 start|stop|bootstrap" >&2; exit 2 ;;
esac
