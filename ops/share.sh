#!/bin/sh
# Start an isolated local preview. Only the explicit tunnel command shares it.
set -eu
cd "$(dirname "$0")/.."
umask 077
secrets=.krowd/share.env
base=http://127.0.0.1:5280
stack() {
  docker compose --env-file "$secrets" -p krowd-share -f docker-compose.yml -f compose.ngrok.yaml "$@"
}
check() {
  curl -fsS --max-time 10 "$base/api/v2/ready" | grep -q '"status":"ready"'
  # API readiness only checks PostgreSQL. Kafka may still be joining its group.
  attempts=0
  until curl -fsS --max-time 3 "$base/api/v2/health/live" | grep -q '"live":true'; do
    attempts=$((attempts+1))
    if [ "$attempts" -ge 30 ]; then
      echo "Live updates unavailable. Inspect ./ops/share.sh logs before sharing." >&2
      exit 1
    fi
    if [ "$attempts" -eq 1 ]; then echo "Waiting for Redis and Kafka…"; fi
    sleep 1
  done
  curl -fsS --max-time 10 "$base/dashboard" | grep -q '/assets/index-'
  for path in /demo /demo.js /api/docs-json /preview /src/main.tsx; do
    [ "$(curl -sS --max-time 5 -o /dev/null -w '%{http_code}' "$base$path")" = 404 ] || {
      echo "Unexpected response for $path" >&2; exit 1
    }
  done
  echo "Krowd is ready at $base"
}
case "${1:-}" in
  up)
    if [ ! -f "$secrets" ]; then
      mkdir -p .krowd
      db_key=$(openssl rand -hex 24)
      session_key=$(openssl rand -hex 48)
      printf 'KROWD_DB_PASSWORD=%s\nKROWD_SESSION_SECRET=%s\n' "$db_key" "$session_key" > "$secrets"
    fi
    if ! grep -q '^EDGE_SIGNING_KEY=' "$secrets"; then
      signing=$(openssl genpkey -algorithm ED25519 -outform DER | openssl base64 -A)
      test -n "$signing"
      printf '\nEDGE_SIGNING_KEY=%s\n' "$signing" >> "$secrets"
    fi
    stack up -d --build --wait --wait-timeout 180
    stack exec -T db psql -v ON_ERROR_STOP=1 -U krowd -d krowd < tests/demo.sql
    check
    ;;
  check) check ;;
  logs) stack logs --tail=60 ;;
  down) stack down ;;
  tunnel)
    check
    command -v ngrok >/dev/null || { echo 'Install ngrok first. See docs/ngrok.md.' >&2; exit 1; }
    if [ -z "${NGROK_AUTHTOKEN:-}" ]; then ngrok config check; fi
    exec ngrok http "$base" --inspect=false
    ;;
  *) echo "Usage: $0 up|check|tunnel|logs|down" >&2; exit 2 ;;
esac
