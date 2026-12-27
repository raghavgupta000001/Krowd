#!/usr/bin/env bash
# Linux amd64. Keep Atlas tools and credentials outside the user's default context.
set -euo pipefail
cd "$(dirname "$0")/../.."
mkdir -p .krowd/atlas/bin
cd .krowd/atlas
fetch() {
  local file=$1 digest=$2 url=$3
  if ! echo "$digest  $file" | sha256sum --status -c -; then
    curl --fail --show-error --location --retry 3 --connect-timeout 15 --output "$file.part" "$url"
    echo "$digest  $file.part" | sha256sum -c -
    mv "$file.part" "$file"
  fi
}
[[ $(uname -sm) == 'Linux x86_64' ]] || { echo 'Atlas tools require Linux x86_64'; exit 1; }
fetch helm-v3.19.2-linux-amd64.tar.gz 2114c9dea2844dce6d0ee2d792a9aae846be8cf53d5b19dc2988b5a0e8fec26e \
  https://get.helm.sh/helm-v3.19.2-linux-amd64.tar.gz
tar -xzf helm-v3.19.2-linux-amd64.tar.gz -C bin --strip-components=1 linux-amd64/helm
if [[ ${1:-} == helm ]]; then exit 0; fi
fetch k3d-linux-amd64 dbaa79a76ace7f4ca230a1ff41dc7d8a5036a8ad0309e9c54f9bf3836dbe853e \
  https://github.com/k3d-io/k3d/releases/download/v5.8.3/k3d-linux-amd64
fetch kubectl d25d9b63335c038333bed785e9c6c4b0e41d791a09cac5f3e8df9862c684afbe \
  https://dl.k8s.io/release/v1.33.6/bin/linux/amd64/kubectl
fetch install.yaml bb5398c2f7a5a9cfa5fe221ebef74bd248dd13aafdaf0fd215e6d93cd917bb5b \
  https://raw.githubusercontent.com/argoproj/argo-rollouts/v1.8.3/manifests/install.yaml
fetch core-install.yaml d2877288ad35c9d29ea4a92fe9e1cdef71011a2005b7393f9313e968e1418110 \
  https://raw.githubusercontent.com/argoproj/argo-cd/v3.2.5/manifests/core-install.yaml
install -m755 k3d-linux-amd64 bin/k3d
install -m755 kubectl bin/kubectl
