#!/bin/sh
set -eu
web=${EIGEN_WEB_URL:-http://127.0.0.1:5180}
check() {
  curl -fsS --max-time 15 "$web$1" | grep -F "$2" >/dev/null || {
    echo "Unexpected response from $web$1" >&2
    exit 1
  }
}
check / '<div id="root">'
check /preview '<div id="root">'
check /api/v2/health '"status":"ok"'
check /api/v2/ready '"status":"ready"'
check /api/v2/auth/config '"clientId"'
check /api/v2/catalog '"items"'
check /campuses '<div id="root">'
[ "$(curl -sS --max-time 15 -o /dev/null -w "%{http_code}" "$web/api/v2/me")" = 401 ]
check /api/docs-json '"/api/v2/events/{id}/registration"'
check /api/docs-json '"/api/v2/events/{id}/team"'
[ "$(curl -sS --max-time 15 -o /dev/null -w "%{http_code}" "$web/api/v2/me/notices")" = 401 ]
check /api/docs-json '"/api/v2/ready"'
echo "Eigen web, proxy, API and migrated database are ready."
