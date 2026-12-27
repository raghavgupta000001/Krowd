# Krowd Atlas

Atlas runs Krowd on a single Kubernetes node inside Docker. You can watch the API grow from two replicas to three, remove a pod during registration and see a broken release lose traffic. Everything runs on your computer, including Git, monitoring and the load generator.

## Start the demo

Use Linux x86-64 with Docker Engine, Bash, Node.js 24, Git, jq, curl, OpenSSL, tar and sha256sum. Run the commands from the repository root as a user with Docker access. Allow several GB of free RAM and disk space for the cluster, Docker builds and imported images. Stop the separate Pulse Compose stack if memory is tight.

```sh
./ops/atlas.sh up
./ops/atlas.sh status
./ops/atlas.sh check
```

Open [Krowd on port 5380](http://127.0.0.1:5380/dashboard). The check waits for Traefik, the Git release, API replicas, web, Kafka, Surge, the live feed and Prometheus targets, then exercises the web and API routes. The sample catalog works without signing in. The registration drill creates its own temporary sessions.

The first setup needs internet access for tools, packages and images. To prepare for a disconnected demo, also run `docker pull grafana/k6:1.3.0` and start Grafana once while online. Keep the Docker cache and the cluster. No cloud account, card, remote registry or GitHub credentials are required.

| Command | Effect |
| --- | --- |
| `./ops/atlas.sh stop` | Stop the k3d cluster to free memory. |
| `./ops/atlas.sh start` | Resume the same cluster and check readiness without rebuilding. |
| `./ops/atlas.sh grafana` | Open the [Pulse panels](http://127.0.0.1:5301/d/krowd-pulse/krowd-pulse) in a browser once the terminal prints the link. Ctrl+C stops forwarding and scales Grafana to zero. |
| `./ops/atlas.sh metrics` | Forward [Prometheus](http://127.0.0.1:59091) until Ctrl+C. Try `sum by (revision) (up{job="api"})`. |

The app, Kubernetes API (56443) and dashboard forwards bind to loopback. Keep them private. Atlas stores its own kubeconfig, database password and signing keys in the ignored `.krowd/atlas/` directory. Keep that directory private and in place. PostgreSQL and Kafka use node-local volumes. Deleting the cluster can destroy the data.

## Run a drill

Run one drill at a time on an idle demo cluster. Use a second terminal for `watch -n 3 ./ops/atlas.sh status`. Wait for two ready API pods and a numeric HPA CPU reading before starting a load test.

| Command | What to watch |
| --- | --- |
| `./ops/atlas.sh scale` | k6 schedules 55 catalog reads per second for 75 seconds. The test waits for two, three and then two ready replicas. |
| `./ops/atlas.sh register` | After at least 30 bookings, the test deletes one API pod. It checks all 400 outcomes against PostgreSQL, verifies a replacement pod and removes the temporary data. |
| `./ops/atlas.sh drift` | The script sets the web deployment to two replicas. Argo CD restores the one replica specified in Git. |
| `./ops/atlas.sh canary` | A new revision of the same API image receives 10%, then 50%, then all API traffic as its checks pass. |
| `./ops/atlas.sh rollback` | **Intentionally serves HTTP 503 to some requests.** A synthetic candidate passes readiness but fails catalog requests. The test verifies that Argo Rollouts returns traffic to the original revision and then restores the good manifest in local Git. |

A failed AnalysisRun remains visible after the rollback drill. Verify that the current application reads **Synced** and **Healthy**. If the drill was interrupted before cleanup, run `./ops/atlas.sh canary` to submit a healthy revision and then `./ops/atlas.sh check`.

## Results from one local run

| Test | Observed result |
| --- | --- |
| Catalog load | 4,126 requests, zero failed requests, zero dropped iterations and 29.25 ms p95 latency. Ready replicas went from 2 to 3 to 2. |
| Registration during pod loss | 32 virtual users. The pod was deleted after 38 bookings. All 400 students received outcomes, with 100 confirmed and 300 waitlisted. A replacement was ready when checked 21 seconds after deletion. |
| Successful rollout | Both analysis stages passed. All 1,551 recorded catalog probes returned HTTP 200. |
| Faulty rollout | 524 probes returned HTTP 200 and 32 returned HTTP 503. Analysis rejected the candidate at the 10% stage. Traefik restored 100% of traffic to the stable revision. |
| Restart | The same nine sample event IDs were present before and after a cluster stop and start. |

The registration run needed **666 HTTP attempts**, including **266 failed attempts**. [The client](../tests/registration.k6.js) reuses an idempotency key for retries. The database held exactly one booking per student and no oversold seats. The attempt counts include retryable responses during the burst and do not isolate the effect of pod loss. Performance and CPU scaling depend on the host.

## How a release works

1. [The launcher](../ops/atlas.sh) creates an isolated k3d cluster, builds images tagged with the current Git commit and imports them into the node's containerd image store. Run `up` again after committing code changes to build a new release.
2. The bootstrap scripts install Argo CD Core and Argo Rollouts, prepare storage and secrets, start PostgreSQL, Redis and Kafka, and run a migration Job before seeding the catalog. Use backward-compatible migrations. Switching traffic back leaves the database schema in place.
3. [The release script](../ops/atlas/release.sh) renders [the Helm chart](../ops/atlas/chart) and pushes the manifests to a separate local repository at `.krowd/atlas/git/krowd.git`. Argo CD reads that repository through a read-only Git service. It reconciles changes in the Krowd namespace while leaving API replica counts to the autoscaler and traffic weights to Rollouts.
4. The horizontal pod autoscaler targets 65% of the 300m CPU request per API pod, with a 45-second scale-down stabilization window. A release may temporarily run extra pods while both revisions serve requests.
5. [Prometheus](../ops/atlas/chart/templates/monitor.yaml) scrapes ready API pods every three seconds. Each canary stage waits 24 seconds and checks the candidate twice, ten seconds apart. Each 20-second window needs at least ten estimated requests and an error rate below 5%. Missing samples prevent promotion.

To inspect the cluster directly in a dedicated shell, run

```sh
export PATH="$PWD/.krowd/atlas/bin:$PATH"
export KUBECONFIG="$PWD/.krowd/atlas/config"
kubectl -n krowd get rollout,hpa,analysisruns
kubectl -n krowd get events --sort-by=.lastTimestamp
kubectl -n argocd get application krowd
```

[GitHub Actions](../.github/workflows/checks.yml) runs [script and Helm checks](../tests/atlas/chart.sh) for normal and faulty releases. Live drills run locally. A single node can demonstrate pod replacement and traffic recovery. Host failure, replicated storage, cloud provisioning with OpenTofu and distribution through GHCR remain outside this local setup.
