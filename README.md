# <img src="apps/web/public/krowd.svg" width="36" alt=""> Krowd

**Campus events, from the first registration to the last check-in.**

Students can find events across colleges, sign up alone or with a team, and take a personal QR pass to the door. Organizers can follow registrations as they happen, see who has arrived and plan the next event from past attendance.

[Registration to check-in · 27s](docs/media/registration.mp4) &nbsp; · &nbsp; [Organizer Studio · 16s](docs/media/studio.mp4) &nbsp; · &nbsp; [Download Android preview](downloads/krowd-preview-arm64.apk?raw=true) &nbsp; · &nbsp; [Run locally](#run-locally)

[![Krowd Discover showing a featured concert, campus events, topic filters and Ask Krowd](docs/media/discover.jpg)](docs/media/registration.mp4)

## See Krowd in action

Both recordings use the running app with fictional accounts and sample events. The videos and offline Android preview work without a hosted server.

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

## Run locally

From the repository root, use Docker Compose **2.24.4+**, a POSIX shell, OpenSSL and curl. This starts a separate local stack, applies migrations and seeds two sample colleges. The first build downloads the dependencies.

```sh
./ops/share.sh up
```

Open **[Krowd on localhost](http://127.0.0.1:5280/dashboard)**. Try **Ask Krowd → Tech events for pairs**, open **Relay Hackathon** and ask about team size. Browsing and catalog answers work without a Google account or an AI key.

| To try | How |
| --- | --- |
| Student, club admin or volunteer | Follow the [local account demo](docs/development.md#try-krowd-without-google). It runs on a separate loopback port with a temporary database schema. |
| A forecast with sample history | Start the account demo [with the forecast fixture](docs/forecast.md#try-it-locally), choose **Club admin** and select **Prototype Lab** in Studio. |
| A supervised public demo | [Configure ngrok](docs/ngrok.md) and run `./ops/share.sh tunnel`. Keep your computer online. Only share the gateway on port 5280. |
| Android check-in without a server | [Download Krowd Preview](downloads/krowd-preview-arm64.apk?raw=true) for ARM64 Android 7.0+. Tap **Try in**, select a sample pass and open **Inside**. Use **Try out** to record an exit. |

The [preview APK](apps/mobile/README.md#offline-android-preview) is development-signed and simulates scans with fictional attendees. [Verify the SHA-256 checksum](downloads/SHA256SUMS). The [regular Flutter app](apps/mobile/README.md) uses Google sign-in, the camera and the live API.

Stop a running tunnel with Ctrl+C. Run `./ops/share.sh down` to stop the local stack and retain its data. Use `./ops/share.sh logs` to diagnose startup.

## What happens when everyone registers at once?

A busy event has two requirements. The last seat can only be allocated once, and every open dashboard needs to catch up with the result.

1. **Control the burst.** NestJS limits concurrent registration work with Redis. Clients reuse an idempotency key on retries.
2. **Decide the booking.** PostgreSQL locks the event, checks capacity and confirms or waitlists the entire party. The same transaction records a pending update.
3. **Refresh the dashboard.** A worker publishes the event revision to Kafka. Consumers read current totals and send them through Redis and server-sent events. If streaming is interrupted, clients poll while the worker retries.

In one [local load test](docs/flash.md#phase-6-measurements), **1,000 registrations competed for 250 seats** with 48 concurrent clients. The result was 250 confirmed and 750 waitlisted. Registration p95 was 2.59 seconds. Scanning the 250 confirmed passes with eight concurrent scanners took 7.76 seconds. These figures describe a single development machine and a single broker.

## Explore the implementation

| Area | Start here |
| --- | --- |
| React and TypeScript | [Discovery](apps/web/src/pages/Events.tsx) · [Registration](apps/web/src/pages/Enrollment.tsx) · [Organizer Studio](apps/web/src/pages/Studio.tsx) |
| NestJS and PostgreSQL | [Data model](packages/database/prisma/schema.prisma) · [Club and event permissions](apps/api/src/access.ts) · [Seat allocation](apps/api/src/seats.ts) |
| Redis and Kafka | [Admission control](apps/api/src/admission.ts) · [Pending updates](apps/api/src/outbox.ts) · [Live delivery](apps/api/src/live.ts) |
| Flutter and attendance | [Check-in app](apps/mobile) · [Scan handling](apps/api/src/attendance.ts) · [Mobile API](docs/flutter-v1.md) |
| Search, local AI and forecasting | [Ask Krowd](docs/assistant.md) · [Optional Qwen integration](apps/api/src/local-assistant.ts) · [Turnout model](apps/api/src/turnout.ts) |
| Reliability | [CI workflow](.github/workflows/checks.yml) · [Load test](tests/flash.cjs) · [Recovery drills](tests/recovery.cjs) · [Backup and restore](docs/operations.md) |

For local development, Google OAuth setup, API examples and test commands, see the [developer guide](docs/development.md). The [ngrok guide](docs/ngrok.md) covers temporary sharing. The demo runs on a laptop with a single Kafka broker and has no automatic failover.
