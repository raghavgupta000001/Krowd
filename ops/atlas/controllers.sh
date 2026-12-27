#!/usr/bin/env bash
source "$(dirname "$0")/env.sh"
for ns in argo-rollouts argocd; do
  kubectl create namespace "$ns" --dry-run=client -o yaml | kubectl apply -f -
done
# Allow the imported images to start offline. The upstream Rollouts manifest uses latest.
sed -e 's|argoproj/argo-rollouts:latest|argoproj/argo-rollouts:v1.8.3|g' \
    -e '/image: quay.io\/argoproj\/argo-rollouts:/a\        args: ["--traefik-api-group=traefik.io","--traefik-api-version=traefik.io/v1alpha1"]' \
    -e 's/imagePullPolicy: Always/imagePullPolicy: IfNotPresent/g' "$ATLAS/install.yaml" |
  kubectl apply --server-side -n argo-rollouts -f -
sed -e 's|public.ecr.aws/docker/library/redis:8.2.2-alpine|redis:7.4-alpine|g' \
    -e 's/imagePullPolicy: Always/imagePullPolicy: IfNotPresent/g' "$ATLAS/core-install.yaml" |
  kubectl apply --server-side -n argocd -f -
# Core mode omits the API server that would normally initialize this signing key.
if ! kubectl -n argocd get secret argocd-secret -o json | jq -e '.data["server.secretkey"] != null' >/dev/null; then
  openssl rand -hex 32 | kubectl -n argocd create secret generic argocd-secret \
    --from-file=server.secretkey=/dev/stdin --dry-run=client -o yaml | kubectl apply --server-side --field-manager=atlas-key -f -
fi
kubectl -n argo-rollouts rollout status deploy/argo-rollouts --timeout=180s
kubectl -n argocd rollout status deploy/argocd-repo-server --timeout=180s
kubectl -n argocd rollout status statefulset/argocd-application-controller --timeout=180s
kubectl wait --for=create crd/traefikservices.traefik.io --timeout=300s
kubectl wait --for=condition=Established crd/traefikservices.traefik.io --timeout=180s
