#!/usr/bin/env bash
# Restore a backup into a NEW database next to the live one, for checking or recovery.
#   infrastructure/restore.sh backups/redbelt-20261218-021500.dump redbelt_restore_20261218
# It never touches the live database "redbelt". Switching the app to the restored copy is a
# separate, approved step (infrastructure/runbooks/restore-database.md).
set -euo pipefail
cd "$(dirname "$0")"
dump="${1:?usage: restore.sh <dump file> <new database name>}"
target="${2:?usage: restore.sh <dump file> <new database name>}"
[[ "$target" =~ ^[a-z][a-z0-9_]{2,62}$ ]] || { echo "database name: lowercase letters, digits, _" >&2; exit 2; }
[[ "$target" != "redbelt" ]] || { echo "refusing to restore over the live database" >&2; exit 2; }
if docker compose exec -T db psql -U postgres -Atqc "select 1 from pg_database where datname='$target'" | grep -q 1; then
  echo "database $target already exists; choose a new name" >&2; exit 2
fi
docker compose exec -T db createdb -U postgres "$target"
docker compose exec -T db pg_restore -U postgres -d "$target" --no-owner --exit-on-error < "$dump"
# Basic checks: tables present and the ledger balances.
docker compose exec -T db psql -U postgres -d "$target" -Atqc "
  select 'students: ' || count(*) from students;
  select 'journal lines: ' || count(*) || ', debits minus credits: ' || coalesce(sum(debit) - sum(credit), 0) from journal_lines;"
echo "restored into $target"
