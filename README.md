# <img src="apps/web/public/krowd.svg" width="36" alt=""> Krowd

[![Krowd checks](https://github.com/raghavgupta000001/Krowd/actions/workflows/checks.yml/badge.svg?branch=main)](https://github.com/raghavgupta000001/Krowd/actions/workflows/checks.yml)

**Campus events, from the first registration to the last check-in.**

Students can find events across colleges, sign up alone or with a team, and take a personal QR pass to the door. Organizers can follow registrations as they happen, see who has arrived and plan the next event from past attendance.

[Registration to check-in · 27s](docs/media/registration.mp4) &nbsp; · &nbsp; [Organizer Studio · 16s](docs/media/studio.mp4) &nbsp; · &nbsp; [Download Android preview](downloads/krowd-preview-arm64.apk?raw=true) &nbsp; · &nbsp; [Run locally](#run-locally)

[![Krowd Discover showing a featured concert, campus events, topic filters and Ask Krowd](docs/media/discover.jpg)](docs/media/registration.mp4)

**First visit?** [Try a student registration on your laptop and scan the pass on Android](docs/tour.md). Sample accounts work without Google or an AI key.

## See Krowd in action

The browser recordings use the running app with fictional accounts and sample events. The videos and offline Android preview work without a hosted server.

| [Student registration and QR pass](docs/media/registration.mp4) | [Volunteer check-in](docs/media/check-in.jpg) |
| --- | --- |
| [![A confirmed registration with an individual QR pass and an answer about the venue](docs/media/pass.jpg)](docs/media/pass.jpg) | [![The volunteer desk after accepting the pass, with one attendee inside](docs/media/check-in.jpg)](docs/media/check-in.jpg) |
| A student takes the last seat and asks where to go. The next eligible registration joins the waitlist. | A volunteer scans the same pass. The desk updates the roster and counts arrivals separately from people still inside. |

<details>
<summary>Play a short registration and check-in preview here</summary>

![A student searches for Portfolio Review, reserves a seat and presents the issued QR pass for check-in](docs/media/door-preview.gif)

[Watch the full recording with captions](docs/media/registration.mp4)

</details>

| [Attendance forecast](docs/forecast.md) | [Event planner](docs/planner.md) |
| --- | --- |
| [![Studio estimates 16 arrivals out of 20 confirmed registrations using sample history](docs/media/forecast.jpg)](docs/media/forecast.jpg) | [![The planner flags a venue conflict and offers a later start time](docs/media/planner.jpg)](docs/media/planner.jpg) |
| Studio estimates arrivals from similar events and compares historical error with the club average. It withholds the forecast when data is sparse. | The planner checks room conflicts and team capacity. Organizers review the draft and publish it separately. |

### At the gate on Android

| Assigned event | Choose a sample pass | Check who is inside |
| --- | --- | --- |
| [<img src="docs/media/android-duty.png" width="215" alt="Volunteer assigned to Portfolio Review">](docs/media/android-duty.png) | [<img src="docs/media/android-entry.png" width="215" alt="Sample pass selection in Krowd Preview">](docs/media/android-entry.png) | [<img src="docs/media/android-inside.png" width="215" alt="Two people inside after Anika enters">](docs/media/android-inside.png) |

The first screen shows a volunteer assignment fetched over USB. The other two show the standalone preview on the same Android phone. [Watch entry and exit in 12 seconds](docs/media/android-preview.mp4) · [Watch Copilot plan for a gate closure](docs/media/copilot.mp4)

## Event day

| Challenge | What Krowd does |
| --- | --- |
| Organizers need a gate plan | [Copilot](docs/copilot.md) checks turnout, staffing and venue conflicts. Managers review gate assignments and approve in-app volunteer invitations. [See a real plan](docs/media/copilot.jpg). |
| Registration opens across campuses | [Surge](docs/event-day.md#surge) uses Go, gRPC and Redis to share a waiting room across API replicas. Students can see their queue position while PostgreSQL protects the last seat. |
| The gate loses Wi-Fi | [Edge](docs/event-day.md#edge) verifies signed passes in Flutter, queues scans on the phone and flags conflicts when the gate reconnects. |
| Organizers need to diagnose a slowdown | [Pulse](docs/event-day.md#pulse) connects API latency, Kafka lag and gate conflicts in Grafana. A trace follows a request from NestJS into Go. |
| A release breaks during registration | [Atlas](docs/atlas.md) uses Traefik and Argo Rollouts to shift API traffic gradually. In a local drill, Prometheus detected a faulty release at 10% traffic and Rollouts restored the stable version. |

In a [local test with 48 concurrent clients](docs/event-day.md#load-and-recovery-tests), **10,000 registrations** filled **2,500 seats** and put **7,500** people on the waitlist. There were **zero oversold seats** and 10,019 retries. Registration p95 including retries was 2.71 seconds.

## Run locally

### Interactive demo with sample accounts

With Node 24, Corepack, Docker Compose v2, Bash and curl installed, run the following from the repository root.

```sh
./ops/demo.sh
```

Open [the account chooser](http://127.0.0.1:5190/demo). Choose **Student → Portfolio Review → Join event → My QR pass**. For live Android scanning, run `./ops/phone.sh` in another terminal and select **Door volunteer**. The [guided tour](docs/tour.md) covers USB setup, team registration, the waitlist, Studio, Copilot and Operations. Keep this temporary demo private.

### Public catalog and sharing

From the repository root, use Docker Compose **2.24.4+**, a POSIX shell, OpenSSL and curl. This starts a separate local stack, applies migrations and seeds two sample colleges. The first build downloads the dependencies.

```sh
./ops/share.sh up
```

Open **[Krowd on localhost](http://127.0.0.1:5280/dashboard)**. Try **Ask Krowd → Tech events for pairs**, open **Relay Hackathon** and ask about team size. Browsing and catalog answers work without a Google account or an AI key.

| To try | How |
| --- | --- |
| Two API replicas, Surge and monitoring | Follow the [event-day setup](docs/event-day.md#start-the-stack) to open Krowd and Grafana locally and verify the stack. |
| Kubernetes autoscaling and rollback | [Start Atlas](docs/atlas.md#start-the-demo) with `./ops/atlas.sh up` on Linux x86-64. It uses a separate local cluster on port 5380. |
| Student, club admin or volunteer | Follow the [local account demo](docs/development.md#try-krowd-without-google). It runs on a separate loopback port with a temporary database schema. |
| Copilot with sample history | [Run the Copilot demo](docs/copilot.md#try-it-locally), choose **Club admin → Studio → Krowd Copilot** and ask what happens if one gate closes. Local Qwen is optional. |
| A forecast with sample history | Start the account demo [with the forecast fixture](docs/forecast.md#try-it-locally), choose **Club admin** and select **Prototype Lab** in Studio. |
| A supervised public demo | [Configure ngrok](docs/ngrok.md) and run `./ops/share.sh tunnel`. Keep your computer online. Only share the gateway on port 5280. |
| Android check-in without a server | [Download Krowd Preview](downloads/krowd-preview-arm64.apk?raw=true) for ARM64 Android 7.0+. Tap **Try in**, select a sample pass and open **Inside**. Use **Try out** to record an exit. |

The [preview APK](apps/mobile/README.md#offline-android-preview) is development-signed and simulates scans with fictional attendees. [Verify the SHA-256 checksum](downloads/SHA256SUMS). The [regular Flutter app](apps/mobile/README.md) uses Google sign-in, the camera and the live API.

Stop a running tunnel with Ctrl+C. Run `./ops/share.sh down` to stop the local stack and retain its data. Use `./ops/share.sh logs` to diagnose startup.

## What happens when everyone registers at once?

A busy event has two requirements. The last seat can only be allocated once, and every open dashboard needs to catch up with the result.

1. **Control the burst.** The default API limits concurrent work with Redis. With Surge enabled, replicas ask the Go service to admit each request. Clients reuse an idempotency key on retries.
2. **Decide the booking.** PostgreSQL locks the event, checks capacity and confirms or waitlists the entire party. The same transaction records a pending update.
3. **Refresh the dashboard.** A worker publishes the event revision to Kafka. Consumers read current totals and send them through Redis and server-sent events. If streaming is interrupted, clients poll while the worker retries.

In an earlier [single-API test](docs/flash.md#phase-6-measurements), **1,000 registrations competed for 250 seats** with 48 concurrent clients. The result was 250 confirmed and 750 waitlisted. Registration p95 was 2.59 seconds. Scanning the 250 confirmed passes with eight concurrent scanners took 7.76 seconds. These figures describe a single development machine and a single broker.

## Explore the implementation

| Area | Start here |
| --- | --- |
| React and TypeScript | [Discovery](apps/web/src/pages/Events.tsx) · [Registration](apps/web/src/pages/Enrollment.tsx) · [Organizer Studio](apps/web/src/pages/Studio.tsx) |
| NestJS and PostgreSQL | [Data model](packages/database/prisma/schema.prisma) · [Club and event permissions](apps/api/src/access.ts) · [Seat allocation](apps/api/src/seats.ts) |
| Redis and Kafka | [Admission control](apps/api/src/admission.ts) · [Pending updates](apps/api/src/outbox.ts) · [Live delivery](apps/api/src/live.ts) |
| Flutter and attendance | [Check-in app](apps/mobile) · [Scan handling](apps/api/src/attendance.ts) · [Mobile API](docs/flutter-v1.md) |
| Search, local AI and forecasting | [Ask Krowd](docs/assistant.md) · [Optional Qwen integration](apps/api/src/local-assistant.ts) · [Turnout model](apps/api/src/turnout.ts) |
| Reliability | [CI workflow](.github/workflows/checks.yml) · [Load test](tests/flash.cjs) · [Recovery drills](tests/recovery.cjs) · [Backup and restore](docs/operations.md) |

For local development, Google OAuth setup, API examples and test commands, see the [developer guide](docs/development.md). The [ngrok guide](docs/ngrok.md) covers temporary sharing. The local setups share a single-machine failure risk. The event-day setup replicates the API and uses one instance each of PostgreSQL, Redis, Kafka and Surge.
