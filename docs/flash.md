# Flash registration

A seat becomes final when PostgreSQL commits the booking. The response includes the outcome. The dashboard may follow a little later. A browser that submits at opening time has no guaranteed place until the server accepts the request.

The following steps describe the default stack. Enabling [Surge](event-day.md#surge) replaces the first step with a shared queue. Registration then pauses during a waiting room or Redis outage. The booking transaction and live update path stay the same.

## Request path

1. After authentication, an API process allows 16 registration operations per event to compete for Redis leases. Up to 48 additional callers per event wait in arrival order for at most 2.5 seconds, with one waiting request per user and 256 waiters across the process. A disconnect releases a waiting place. A full queue or expired wait returns 429. Redis grants up to 16 concurrent registration mutations per event across API replicas. Each lease expires after 30 seconds if the process dies. One account can make 20 attempts per event in a ten-second window. Busy requests receive HTTP 429 with a Retry-After header.
2. The web client reuses one idempotency key. For one-second backoffs it adds up to half a second of random delay, with up to 12 retries for joins and team submissions and two for other registration changes. If retries run out, check registration status before trying again.
3. PostgreSQL locks the event, validates the request and assigns all members of a booking together. Waitlist order follows committed booking IDs. Backoff happens before this queue, so network arrival order can differ. A successful change increments the event revision in LiveChange within the same transaction.
4. A worker in the API checks up to 100 pending events every 300 ms. It sends event IDs and revisions to the Kafka topic `krowd.registrations.v1.<scope>`, partitioned by event. The acknowledgement clears only the matching revision. Rapid changes can share one update. The audit log remains separate.
5. Consumers read the current public counts in a consistent database snapshot. A Redis script accepts only newer revisions, stores the latest value for one hour and publishes it to all connected API replicas. Replaying a message recomputes the totals. No counter is incremented on delivery.
6. EventSource connects to `/api/v2/events/{id}/live` for public availability. Published events expose counts and timing information. Personal passes and queue positions use authenticated requests. The guarded `/api/v2/studio/live` stream sends refresh signals for events within the organizer's scope. Studio fetches the current authorized roster and metrics through its existing API. Its stream reconnects after one minute to renew access checks.

## Recovery

In the default stack with Redis unavailable, each API process limits concurrent requests locally. The distributed attempt limit resumes when Redis recovers. PostgreSQL still enforces capacity. During a Kafka outage pending changes stay in PostgreSQL, and the live endpoint can report degraded service while normal API readiness stays healthy. If Redis is unavailable after publication, the consumer retries before committing its offset. Browser views recheck the API on focus and reconnect, roughly every minute when healthy and every 15 seconds when degraded.

Use `docker compose ps`, `docker compose logs --tail=80 api kafka redis` and `curl http://localhost:5180/api/v2/health/live` to diagnose the feed. KafkaJS 2.2.4 can emit a TimeoutNegativeWarning on Node 24 at startup. Node clamps that internal timer to 1 ms. Verify the live endpoint and the end-to-end test if updates stall.

Compose uses loopback ports, plaintext Kafka, one broker, three partitions, replication factor one and 24-hour log retention. One broker has no failover. Use the same LIVE_SCOPE across replicas sharing a database, and a different value for independent installations. The default is main. The local demo uses demo. Both REDIS_URL and KAFKA_BROKER must be set together. Omitting both runs with local admission control and periodic refresh.

## Reproduce the load test

From the repository root with Node 24 and Docker Compose available, run the following commands.

```sh
docker compose up -d --wait db redis kafka
corepack pnpm install --frozen-lockfile
corepack pnpm db:generate
corepack pnpm build
node tests/flash.cjs 1000 48 8
```

Arguments set the student count, concurrent registration clients and concurrent scanners. The script starts a compiled NestJS instance on loopback with an isolated PostgreSQL schema and Kafka topic, prepares signed test sessions and sends HTTP requests. It checks capacity, queue counts, idempotent replay, account throttling and the final streamed revision. Then it scans every confirmed pass once, alternating the v1 and v2 routes with a single staff identity. It checks scan history and the final roster. The timer excludes login and setup. CI uses 40 students, 24 registration clients and eight scanners.

### Phase 6 measurements

In the first run on this development machine, some callers exhausted the 12 retries allowed by the web client. New arrivals could take a free slot while earlier callers were waiting to retry. With the bounded local queue, a repeat of the same workload completed with zero registration retries. For a 250-seat event, 250 students received passes and 750 joined the waitlist.

| Operation | Total | Clients | Elapsed | Per second | Median | p95 | p99 | Final stream delay |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Registration | 1,000 | 48 | 40.12 s | 24.9 | 1,808 ms | 2,587 ms | 2,662 ms | 53 ms |
| Check-in | 250 | 8 | 7.76 s | 32.2 | 243 ms | 315 ms | 358 ms | 200 ms |

Latency includes backoff. Final stream delay is the time from the last HTTP response to receiving the final revision, with a floor of zero. The rate is completed operations divided by elapsed time. The script prints JSON. Set optional millisecond thresholds for a specific environment to fail the command on regressions. For example, to test budgets of three seconds for joins, half a second for scans and one second for the last update, run this command.

```sh
JOIN_P95_MS=3000 SCAN_P95_MS=500 UPDATE_MS=1000 node tests/flash.cjs 1000 48 8
```

This is a single local measurement on shared hardware. The test uses one event, one host API process, one stream and the local Compose services. Repeat trials on the intended host before estimating how many simultaneous users it can serve. Public hosting, Google sign-in, browser fan-out and multi-broker failures remain untested.
