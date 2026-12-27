#!/usr/bin/env bash
source "$(dirname "$0")/env.sh"
# The read-only in-cluster Git server sees only the rendered release repository.
tag=$(cat "$ATLAS/tag")
revision=${1:-stable}
[[ $revision =~ ^[a-z0-9.-]{1,60}$ ]] || exit 2
fault=false
if [[ ${2:-} == --test-failure ]]; then
  [[ $revision == fault-* ]] || exit 2
  k get rollout api -o json | jq -e '.status.phase == "Healthy" and .status.stableRS != null' >/dev/null
  fault=true
fi
repo="$ATLAS/git/krowd.git"
work="$ATLAS/release"
if [[ ! -d $repo ]]; then git init -q --bare -b main "$repo"; fi
if [[ ! -d $work/.git ]]; then git -c init.defaultBranch=main clone -q "$repo" "$work"; fi
mkdir -p "$work/manifests"
helm template krowd ops/atlas/chart --namespace krowd --set-string tag="$tag" \
  --set fault="$fault" --set-string revision="$revision" >"$work/manifests/app.yaml"
git -C "$work" add manifests/app.yaml
if ! git -C "$work" diff --cached --quiet; then
  git -C "$work" -c user.name='Krowd Atlas' -c user.email=atlas@localhost commit -qm "Deploy $tag ($revision)"
fi
git -C "$work" push -q "$repo" HEAD:main
sed "s/runAsUser: 1000/runAsUser: $(id -u)/" ops/atlas/git.yaml | kubectl -n argocd apply -f -
kubectl -n argocd rollout status deploy/atlas-git --timeout=90s
kubectl apply -f ops/atlas/project.yaml
kubectl apply -f ops/atlas/application.yaml
kubectl -n argocd annotate applications.argoproj.io krowd argocd.argoproj.io/refresh=hard --overwrite
ref=$(git -C "$work" rev-parse HEAD)
kubectl -n argocd wait --for=jsonpath='{.status.sync.revision}'="$ref" application/krowd --timeout=120s
kubectl -n argocd wait --for=jsonpath='{.status.sync.status}'=Synced application/krowd --timeout=120s
