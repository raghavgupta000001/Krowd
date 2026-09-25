# Flash registration

A seat becomes final when PostgreSQL commits the booking. The response includes the outcome. The dashboard may follow a little later. A browser that submits at opening time has no guaranteed place until the server accepts the request.

## Request path

1. After authentication, Redis grants up to 16 concurrent registration mutations per event across API replicas. Each lease expires after 30 seconds if the process dies. One account can make 20 attempts per event in a ten-second window. Busy requests receive HTTP 429 with a Retry-After header.
2. The web client reuses one idempotency key. For one-second backoffs it adds up to half a second of random delay, with up to 12 retries for joins and team submissions and two for other registration changes. If retries run out, check registration status before trying again.
3. PostgreSQL locks the event, validates the request and assigns all members of a booking together. Waitlist order follows committed booking IDs. Backoff happens before this queue, so network arrival order can differ. A successful change increments the event revision in LiveChange within the same transaction.
4. A worker in the API checks up to 100 pending events every 300 ms. It sends event IDs and revisions to the Kafka topic `eigen.registrations.v1.<scope>`, partitioned by event. The acknowledgement clears only the matching revision. Rapid changes can share one update. The audit log remains separate.
5. Consumers read the current public counts in a consistent database snapshot. A Redis script accepts only newer revisions, stores the latest value for one hour and publishes it to all connected API replicas. Replaying a message recomputes the totals. No counter is incremented on delivery.
6. EventSource connects to `/api/v2/events/{id}/live` for public availability. Published events expose counts and timing information. Personal passes and queue positions use authenticated requests. The guarded `/api/v2/studio/live` stream sends refresh signals for events within the organizer's scope. Studio fetches the current authorized roster and metrics through its existing API. Its stream reconnects after one minute to renew access checks.

## Recovery

With Redis unavailable, each API process limits concurrent requests locally. The distributed attempt limit resumes when Redis recovers. PostgreSQL still enforces capacity. During a Kafka outage pending changes stay in PostgreSQL, and the live endpoint can report degraded service while normal API readiness stays healthy. If Redis is unavailable after publication, the consumer retries before committing its offset. Browser views recheck the API on focus and reconnect, roughly every minute when healthy and every 15 seconds when degraded.

Use `docker compose ps`, `docker compose logs --tail=80 api kafka redis` and `curl http://localhost:5180/api/v2/health/live` to diagnose the feed. KafkaJS 2.2.4 can emit a TimeoutNegativeWarning on Node 24 at startup. Node clamps that internal timer to 1 ms. Verify the live endpoint and the end-to-end test if updates stall.

Compose uses loopback ports, plaintext Kafka, one broker, three partitions, replication factor one and 24-hour log retention. One broker has no failover. Use the same LIVE_SCOPE across replicas sharing a database, and a different value for independent installations. The default is main. The local demo uses demo. Both REDIS_URL and KAFKA_BROKER must be set together. Omitting both runs with local admission control and periodic refresh.

## Reproduce the load test

From the repository root with Node 24 and Docker Compose available, run the following commands.

```sh
docker compose up -d --wait db redis kafka
corepack pnpm install --frozen-lockfile
corepack pnpm db:generate
corepack pnpm build
node tests/flash.cjs 1000 48
```

Arguments set total students and concurrent clients. The script starts a compiled NestJS instance on loopback with an isolated database schema and Kafka topic, prepares signed test sessions and sends HTTP requests. It checks the seat limit, waitlist, duplicate retries, account throttling and final streamed revision. It removes the schema and topic on exit. The timer excludes login and setup. CI uses 40 students and 24 clients.

| Local run | Concurrent clients | Confirmed | Waiting | HTTP 429 retries | Elapsed | Median | p95 | Last update after responses |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 120 students | 48 | 30 | 90 | 47 | 2.86 s | 268 ms | 2,775 ms | 222 ms |
| 1,000 students | 48 | 250 | 750 | 391 | 15.99 s | 214 ms | 4,155 ms | 136 ms |

These are individual local measurements including backoff. They measure registration against one event with 48 concurrent clients. Public hosting, Google sign-in, wide-area network latency, thousands of simultaneous browser connections and multi-broker failure tolerance remain untested.
