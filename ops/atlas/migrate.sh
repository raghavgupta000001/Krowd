#!/usr/bin/env bash
source "$(dirname "$0")/env.sh"
tag=$(cat "$ATLAS/tag")
job="migrate-$(date +%s)"
k create -f - <<YAML
apiVersion: batch/v1
kind: Job
metadata: {name: $job}
spec:
  ttlSecondsAfterFinished: 3600
  backoffLimit: 1
  template:
    spec:
      automountServiceAccountToken: false
      restartPolicy: Never
      containers:
        - name: migrate
          image: krowd/api:$tag
          imagePullPolicy: Never
          command: ["pnpm","db:migrate"]
          env:
            - name: DATABASE_URL
              valueFrom:
                secretKeyRef: {name: api, key: DATABASE_URL}
YAML
k wait --for=condition=Complete "job/$job" --timeout=150s || { k logs "job/$job"; exit 1; }
k exec -i deploy/db -- psql -v ON_ERROR_STOP=1 -U krowd -d krowd <tests/demo.sql
