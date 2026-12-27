#!/usr/bin/env bash
source "$(dirname "$0")/atlas/env.sh"

verify() {
  kubectl -n kube-system rollout status deploy/traefik --timeout=180s
  kubectl -n argocd wait --for=jsonpath='{.status.sync.status}'=Synced application/krowd --timeout=180s
  k wait --for=jsonpath='{.status.phase}'=Healthy rollout/api --timeout=180s
  k rollout status deployment/web --timeout=180s
  k rollout status deployment/kafka --timeout=180s
  k rollout status deployment/surge --timeout=180s
  for i in {1..80}; do
    if curl -fs --max-time 3 http://127.0.0.1:5380/api/v2/ready >/dev/null &&
      curl -fs --max-time 3 http://127.0.0.1:5380/api/v2/health/live | jq -e '.live == true' >/dev/null &&
      k exec deploy/metrics -- wget -qO- 'http://localhost:9090/api/v1/query?query=up' 2>/dev/null |
        jq -e '[.data.result[]|select(.metric.job=="api" and .value[1]=="1")]|length>=2' >/dev/null; then
      KROWD_STATIC_GATEWAY=1 KROWD_WEB_URL=http://127.0.0.1:5380 ./tests/smoke.sh
      echo 'Atlas is ready at http://127.0.0.1:5380/dashboard'
      return
    fi
    sleep 2
  done
  echo 'The router, live feed or API metrics did not become ready.' >&2
  return 1
}

case "${1:-status}" in
  up)
    ops/atlas/tools.sh
    ops/atlas/cluster.sh
    ops/atlas/images.sh
    ops/atlas/controllers.sh
    ops/atlas/data.sh
    ops/atlas/migrate.sh
    ops/atlas/promote.sh
    verify ;;
  start)
    [[ -f "$ATLAS/tag" ]] && docker inspect "$node" &>/dev/null || { echo 'Run ./ops/atlas.sh up first.'; exit 1; }
    ops/atlas/cluster.sh
    verify ;;
  stop) ops/atlas/cluster.sh stop ;;
  status)
    k get pods,rollout,hpa
    kubectl -n argocd get application krowd
    k get analysisruns ;;
  check) verify ;;
  scale) tests/atlas/scale.sh ;;
  register) node tests/atlas/register.cjs ;;
  drift)
    kubectl -n argocd wait --for=jsonpath='{.status.sync.status}'=Synced application/krowd --timeout=60s
    k scale deployment/web --current-replicas=1 --replicas=2
    k wait --for=jsonpath='{.spec.replicas}'=1 deployment/web --timeout=120s
    echo 'Argo CD restored the single web replica from Git.' ;;
  canary) ops/atlas/promote.sh "release-$(date +%s)" ;;
  rollback) tests/atlas/rollback.sh ;;
  grafana) ops/atlas/grafana.sh ;;
  metrics) k port-forward --address 127.0.0.1 svc/metrics 59091:9090 ;;
  *) echo 'Usage: ./ops/atlas.sh up|start|stop|status|check|metrics|grafana|scale|register|drift|canary|rollback' >&2; exit 2 ;;
esac
