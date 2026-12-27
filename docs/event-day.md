# Krowd on event day

Use this setup to run a shared waiting room, verify signed passes at a disconnected gate and diagnose slow requests. Everything runs on one development machine. Two NestJS replicas sit behind Nginx. PostgreSQL, Redis, Kafka and the Go waiting room each have a single instance.

## Start the stack

Use Docker Compose 2.24.4 or later, OpenSSL, curl and Node 24. Run from the repository root. Stop the default development stack with `docker compose down` first if it owns the same ports. The Pulse project has its own database volume.

```sh
./ops/pulse.sh up -d --build --wait --wait-timeout 180
./ops/pulse.sh exec -T db psql -v ON_ERROR_STOP=1 -U krowd -d krowd < tests/demo.sql
./tests/smoke.sh
node tests/pulse.cjs
```

Open [Krowd](http://127.0.0.1:5180/dashboard) and [Grafana](http://127.0.0.1:5300/d/krowd-pulse/krowd-pulse). The seed adds public events and skips existing sample campuses. Personal actions still require [account setup](development.md). The Pulse check generates catalog traffic and sends a synthetic waiting room request in an isolated scope. It checks both metrics targets, the dashboard, alert rules, Loki logs and the linked NestJS and Go trace.

The [launcher](../ops/pulse.sh) generates shared API secrets and a Grafana admin password in `.krowd/pulse.env`. Keep this file private and retain it across restarts. Grafana allows local viewers without login. Keep the entire monitoring stack on loopback and use the [separate sharing setup](ngrok.md) for public demos.

```sh
./ops/pulse.sh ps
./ops/pulse.sh logs --tail=50 api surge
./ops/pulse.sh down
```

The last command releases the containers and keeps the named data volumes.

## Surge

When `SURGE_ADDR` is configured, authenticated registration requests go through the [gRPC client](../apps/api/src/surge.ts) to [Go](../services/surge/main.go). Keep this internal service on a trusted network. The [Redis script](../services/surge/queue.lua) ranks one waiting place per account per event and admits work in groups of up to 16 active leases. The queue holds up to 10,000 places per event. Abandoned places and leases expire after 30 seconds. Polling an existing place does not consume a new rate-limit token.

A busy request returns HTTP 429 with `Retry-After` and, when ranked, `X-Queue-Position`. The browser retries with the same idempotency key. Queue position is an estimate. Requests can finish in a different order within an admitted group. Only the [PostgreSQL transaction](../apps/api/src/seats.ts) can confirm a seat or put the party on the event waitlist.

If Surge loses Redis or is unreachable, the API pauses new admissions with HTTP 503. Three consecutive errors open a circuit for three seconds before the next attempt. Omitting `SURGE_ADDR` selects the [default admission path](flash.md) at startup.

## Edge

Use the [regular Flutter app](../apps/mobile/README.md) with an assigned staff account. The preview APK only simulates the check-in flow.

1. While online, open the event and tap **Offline entry**. Enter a gate name such as **North** and tap **Download or refresh roster**. The staff permit expires after 12 hours or at the event's end, whichever comes first.
2. Disconnect and tap **Scan IN**. Use the signed QR on a confirmed student's web registration. Edge verifies the Ed25519 signature, event, roster membership and local status. A profile QR alone cannot authorize offline admission.
3. Try a second entry on the same device, then **Scan OUT**. If the app restarts with a valid session, use **Offline entry** on the duty roster to reopen saved events.
4. Reconnect and tap **Sync saved scans**. Keep Edge open until pending scans reach zero. It retries every 30 seconds while open and on resume. Upload promptly. The server allows up to 24 hours after permit expiry for scans captured during its validity.
5. Use **Review conflicts** with the organizer, then refresh the roster. The organizer's gate counts reflect synced receipts only.

**Offline entry is provisional.** Two disconnected phones can accept the same pass. Assign attendees to specific gates during an outage. The [server](../apps/api/src/edge.ts) checks staff access, permit, booking, scan version and dependencies under an event lock. Replaying the same request returns its saved receipt. A conflicting entry and a dependent exit cannot overwrite a newer attendance record.

The [phone](../apps/mobile/lib/services/edge.dart) stores pending payloads and snapshot metadata encrypted with AES-GCM using a key from secure storage. SQLite also holds unencrypted roster digests, statuses and gate labels. Use trusted devices. Both API replicas must share a stable `EDGE_SIGNING_KEY` (base64-encoded Ed25519 PKCS#8 DER). The Pulse and share launchers persist it. A standalone API without this setting generates a temporary key, so previously signed passes and permits fail verification after restart.

## Pulse

| Observation | Where to investigate |
| --- | --- |
| Registrations slow down | Compare request p95 and admission outcomes in [Grafana](http://127.0.0.1:5300/d/krowd-pulse/krowd-pulse). Check the waiting room circuit in the owner operations page. |
| Live totals stop changing | Check the feed, Kafka lag and pending outbox metrics. Inspect [Prometheus targets](http://127.0.0.1:59090/targets) for two healthy API instances. |
| A request crosses services | Find a `krowd-api` trace in [Jaeger](http://127.0.0.1:16686) and inspect the `krowd-surge` spans. Search Grafana's Loki logs for the same trace ID. |
| A gate reports rejected scans | Review the event's gate totals and check the corresponding device's conflict list. |

The [four alert rules](../ops/pulse/alerts.yml) cover API availability, live updates, gate conflicts and registration availability. [Alertmanager](http://127.0.0.1:59093) receives alerts locally. No external notification destination is configured.

## Load and recovery tests

One local run used two NestJS instances in **one Node process** with real PostgreSQL, Redis, Kafka and a loopback Go service. The harness uses a temporary database schema and isolated event scope. It bypasses the Docker router. Concurrency here counts active clients, not total accounts.

| Workload | Clients | Duration | Completed per second | p50 | p95 | p99 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 10,000 registrations | 48 | 463.01 s | 21.6 | 2,171 ms | 2,711 ms | 3,520 ms |
| 2,500 online check-ins | 8 | 50.97 s | 49.0 | 140 ms | 257 ms | 302 ms |

Exactly 2,500 registrations were confirmed and 7,500 waitlisted. Registration latency includes 10,019 retries. The final live totals arrived 154 ms after registration and 85 ms after check-in. These measurements describe one development run and leave room to reduce retry traffic. They do not establish production capacity or offline camera throughput.

To reproduce with the stack running, install Go 1.25 and use two terminals from the repository root. In the first, build the workspace and start a loopback copy of Surge for the test harness.

```sh
corepack pnpm install --frozen-lockfile
corepack pnpm db:generate
corepack pnpm build
(cd services/surge && go build -o ../../.krowd/surge .)
REDIS_URL=redis://127.0.0.1:56379 .krowd/surge
```

In the second, run a small check first. The k6 drill uses Docker host networking on Linux.

```sh
export TEST_SURGE_ADDR=127.0.0.1:50051
node tests/flash.cjs 100 48 8
node tests/surge-k6.cjs
node tests/surge-recovery.cjs "$PWD/.krowd/surge"
node tests/flash.cjs 10000 48 8
```

The [k6 drill](../tests/surge-k6.cjs) retires one API after at least 30 registrations. In a local run, six of 206 HTTP attempts failed, and retries completed all 200 bookings with 50 confirmed and 150 waitlisted. The [Redis drill](../tests/surge-recovery.cjs) interrupts a separate Surge instance's connection and checks recovery without duplicate bookings. Stop the first terminal's Go process with Ctrl+C when finished.
