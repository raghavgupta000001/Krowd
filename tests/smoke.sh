#!/bin/sh
set -eu
web=${KROWD_WEB_URL:-http://127.0.0.1:5180}
check() {
  curl -fsS --max-time 15 "$web$1" | grep -F "$2" >/dev/null || {
    echo "Unexpected response from $web$1" >&2
    exit 1
  }
}
check / '<div id="root">'
if [ "${KROWD_STATIC_GATEWAY:-0}" = 1 ]; then
  [ "$(curl -sS -o /dev/null -w "%{http_code}" "$web/preview")" = 404 ]
else
  check /preview '<div id="root">'
fi
check /api/v2/health '"status":"ok"'
check /api/v2/ready '"status":"ready"'
check /api/v2/auth/config '"clientId"'
check /api/v2/catalog '"items"'
check '/api/v2/catalog?q=concert' '"items"'
check /api/docs-json '"/api/v2/assistant"'
check /api/docs-json '"/api/v2/clubs/{id}/plan"'
[ "$(curl -sS --max-time 15 -o /dev/null -w "%{http_code}" -H 'X-Krowd: web' -d '' \
  "$web/api/v2/clubs/00000000-0000-4000-8000-000000000001/plan")" = 401 ]
question='{"question":"Tech events for pairs"}'
curl -fsS --max-time 15 -H 'X-Krowd: web' -H 'Content-Type: application/json' \
  -d "$question" "$web/api/v2/assistant" | grep -F '"mode":"catalog"' >/dev/null
[ "$(curl -sS --max-time 15 -o /dev/null -w "%{http_code}" -H 'Content-Type: application/json' \
  -d "$question" "$web/api/v2/assistant")" = 403 ]
check /operations '<div id="root">'
check /api/docs-json '"/api/v2/operations"'
[ "$(curl -sS --max-time 15 -o /dev/null -w "%{http_code}" "$web/api/v2/operations")" = 401 ]
curl -fsS --max-time 15 -D - -o /dev/null "$web/api/v2/ready" | grep -Ei '^x-request-id: [a-f0-9-]{36}' >/dev/null
check /campuses '<div id="root">'
[ "$(curl -sS --max-time 15 -o /dev/null -w "%{http_code}" "$web/api/v2/me")" = 401 ]
check /api/docs-json '"/api/v2/events/{id}/registration"'
check /api/docs-json '"/api/v2/events/{id}/team"'
check /api/docs-json '"/api/v2/events/{id}/attendance"'
check /api/docs-json '"/api/v2/events/{id}/forecast"'
[ "$(curl -sS --max-time 15 -o /dev/null -w "%{http_code}" \
  "$web/api/v2/events/00000000-0000-4000-8000-000000000001/forecast")" = 401 ]
check /api/docs-json '"/api/v2/events/{id}/scan"'
[ "$(curl -sS --max-time 15 -o /dev/null -w "%{http_code}" "$web/api/v2/attendance")" = 401 ]
[ "$(curl -sS --max-time 15 -o /dev/null -w "%{http_code}" "$web/api/v2/me/notices")" = 401 ]
check /api/docs-json '"/api/v2/ready"'
check /api/docs-json '"/api/v2/events/{id}/live"'
attempts=0
until curl -fsS --max-time 3 "$web/api/v2/health/live" | grep -F '"live":true' >/dev/null; do
  attempts=$((attempts + 1))
  if [ "$attempts" -ge 30 ]; then
    echo "Redis or Kafka failed to become ready" >&2
    exit 1
  fi
  sleep 1
done
echo "Krowd web, proxy, API, database, Redis and Kafka are ready."
