#!/usr/bin/env bash
source "$(dirname "$0")/../../ops/atlas/env.sh"
# Keep the generator on the host so its CPU is excluded from the API's HPA.
docker image inspect grafana/k6:1.3.0 &>/dev/null || docker pull grafana/k6:1.3.0
k wait --for=jsonpath='{.status.phase}'=Healthy rollout/api --timeout=180s
k wait --for=jsonpath='{.status.readyReplicas}'=2 rollout/api --timeout=180s
k get hpa api
k get rollout api
docker run --rm -i --network host grafana/k6:1.3.0 run --quiet - <<'JS' &
import http from 'k6/http'
export const options = {
  scenarios: { catalog: {executor:'constant-arrival-rate',rate:55,timeUnit:'1s',duration:'75s',preAllocatedVUs:12,maxVUs:30} },
  thresholds:{http_req_failed:['rate<0.01'],dropped_iterations:['count==0']},
  discardResponseBodies:true,
}
export default function () {
  http.get('http://127.0.0.1:5380/api/v2/catalog', {timeout:'4s'})
}
JS
pid=$!
k wait --for=jsonpath='{.status.readyReplicas}'=3 rollout/api --timeout=90s
k get hpa api
k get rollout api
wait "$pid"
k wait --for=jsonpath='{.status.readyReplicas}'=2 rollout/api --timeout=210s
k get hpa api
k get rollout api
