#!/usr/bin/env bash
source "$(dirname "$0")/env.sh"
node tests/atlas/probe.cjs &
probe=$!
trap 'kill "$probe" 2>/dev/null || true; wait "$probe" || true' EXIT
ops/atlas/release.sh "${1:-stable}"
# Kubernetes can still report the previous revision as Healthy just after sync.
for i in {1..100}; do
  current=$(k get rollout api -o json) || { sleep 3; continue; }
  if jq -e '.status.phase=="Degraded" and .status.abort==true and (.status.observedGeneration|tostring)==(.metadata.generation|tostring)' <<<"$current" >/dev/null; then
    jq -r '.status.message' <<<"$current" >&2
    exit 1
  fi
  if jq -e '
    .status.phase=="Healthy" and .status.currentPodHash==.status.stableRS and
    (.status.observedGeneration|tostring)==(.metadata.generation|tostring)
  ' <<<"$current" >/dev/null; then
    k get rollout api
    exit 0
  fi
  sleep 3
done
k get rollout api -o json | jq '.status|{message,phase,conditions}'
exit 1
