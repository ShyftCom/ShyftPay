#!/usr/bin/env bash
# Throwaway local PostgreSQL + production smoke test (no Docker). Leaves the cluster running with data when KEEP=1 so backup/restore can be rehearsed.
set -euo pipefail
PORT="${PGTEST_PORT:-55433}"; DIR="${PGDIR:-$(mktemp -d)}"; export LC_ALL=C
[ -f "$DIR/data/PG_VERSION" ] || initdb -D "$DIR/data" -U postgres --auth=trust -E UTF8 --locale=C >/dev/null
pg_ctl -D "$DIR/data" -o "-p $PORT -k $DIR -c listen_addresses=127.0.0.1" -l "$DIR/log" -w start >/dev/null
[ "${KEEP:-0}" = 1 ] || trap 'pg_ctl -D "$DIR/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$DIR"' EXIT
createdb -h 127.0.0.1 -p "$PORT" -U postgres shyftpay 2>/dev/null || true
export OWNER_DATABASE_URL="postgres://postgres@127.0.0.1:$PORT/shyftpay"
bash scripts/smoke-prod.sh
echo "cluster: $DIR (port $PORT)"
