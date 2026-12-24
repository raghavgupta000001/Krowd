# Operating Krowd locally

## Read the dashboard

Sign in as **Platform owner**, open the account menu and select **Operations**. The local [demo](development.md#try-krowd-without-google) supports this role. The owner-only endpoint is `GET /api/v2/operations`. A college admin cannot inspect other colleges' traffic.

- Five one-minute counters cover the current minute and the previous four. They reset on API restart. Requests include 4xx responses. Slow responses took at least one second. Failures are HTTP 5xx. Rate limits are HTTP 429. Aborted requests closed early. Some categories overlap.
- Counts belong to the API process answering the request. Completed requests exclude probes, the operations endpoint and event streams. Active requests include streams. A load balancer may return different processes on successive polls.
- The pending count comes from PostgreSQL and covers all events waiting for a Kafka acknowledgement. Repeated changes to an event replace its pending revision. Age measures time since the oldest pending revision changed. A continuously changing event can have a small age during a long outage.
- Alerts appear for service disconnects, pending revisions at least 30 seconds old when streaming is enabled, or any 5xx in the window. The page polls every 15 seconds while visible. It does not send external alerts or retain long-term history.

## Diagnose an incident

Run these from the repository root.

```sh
docker compose ps
curl -i http://127.0.0.1:3100/api/v2/health
curl -i http://127.0.0.1:3100/api/v2/ready
curl -i http://127.0.0.1:3100/api/v2/health/live
docker compose logs --tail=80 api db redis kafka
```

| Symptom | First action |
| --- | --- |
| Health fails | Check API startup logs, available memory and disk space. |
| Health succeeds but readiness returns 503 | Check PostgreSQL, migrations and connection pool pressure. During shutdown, wait for the replacement API. The owner page also needs database access to validate the session. |
| Redis is disconnected | Check the Redis container and connection settings. Local admission remains active. Distributed throttling and dashboard updates need Redis. |
| Kafka is disconnected | Check the broker and listener addresses. Committed bookings remain valid. Let the worker relay outstanding changes when connectivity returns. |
| Counts stop changing | Check the affected event directly. Compare pending revisions with the live feed. Zero pending means the broker accepted the updates. A consumer may still be catching up. |
| A request fails | Find its response header `X-Request-Id` in API logs. Slow responses and server errors log the matched route template, method, code and elapsed milliseconds. |

The API has a 768 MiB Compose limit, a 25-connection database pool and three rotating 10 MiB log files. Incoming headers have a 15-second deadline and request bodies have 30 seconds. These limits concern receiving requests. A shutdown rejects new work, closes event streams and gives active requests up to 12 seconds to drain before closing dependencies. The process has a 25-second deadline within Compose's 30-second grace period. After an interrupted registration, check its status before retrying.

## Back up and verify

Use Node 24 and the running Compose database. The command reads the API database name from Compose configuration, including a root `.env` override. Keep configuration consistent with the running API.

```sh
backup=$(./ops/database.sh backup)
echo "$backup"
./ops/database.sh verify "$backup"
```

The directory in `backups/` contains a PostgreSQL custom archive of the public schema and a checksum. Temporary schemas, Redis and Kafka are excluded. The archive contains private data and credentials. The checksum detects accidental damage. Restore only your own trusted archives. Store encrypted copies outside the host and control access. This local workflow does not schedule backups, encrypt archives or manage retention. A partial file indicates an interrupted backup.

Verification checks the checksum and actually restores into a fresh database. It checks migration state, capacity and scan ownership, reports counts and drops that temporary database. The separate `./tests/restore.sh` drill seeds an isolated database with a confirmed booking and a scan, checks session revocation and rejects a damaged file.

## Recover into a separate database

A backup only recovers changes through its snapshot time. Pause writes and preserve newer records for reconciliation before switching. First inspect the restored counts. The following command leaves the running API on its original database.

```sh
restored=$(./ops/database.sh restore "$backup")
echo "$restored"
```

The restored database clears sessions to avoid reactivating revoked credentials. It marks stored live revisions pending. For a deliberate cutover, set `KROWD_DATABASE` and `LIVE_SCOPE` in the root `.env` to the printed database name. A fresh scope separates Kafka and Redis data from the old timeline. Recreate both containers and verify service health.

```sh
docker compose up -d --force-recreate --wait api web
./tests/smoke.sh
```

Sign in again, verify the roster and test an entry and exit on a test event. Keep the original database intact. To roll back before accepting writes, restore the previous two settings and repeat the recreate and smoke commands. If both databases took writes, reconcile them first.

## Repeat failure drills

After [building the workspace](development.md#work-on-the-code), run `node tests/recovery.cjs`. Temporary loopback proxies isolate one API's connections. The test starts with Kafka bootstrap blocked, disconnects Redis during registration and interrupts PostgreSQL access. It verifies that the pending update reaches the dashboard, seat limits hold, readiness recovers and a replay creates no duplicate. It leaves the shared services running.

See [load measurements](flash.md#reproduce-the-load-test) for the separate burst and scanner tests.
