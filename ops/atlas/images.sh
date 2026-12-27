#!/usr/bin/env bash
source "$(dirname "$0")/env.sh"
# Use the existing Docker cache. Save directly to containerd without a second tar archive.
tag=${1:-$(git rev-parse --short=12 HEAD)}
[[ $tag =~ ^[a-z0-9][a-z0-9.-]{0,62}$ && $tag != latest ]] || exit 2
docker build --target api -t "krowd/api:$tag" .
docker build --target gateway -t "krowd/web:$tag" .
docker build -t "krowd/surge:$tag" services/surge
docker build -f ops/atlas/Git.Dockerfile -t krowd/git:2.49.1 ops/atlas
for image in postgres:17-bookworm redis:7.4-alpine apache/kafka:3.9.1 prom/prometheus:v3.5.0 \
    quay.io/argoproj/argo-rollouts:v1.8.3 quay.io/argoproj/argocd:v3.2.5 \
    krowd/git:2.49.1 krowd/{web,surge,api}:"$tag"; do
  docker image inspect "$image" >/dev/null 2>&1 || docker pull "$image"
  docker save "$image" | docker exec -i "$node" ctr -n k8s.io images import --platform linux/amd64 -
done
printf '%s\n' "$tag" >"$ATLAS/tag"
