#!/usr/bin/env bash
source "$(dirname "$0")/../../ops/atlas/env.sh"
# Use only an idle, local demo cluster. Intentionally returns HTTP 503 to some requests.
rollout=$(k get rollout api -o json)
[[ $(jq -r '.status.phase' <<<"$rollout") == Healthy ]]
before=$(jq -r '.status.stableRS' <<<"$rollout")
revision=$(jq -r '.spec.template.metadata.annotations["krowd.local/revision"]' <<<"$rollout")
[[ $(jq -r '.spec.template.spec.containers[0].image' <<<"$rollout") == "krowd/api:$(cat "$ATLAS/tag")" ]]
node tests/atlas/probe.cjs &
probe=$!
restore() {
  kill "$probe" 2>/dev/null || true
  wait "$probe" || true
  ops/atlas/release.sh "$revision"
  k wait --for=jsonpath='{.status.phase}'=Healthy rollout/api --timeout=120s
}
trap restore EXIT
ops/atlas/release.sh "fault-$(date +%s)" --test-failure
k wait --for=jsonpath='{.spec.weighted.services[1].weight}'=10 traefikservice/api-traffic --timeout=120s
k wait --for=jsonpath='{.status.phase}'=Degraded rollout/api --timeout=120s
k wait --for=jsonpath='{.spec.weighted.services[1].weight}'=0 traefikservice/api-traffic --timeout=60s
after=$(k get rollout api -o json)
jq -e --arg hash "$before" '.status.stableRS==$hash and .status.abort==true' <<<"$after"
hash=$(jq -r '.status.currentPodHash' <<<"$after")
k get analysisrun -o json | jq -e --arg hash "$hash" '
  .items | any((.metadata.name | startswith("api-"+$hash+"-")) and .status.phase=="Failed" and .status.metricResults[0].measurements[0].value=="[1]")'
curl -fsS http://127.0.0.1:5380/api/v2/catalog | jq -e '.items|length>0'
echo "Prometheus rejected candidate $hash. Stable revision $before is serving all traffic again."
