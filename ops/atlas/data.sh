#!/usr/bin/env bash
source "$(dirname "$0")/env.sh"
umask 077
if [[ ! -f "$ATLAS/password" ]]; then
  openssl rand -hex 24 | tr -d '\n' >"$ATLAS/password"
fi
if [[ ! -f "$ATLAS/api.env" ]]; then
  {
    printf 'DATABASE_URL=postgresql://krowd:%s@db:5432/krowd?connection_limit=12&pool_timeout=5\n' "$(cat "$ATLAS/password")"
    printf 'JWT_SECRET=%s\n' "$(openssl rand -hex 48)"
    printf 'EDGE_SIGNING_KEY=%s\n' "$(openssl genpkey -algorithm ED25519 -outform DER | openssl base64 -A)"
  } > "$ATLAS/api.env"
fi
k create secret generic database --from-file=password="$ATLAS/password" --dry-run=client -o yaml | k apply --server-side -f -
k create secret generic api --from-env-file="$ATLAS/api.env" --dry-run=client -o yaml | k apply --server-side -f -
helm template krowd ops/atlas/chart -s templates/storage.yaml -s templates/data.yaml | k apply -f -
for name in db kafka redis; do k rollout status "deploy/$name" --timeout=240s; done
