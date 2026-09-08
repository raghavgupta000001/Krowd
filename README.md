# Eigen

A multi-college event platform in development. Phase 4 adds scheduled flash registration and live dashboards to individual and team registration. Visitors can explore events across colleges. Any signed-in student can register for a public event. Organizers can publish events, manage roles and check participation. The stack uses React, NestJS, PostgreSQL, Redis and Kafka.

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

## Try Phase 4 without Google

Run the interactive test harness with Node 24 from the repository root. It uses a separate temporary schema in the local Compose database and the compiled web and API packages.

```sh
docker compose up -d --wait db redis kafka
corepack pnpm install --frozen-lockfile
corepack pnpm db:generate
corepack pnpm build
node tests/local-demo.cjs
```

Open [the test account chooser](http://127.0.0.1:5190/demo). Use the numeric loopback address for this harness and localhost for the regular app to keep browser cookies separate. Try the platform owner, club admin and student. The banner switches accounts. To test invitations, send one to student@example.test, then switch to Student and open Invitations.

Try these two flows in separate browser profiles or a regular and private window. Tabs in the same profile share an account.

1. Open **Portfolio Review** as Student and select **Join event**. Open the same event as Teammate and select **Join waitlist**. Open **Studio** as Club admin in a third profile. Watch **Registration monitor** change when Student cancels. Teammate should receive a pass automatically.
2. Open **Relay Hackathon** as Student, create a team and copy the invitation link. Sign in as Teammate in the second window, paste the link and select **Join team**. As Student, wait for the second member to appear and submit the team. Repeat with Guest student and Guest teammate for the waitlist. The club admin can inspect the confirmed roster in Studio.

The harness substitutes fixed identities for Google verification only in its own process. It has no production route, runs on loopback, and is excluded from Docker images. Use fictional data only. Ctrl+C removes its temporary schema. A forced termination may leave the isolated schema behind.

## Open a workspace

The default Google Web client ID comes from the original project. Configure both `http://localhost` and `http://localhost:5180` as [authorized JavaScript origins](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid) in the corresponding OAuth client. If using your own client, set GOOGLE_CLIENT_ID in a root .env file and run `docker compose up -d --wait`. Use the exact Vite origin instead for host development. Never put a client secret in the frontend.

For two sample campuses with upcoming events, run this once after startup. Existing campus slugs are skipped. No test accounts or permissions are created.

```sh
docker compose exec -T db psql -v ON_ERROR_STOP=1 -U eigen -d eigen < tests/demo.sql
```

Sign in with a verified Google account. Choose a public event from any college. College affiliation on your profile is for display only. The /preview page remains a separate local sample.

### Designate the platform owner

After the intended owner has signed in, look up that account's Google subject using their verified email in the local database.

```sh
docker compose exec db psql -U eigen -d eigen
```

```sql
SELECT "googleSub" FROM "User" WHERE email = 'owner@example.org';
```

Set SUPER_ADMIN_SUB to the returned subject in the root .env file and run `docker compose up -d --wait`. Refresh the browser. With no configured subject, no account gets platform access. The first signup is always an ordinary user unless their subject is explicitly configured.

- **Manage** lets the owner create colleges. College admins can edit branding, create clubs, inspect audit history and assign roles.
- Club admins can publish individual events and invite event staff in their own club. Choose the college, club or event in the invitation form to see its roles.
- Invitations are in-app only. Sign in with the exact invited Google email to accept or decline within seven days. Removing a role affects only that scope.
- Organizers can update their assigned event through the API. Volunteers can read the assigned roster and submit scans. Both roles are checked on the server. Joining an event gives no staff permissions.

Web access tokens last 15 minutes. Refresh credentials rotate and expire after seven days. Set JWT_SECRET to a stable random value of at least 32 characters for deployment. Development generates an ephemeral signing key by default. Production mode requires both JWT_SECRET and GOOGLE_CLIENT_ID and uses secure cookies. Send the X-Eigen header with value web on same-origin browser mutations.

## Discover and publish

- Browse the public catalog at / and press Ctrl+K or Cmd+K for quick navigation and search. Category, college and local start date filters are reflected in the URL. Results are ordered by start time, 12 per page. The featured carousel prioritizes music on the first page.
- Open /campuses to explore colleges and clubs. Event links at /events/{id} work without sign-in. Saved and My events are private to the current account.
- Open Studio with a college admin, club admin or assigned organizer account. Club and college admins create events. Assigned organizers can edit only their events. Manage handles club creation and staff invitations.
- The editor accepts JPEG, PNG or WebP up to 5 MiB and 20 megapixels. The API stores a resized WebP separately in PostgreSQL. Generated category artwork is the fallback. For larger catalogs, move image bytes to object storage before scaling.
- A draft stays private until published. The registration window defaults to publication through event end. Cancellation removes an event from discovery and blocks new registrations. Direct links for previously published events preserve status and history. Drafts, cancelled events and completed events can be archived.
- The studio shows registration totals, current check-ins, bookmarks and a searchable roster. The registration monitor shows active capped events. Seat changes and check-ins refresh Studio automatically.

## Flash registration

In Studio, create an event, enter a participant capacity and set **Registration opens** to a future time. Publish and open its detail page. A countdown uses the browser clock. The API checks the registration window again under the event lock. All events use the same admission controls.

The [live health endpoint](http://localhost:5180/api/v2/health/live) reports Redis, Kafka and the live feed separately from API readiness. For the data flow, recovery behavior, test results and limitations, see [Flash registration](docs/flash.md).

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
TEST_DATABASE_URL=postgresql://eigen:eigen_dev@127.0.0.1:55432/eigen corepack pnpm test
node tests/flash.cjs 120 48
```

The tests exercise the compiled API. The integration test runs migrations in a disposable schema and injects a simulated Google verifier into the test process. It skips when TEST_DATABASE_URL is absent. Use a development database only. CI also starts the full stack and runs the smoke checks through the web proxy.

## Application boundaries

- apps/web and apps/api contain the React and NestJS apps. Shared types and Prisma live under packages.
- apps/mobile contains the original Flutter project. It still targets the old deployed API. The [v1 compatibility notes](docs/flutter-v1.md) describe what the new backend must support before cutover.
- legacy/express-api preserves the MongoDB implementation. The workspace and Docker builds exclude it.

## First release

Before a public launch, configure protected service endpoints, set resource limits, test recovery and repeat the load test on the target hardware. Keep AI, ML and Kubernetes outside the first release.
