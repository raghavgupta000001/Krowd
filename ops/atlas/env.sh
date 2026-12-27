# Sourced by Atlas scripts. Never operate on the default kubectl context.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
export ATLAS="$PWD/.krowd/atlas"
export PATH="$ATLAS/bin:$PATH" KUBECONFIG="$ATLAS/config"
export DOCKER_API_VERSION=${DOCKER_API_VERSION:-1.44}
cluster=krowd-atlas
node=k3d-$cluster-server-0
k() { kubectl --context=k3d-krowd-atlas -n krowd "$@"; }
