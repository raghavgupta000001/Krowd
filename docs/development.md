# Krowd development guide

Krowd is a multi-college event platform built with React, Flutter, NestJS, PostgreSQL, Redis and Kafka. Students can discover public events across colleges, register alone or with a team and receive a personal QR pass. Staff can check participants in on web and mobile. Owners can monitor the platform and run recovery drills. [Ask Krowd](assistant.md) answers questions about public events and can recommend one using a local AI model.

## Run locally

Install Docker with Compose v2 and run from the repository root.

```sh
docker compose up --build -d --wait
./tests/smoke.sh
```

- [Web](http://localhost:5180) and [sample dashboard](http://localhost:5180/preview)
- [Swagger](http://localhost:5180/api/docs) and [OpenAPI JSON](http://localhost:5180/api/docs-json)
- [Liveness](http://localhost:3100/api/v2/health) checks the API process. [Readiness](http://localhost:3100/api/v2/ready) queries the migrated Organization table and returns 503 if unavailable.

The stack runs migrations on startup and uses local-only credentials. Browsing the live catalog requires no account. Personal and organizer pages require Google sign-in or the separate local test harness below. This Compose setup runs Vite in development mode. Keep it on your development machine. Rebuild after source changes.

Use `docker compose logs api` to diagnose startup and `docker compose down` to stop the stack. PostgreSQL data stays in a named volume. Host ports are 5180 (web), 3100 (API), 55432 (database), 56379 (Redis) and 59092 (Kafka). The Kafka data volume survives restarts. Redis holds temporary data.

## Try Krowd without Google

Run the interactive test harness with Node 24 from the repository root. It uses a separate temporary schema in the local Compose database and the compiled web and API packages.

```sh
docker compose up -d --wait db redis kafka
corepack pnpm install --frozen-lockfile
corepack pnpm db:generate
corepack pnpm build
node tests/local-demo.cjs
```

Open [the test account chooser](http://127.0.0.1:5190/demo). Use the numeric loopback address for this harness and localhost for the regular app to keep browser cookies separate. Try the platform owner, club admin and student. The banner switches accounts. To test invitations, send one to student@example.test, then switch to Student and open Invitations.

Use separate browser profiles or a regular and private window. Tabs in the same profile share an account.

### Ask Krowd

Open [Discover](http://127.0.0.1:5190/dashboard) without signing in. Expand **Ask Krowd** and select **Tech events for pairs**. Open **Relay Hackathon** from the results and ask **How many seats are left?**

The catalog answers immediately without a model. To try local recommendations, start Ollama on the host, stop the harness with Ctrl+C and restart it with these commands.

```sh
ollama pull qwen2.5:3b
OLLAMA_ORIGIN=http://127.0.0.1:11434 node tests/local-demo.cjs
```

On Discover, ask “Tech events”, enter a preference like “I want to build a prototype with a friend” and select **Get a local AI pick**. See the [assistant guide](assistant.md) for configuration, API examples and limits.

### Plan and forecast in Studio

As **Club admin**, open **Studio → Plan an event** to [check a venue and prepare a draft](planner.md). To try attendance forecasting with synthetic history, add `--forecast-demo` when starting the harness. Select **Prototype Lab** under **Attendance forecast**. See the [forecast guide](forecast.md) for the model, demo commands and limitations.

### Monitor the platform

Choose **Platform owner**, open the account menu and select **Operations**. Keep the page visible while using a second browser profile to register or check someone in. Traffic, service status and delayed updates refresh every 15 seconds. See the [operations guide](operations.md) for failure diagnosis, backup, restore and cutover instructions.

### Check someone in

1. As **Student**, open **Portfolio Review** and select **Join event**. Expand **My QR pass** and **Show pass code**. Copy the code or save a screenshot of the QR.
2. As **Door volunteer**, open **Check-in** and choose **Portfolio Review**. Paste the code and select **Record entry**. Alternatively, use **Start camera** or **Choose QR image**. A successful read submits the scan immediately. The image stays on the device.
3. Watch **Inside now** change. Select **Exit** and scan again or paste the same code and select **Record exit**. Entry is available again after exit.
4. Switch to **Club admin** and open the event's check-in desk from **Studio**. Search for Student, confirm a manual check-in and select **Export CSV**.

### Try registration and waitlists

Restart the harness for an empty roster. Portfolio Review has one seat.

1. Open **Portfolio Review** as Student and select **Join event**. Open the same event as Teammate and select **Join waitlist**. Open **Studio** as Club admin in a third profile. Watch **Registration monitor** change when Student cancels. Teammate should receive a pass automatically.
2. Open **Relay Hackathon** as Student, create a team and copy the invitation link. Sign in as Teammate in the second window, paste the link and select **Join team**. As Student, wait for the second member to appear and submit the team. Repeat with Guest student and Guest teammate for the waitlist. The club admin can inspect the confirmed roster in Studio.

The harness substitutes fixed identities for Google verification only in its own process. It has no production route, runs on loopback, and is excluded from Docker images. Use fictional data only. Ctrl+C removes its temporary schema. A forced termination may leave the isolated schema behind.

## Open a workspace

The default Google Web client ID comes from the original project. Configure both `http://localhost` and `http://localhost:5180` as [authorized JavaScript origins](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid) in the corresponding OAuth client. If using your own client, set GOOGLE_CLIENT_ID in a root .env file and run `docker compose up -d --wait`. Use the exact Vite origin instead for host development. Never put a client secret in the frontend.

For two sample campuses with upcoming events, run this once after startup. Existing campus slugs are skipped. No test accounts or permissions are created.

```sh
docker compose exec -T db psql -v ON_ERROR_STOP=1 -U krowd -d krowd < tests/demo.sql
```

Sign in with a verified Google account. Choose a public event from any college. College affiliation on your profile is for display only. The /preview page remains a separate local sample.

### Designate the platform owner

After the intended owner has signed in, look up that account's Google subject using their verified email in the local database.

```sh
docker compose exec db psql -U krowd -d krowd
```

```sql
SELECT "googleSub" FROM "User" WHERE email = 'owner@example.org';
```

Set SUPER_ADMIN_SUB to the returned subject in the root .env file and run `docker compose up -d --wait`. Refresh the browser. With no configured subject, no account gets platform access. The first signup is always an ordinary user unless their subject is explicitly configured.

- **Manage** lets the owner create colleges. College admins can edit branding, create clubs, inspect audit history and assign roles.
- Club admins can publish individual events and invite event staff in their own club. Choose the college, club or event in the invitation form to see its roles.
- Invitations are in-app only. Sign in with the exact invited Google email to accept or decline within seven days. Removing a role affects only that scope.
- Organizers can update their assigned event through the API. Volunteers can read the assigned roster and submit scans. Both roles are checked on the server. Joining an event gives no staff permissions.

Web access tokens last 15 minutes. Refresh credentials rotate and expire after seven days. Set JWT_SECRET to a stable random value of at least 32 characters for deployment. Development generates an ephemeral signing key by default. Production mode requires both JWT_SECRET and GOOGLE_CLIENT_ID and uses secure cookies. Send the X-Krowd header with value web on same-origin browser mutations.

## Discover and publish

- Browse the public catalog at / and press Ctrl+K or Cmd+K for quick navigation and search. Category, college and local start date filters are reflected in the URL. Results are ordered by start time, 12 per page. The featured carousel prioritizes music on the first page.
- Open /campuses to explore colleges and clubs. Event links at /events/{id} work without sign-in. Saved and My events are private to the current account.
- Open Studio with a college admin, club admin or assigned organizer account. Club and college admins create events. Assigned organizers can edit only their events. Manage handles club creation and staff invitations.
- The editor accepts JPEG, PNG or WebP up to 5 MiB and 20 megapixels. The API stores a resized WebP separately in PostgreSQL. Generated category artwork is the fallback. For larger catalogs, move image bytes to object storage before scaling.
- A draft stays private until published. The registration window defaults to publication through event end. Cancellation removes an event from discovery and blocks new registrations. Direct links for previously published events preserve status and history. Drafts, cancelled events and completed events can be archived.
- The studio shows registration totals, current check-ins, bookmarks and a searchable roster. The registration monitor shows active capped events. Seat changes and check-ins refresh Studio automatically.

## Flash registration

In Studio, create an event, enter a participant capacity and set **Registration opens** to a future time. Publish and open its detail page. A countdown uses the browser clock. The API checks the registration window again under the event lock. All events use the same admission controls.

The [live health endpoint](http://localhost:5180/api/v2/health/live) reports Redis, Kafka and the live feed separately from API readiness. For the data flow, recovery behavior, test results and limitations, see [Flash registration](flash.md).

## Registration rules

Studio accepts a limit in people or an empty field for unlimited capacity. Existing events default to individual entry and unlimited capacity. Teams have 2–100 members. An event must fit its largest allowed team. The team size range locks once a participant enrolls.

- A forming team holds no seats. The leader can replace an invitation, remove a member or transfer leadership. Members can leave before submission. These changes invalidate the old link.
- A student can have one entry per event. Submission locks the roster and requests one seat per member as a single booking. Waitlist position counts bookings. If the first team needs more seats than are available, later teams wait too.
- Registration changes are accepted during the event’s registration window. Before attendance, individuals can cancel and leaders can disband a team. Cancellation and capacity increases during the window promote eligible bookings in order. A single PostgreSQL transaction locks the event and records notices alongside seat changes.
- Open **My events** for recent activity and follow an event link to view or print a personal pass. Each confirmed member gets a separate code. Closing registration keeps passes valid through event end. Cancelling a registration or the event invalidates the pass. Only confirmed entries appear on the attendance roster.
- Live counts are estimates until your own registration is confirmed. **Refresh status** retrieves the latest state directly. The activity list shows the latest 50 notices. These are in-app updates.

The API paths below are relative to `/api/v2` and require a signed-in account. Send an optional UUID in the `Idempotency-Key` header on registration mutations. Reuse it for retries of the same action. A changed request with the same key returns 409. A replay returns the original result, so read current status separately.

| Request | Purpose |
| --- | --- |
| `POST /events/{id}/join` | Request an individual seat |
| `GET /events/{id}/registration` | Read your state, available seats, queue position, team and pass |
| `DELETE /events/{id}/registration` | Cancel your individual booking |
| `POST /events/{id}/team` | Send an action. Use `create` with `name`, `join` with `invite`, or `submit`, `rotate`, `leave`, `cancel`, `transfer` or `remove` with `teamId`. Transfer and removal also require `memberId`. |
| `GET /me/notices` | Read recent registration activity |

## Attendance rules

Each confirmed participant counts once, including individual members of a team. Staff can admit people before the scheduled start. Check-in closes when an event ends, is cancelled or is archived. The desk shows totals for the whole event even when you filter the roster. **Arrived** counts everyone who has entered at least once. **Inside now** excludes people who have left.

Volunteers can view the roster and scan passes for their assigned events. Event organizers and the relevant admins can also record manual movements, see who performed each scan and download a CSV. The CSV includes all confirmed participants, their current status, number of entries and last movement in UTC. Each successful scan records a timestamp and an audit entry.

| Web request under `/api/v2` | Purpose |
| --- | --- |
| `GET /attendance` | List events available to the signed-in staff member |
| `GET /events/{id}/attendance` | Get totals, ten recent movements and 25 roster rows per page. Filter with `q`, `status` and `page`. |
| `POST /events/{id}/scan` | Submit `qrCodeIdentifier` and `scanType` (`IN` or `OUT`) |
| `POST /events/{id}/attendance/manual` | Submit `registrationId` and `scanType` |
| `GET /events/{id}/attendance/export` | Download the full CSV |

See [Flutter setup](../apps/mobile/README.md) for device configuration and tests against the local demo.

## Work on the code

Use Node 24 with Corepack. The repository pins pnpm. From a POSIX shell, start the database, Redis and Kafka and load the example settings into the shell.

```sh
docker compose up -d --wait db redis kafka
set -a
. ./.env.example
set +a
corepack pnpm install --frozen-lockfile
corepack pnpm db:generate
corepack pnpm db:migrate
corepack pnpm build
corepack pnpm dev
```

Open the URL printed by Vite. The API listens on port 3000 in this mode. Rebuild after editing shared packages. Run `git config --local core.hooksPath .githooks` to enable the pre-commit checks in this clone.

## Verify changes

```sh
corepack pnpm lint
corepack pnpm format:check
corepack pnpm build
TEST_DATABASE_URL=postgresql://krowd:krowd_dev@127.0.0.1:55432/krowd corepack pnpm test
node tests/recovery.cjs
./tests/restore.sh
node tests/flash.cjs 120 48 8
```

The tests exercise the compiled API. The integration test runs migrations in a disposable schema and injects a simulated Google verifier into the test process. It skips when TEST_DATABASE_URL is absent. Use a development database only. CI also starts the full stack and runs the smoke checks through the web proxy.

## Run checks on GitHub

[Krowd checks](https://github.com/raghavgupta000001/Krowd/actions/workflows/checks.yml) runs on pushes and pull requests. To check a branch without a new commit, open **Actions → Krowd checks → Run workflow**, select the branch and click **Run workflow**. This manual trigger is called `workflow_dispatch`. Starting a newer run for the same trigger and branch cancels the older run.

Three jobs run in parallel on separate machines. The web job checks code style, builds the client, tests browser requests and verifies both Docker gateways. It also runs `./tests/atlas/chart.sh` to check Atlas scripts and render the stable and faulty Helm configurations. The [Kubernetes drills](atlas.md#run-a-drill) run locally. The API job tests PostgreSQL integration, recovery, backup restoration and flash registration. It also runs the Go tests, exercises two API instances sharing Surge and interrupts the waiting room’s Redis connection. The larger [load tests and Pulse checks](event-day.md) run separately on a development machine. The Flutter job analyzes the app and tests check-in against a temporary API and database schema.

Open the run summary to download the **web-tests** and **api-tests** JUnit XML files or the **flutter-tests** JSON event log. Reports are kept for seven days when the test runner produces them. Build errors and infrastructure failures appear in the job logs. These checks never deploy the app or open a public tunnel.

## Application boundaries

- apps/web and apps/api contain the React and NestJS apps. Shared types and Prisma live under packages.
- apps/mobile uses the [NestJS v1 endpoints](flutter-v1.md) for staff login, rosters and scanning.
- legacy/express-api preserves the MongoDB implementation. The workspace and Docker builds exclude it.
