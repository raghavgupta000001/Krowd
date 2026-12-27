#!/usr/bin/env bash
source "$(dirname "$0")/env.sh"
image=grafana/grafana:12.1.1
if ! docker exec "$node" ctr -n k8s.io images ls -q | grep -Fx "docker.io/$image" >/dev/null; then
  docker image inspect "$image" >/dev/null 2>&1 || docker pull "$image"
  docker save "$image" | docker exec -i "$node" ctr -n k8s.io images import --platform linux/amd64 -
fi
# Reuse Pulse's Prometheus panels. The local cluster does not run Loki or Jaeger.
jq '.panels |= map(select(.datasource.uid == "krowd-prom")) |
  .panels += [{id:99, title:"Ready API targets by revision", type:"timeseries",
    gridPos:{x:0,y:40,w:24,h:8}, datasource:{type:"prometheus",uid:"krowd-prom"},
    targets:[{refId:"A",expr:"sum by(revision) (up{job=\"api\"})",legendFormat:"{{revision}}"}]}]' \
  ops/pulse/dashboards/pulse.json >"$ATLAS/pulse.json"
k create configmap grafana --from-file="$ATLAS/pulse.json" \
  --from-file=provider.yaml=ops/pulse/provisioning/dashboards/krowd.yaml \
  --from-literal=datasource.yaml='apiVersion: 1
datasources:
  - name: Prometheus
    uid: krowd-prom
    type: prometheus
    url: http://metrics:9090
    access: proxy
    isDefault: true' --dry-run=client -o yaml | k apply -f -
k apply -f - <<YAML
apiVersion: apps/v1
kind: Deployment
metadata: {name: grafana}
spec:
  replicas: 1
  selector:
    matchLabels: {app: grafana}
  template:
    metadata:
      labels: {app: grafana}
    spec:
      automountServiceAccountToken: false
      containers:
        - name: grafana
          image: $image
          imagePullPolicy: Never
          resources:
            requests: {cpu: 30m, memory: 128Mi}
            limits: {memory: 384Mi}
          env:
            - {name: GF_AUTH_ANONYMOUS_ENABLED, value: "true"}
            - {name: GF_AUTH_ANONYMOUS_ORG_ROLE, value: Viewer}
            - {name: GF_SECURITY_DISABLE_INITIAL_ADMIN_CREATION, value: "true"}
            - {name: GF_ANALYTICS_REPORTING_ENABLED, value: "false"}
            - {name: GF_ANALYTICS_CHECK_FOR_UPDATES, value: "false"}
            - {name: GF_DASHBOARDS_DEFAULT_HOME_DASHBOARD_PATH, value: /etc/krowd/pulse.json}
          readinessProbe:
            httpGet: {path: /api/dashboards/uid/krowd-pulse, port: 3000}
            periodSeconds: 3
          volumeMounts:
            - {name: config, mountPath: /etc/krowd/pulse.json, subPath: pulse.json}
            - {name: config, mountPath: /etc/grafana/provisioning/dashboards/krowd.yaml, subPath: provider.yaml}
            - {name: config, mountPath: /etc/grafana/provisioning/datasources/krowd.yaml, subPath: datasource.yaml}
      volumes:
        - name: config
          configMap: {name: grafana}
YAML
k scale deploy/grafana --replicas=1
trap 'k scale deploy/grafana --replicas=0' EXIT
k rollout status deploy/grafana --timeout=120s
echo 'Open http://127.0.0.1:5301/d/krowd-pulse/krowd-pulse'
k port-forward --address 127.0.0.1 deploy/grafana 5301:3000
