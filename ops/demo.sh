#!/usr/bin/env bash
# Use the running Pulse data services if they already own the local ports.
set -euo pipefail
cd "$(dirname "$0")/.."
if curl -fs --max-time 3 http://127.0.0.1:5190/demo | grep -q 'Choose a test account'; then
  echo 'Already running at http://127.0.0.1:5190/demo'
  exit 0
fi
if [[ -z ${COMPOSE_PROJECT_NAME:-} ]] && docker ps --filter label=com.docker.compose.project=krowd-pulse --format '{{.Label "com.docker.compose.service"}}' | grep -qx db; then
  export COMPOSE_PROJECT_NAME=krowd-pulse
fi
docker compose up -d --wait db redis kafka
corepack pnpm install --frozen-lockfile
corepack pnpm db:generate
corepack pnpm build
exec node tests/local-demo.cjs --forecast-demo
