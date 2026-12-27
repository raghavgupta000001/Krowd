#!/bin/sh
# Loopback-only development stack. Keep monitoring separate from the ngrok project.
set -eu
cd "$(dirname "$0")/.."
umask 077
mkdir -p .krowd
file=.krowd/pulse.env
if [ ! -s "$file" ]; then
  key=$(openssl genpkey -algorithm ED25519 -outform DER | openssl base64 -A)
  test -n "$key"
  printf 'EDGE_SIGNING_KEY=%s\nPULSE_PASSWORD=%s\nJWT_SECRET=%s\n' "$key" "$(openssl rand -hex 24)" "$(openssl rand -hex 48)" > "$file"
fi
exec docker compose --env-file "$file" -p krowd-pulse -f docker-compose.yml -f compose.surge.yaml -f compose.pulse.yaml "$@"
