#!/usr/bin/env bash
source "$(dirname "$0")/env.sh"
umask 077
mkdir -p "$ATLAS/git"
case "${1:-up}" in
  stop) k3d cluster stop "$cluster"; exit ;;
  up) ;;
  *) echo 'Usage: cluster.sh [up|stop]' >&2; exit 2 ;;
esac
if ! docker inspect "$node" &>/dev/null; then
  k3d cluster create "$cluster" --image rancher/k3s:v1.33.6-k3s1 \
    --api-port 127.0.0.1:56443 \
    --port '127.0.0.1:5380:80@loadbalancer' \
    --k3s-arg "--kubelet-arg=eviction-hard=nodefs.available<4Gi,imagefs.available<4Gi,memory.available<300Mi@server:0" \
    --volume "$ATLAS/git:/atlas-git:ro@server:0" \
    --kubeconfig-switch-context=false --kubeconfig-update-default=false --timeout 5m
elif [[ $(docker inspect -f '{{.State.Running}}' "$node") != true ]]; then
  k3d cluster start "$cluster"
fi
k3d kubeconfig get "$cluster" > "$KUBECONFIG.tmp"
mv "$KUBECONFIG.tmp" "$KUBECONFIG"
k wait --for=condition=Ready nodes --all --timeout=180s
kubectl create namespace krowd --dry-run=client -o yaml | kubectl apply -f -
