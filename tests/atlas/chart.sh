#!/usr/bin/env bash
source "$(dirname "$0")/../../ops/atlas/env.sh"
ops/atlas/tools.sh helm
for script in ops/atlas.sh ops/atlas/*.sh tests/atlas/*.sh; do bash -n "$script"; done
for script in ops/atlas/chart/*.cjs tests/atlas/*.cjs; do node --check "$script"; done
helm lint ops/atlas/chart
helm lint ops/atlas/chart --set fault=true
stable=$(helm template krowd ops/atlas/chart -s templates/api.yaml)
drill=$(helm template krowd ops/atlas/chart -s templates/api.yaml --set fault=true)
[[ $stable == *apps/api/dist/main.js* && $stable != *"Atlas test release"* ]]
[[ $drill == *"Atlas test release"* && $drill != *secretRef* ]]
