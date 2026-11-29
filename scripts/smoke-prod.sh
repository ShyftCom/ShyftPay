#!/usr/bin/env bash
# Production-mode smoke test: migrate -> least-privilege role -> start the standalone build -> probe health/headers/dev-route lockdown -> graceful SIGTERM -> fail-fast on bad config.
# Needs: a built app (`npm run build`), PostgreSQL reachable by OWNER_DATABASE_URL (schema owner) — see scripts/smoke-local.sh for a throwaway cluster.
set -euo pipefail
: "${OWNER_DATABASE_URL:?}"; PORT="${SMOKE_PORT:-3917}"; APP_PW="${APP_DB_PASSWORD:-Smoke-$(openssl rand -hex 8)}"
export APP_ENC_KEY="${APP_ENC_KEY:-$(openssl rand -base64 32)}" APP_ORIGIN="https://pay.example.dz"
MIGRATE_DATABASE_URL="$OWNER_DATABASE_URL" DATABASE_URL="$OWNER_DATABASE_URL" APP_DB_PASSWORD="$APP_PW" npx tsx scripts/migrate.ts
APP_URL="$(node -e "const u=new URL(process.env.OWNER_DATABASE_URL);u.username='shyftpay_app';u.password=process.argv[1];console.log(u.toString())" "$APP_PW")"
rm -rf .next/standalone/.next/static; mkdir -p .next/standalone/.next; cp -r .next/static .next/standalone/.next/static; [ -d public ] && cp -r public .next/standalone/public || true
LOG="$(mktemp)"; PASS=0; FAILN=0; ok() { echo "PASS  $1"; PASS=$((PASS+1)); }; bad() { echo "FAIL  $1"; FAILN=$((FAILN+1)); }
NODE_ENV=production PORT="$PORT" HOSTNAME=127.0.0.1 DATABASE_URL="$APP_URL" MIGRATE_ON_START=0 SHUTDOWN_GRACE_MS=1500 node .next/standalone/server.js >"$LOG" 2>&1 & PID=$!
trap 'kill -9 $PID 2>/dev/null || true; rm -f "$LOG"' EXIT
for i in $(seq 1 40); do curl -sf "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1 && break; sleep 0.5; done
B="http://127.0.0.1:$PORT"
[ "$(curl -s -o /dev/null -w '%{http_code}' $B/api/health)" = 200 ] && ok "liveness 200" || bad "liveness"
R="$(curl -s $B/api/ready)"; echo "$R" | grep -q '"status":"ready"' && ok "readiness ready (db, migrations, config)" || bad "readiness: $R"
H="$(curl -sI $B/login)"
echo "$H" | grep -qi 'strict-transport-security:.*preload' && ok "HSTS preload" || bad "HSTS"
echo "$H" | grep -qi "content-security-policy:.*object-src 'none'" && ! echo "$H" | grep -qi 'unsafe-eval' && ok "CSP without unsafe-eval" || bad "CSP"
echo "$H" | grep -qi 'x-powered-by' && bad "x-powered-by leaked" || ok "no x-powered-by"
for p in /dev/mail /api/sandbox/webhook-sink /api/v1/payments/00000000-0000-0000-0000-000000000000; do c="$(curl -s -o /dev/null -w '%{http_code}' $B$p)"; case "$p" in /api/v1/*) [ "$c" = 401 ] && ok "$p -> 401 (auth required)" || bad "$p -> $c";; *) [ "$c" = 404 ] && ok "$p -> 404 (dev-only route disabled)" || bad "$p -> $c";; esac; done
[ "$(curl -s -o /dev/null -w '%{http_code}' -X POST $B/api/support/ticket)" = 403 ] && ok "CSRF: cross-origin upload refused" || bad "CSRF"
[ "$(curl -s -o /dev/null -w '%{http_code}' $B/admin)" = 307 ] && ok "admin requires login" || bad "admin guard"
grep -q "sandbox" "$LOG" && bad "sandbox provider mentioned in logs" || ok "no sandbox providers active"
START=$(date +%s); kill -TERM $PID; wait $PID 2>/dev/null || true; D=$(( $(date +%s) - START )); [ "$D" -le 6 ] && ok "graceful SIGTERM exit in ${D}s" || bad "slow shutdown ${D}s"
# negative: production must refuse to start with a bad configuration
NEG="$(mktemp)"; NODE_ENV=production PORT=$((PORT+1)) HOSTNAME=127.0.0.1 DATABASE_URL="$APP_URL" APP_ORIGIN="http://localhost:3000" APP_ENC_KEY="short" node .next/standalone/server.js >"$NEG" 2>&1 & NPID=$!
for i in $(seq 1 30); do kill -0 $NPID 2>/dev/null || break; sleep 0.5; done
if kill -0 $NPID 2>/dev/null; then kill -9 $NPID 2>/dev/null || true; bad "bad config accepted (server kept running)"; elif grep -q "Invalid production configuration" "$NEG"; then ok "fail-fast on invalid production config"; else bad "exited without the expected message: $(tail -3 "$NEG")"; fi; rm -f "$NEG"
echo "smoke: $PASS passed, $FAILN failed"; [ "$FAILN" = 0 ]
