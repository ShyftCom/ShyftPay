#!/usr/bin/env bash
# Runs the full test-suite against a throwaway real PostgreSQL cluster (needs initdb/pg_ctl on PATH). No Docker required.
set -euo pipefail
PORT="${PGTEST_PORT:-55432}"; DIR="$(mktemp -d)"; trap 'pg_ctl -D "$DIR/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$DIR"' EXIT
LC_ALL=C initdb -D "$DIR/data" -U postgres --auth=trust -E UTF8 --locale=C >/dev/null
pg_ctl -D "$DIR/data" -o "-p $PORT -k $DIR -c listen_addresses=127.0.0.1 -c fsync=off -c max_connections=200" -l "$DIR/log" -w start >/dev/null
createdb -h 127.0.0.1 -p "$PORT" -U postgres shyftpay_test
export TEST_DATABASE_URL="postgres://postgres@127.0.0.1:$PORT/shyftpay_test"
npx vitest run "$@"
