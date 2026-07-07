# Eigen

A multi-college event platform in development. Phase 0 connects the TypeScript web app to NestJS and PostgreSQL. The dashboard shows sample events. Registration and organization permissions are upcoming work.

## Run locally

Install Docker with Compose v2 and run from the repository root.

```sh
docker compose up --build -d --wait
./tests/smoke.sh
```

- [Web](http://localhost:5180) and [sample dashboard](http://localhost:5180/preview)
- [Swagger](http://localhost:5180/api/docs) and [OpenAPI JSON](http://localhost:5180/api/docs-json)
- [Liveness](http://localhost:3100/api/v2/health) checks the API process. [Readiness](http://localhost:3100/api/v2/ready) queries the migrated Organization table and returns 503 if unavailable.

The stack runs migrations on startup and uses local-only credentials. No MongoDB, Google account or cloud services are required. This Compose setup runs Vite in development mode. Keep it on your development machine. Rebuild after source changes.

Use `docker compose logs api` to diagnose startup and `docker compose down` to stop the stack. PostgreSQL data stays in a named volume. Host ports are 5180 (web), 3100 (API) and 55432 (database).

## Work on the code

Use Node 24 with Corepack. The repository pins pnpm. From a POSIX shell, start just the database and load the example settings into the shell.

```sh
docker compose up -d --wait db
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
corepack pnpm test
```

The tests exercise the compiled API. CI also starts the full stack and runs the smoke checks through the web proxy.

## Application boundaries

- apps/web and apps/api contain the React and NestJS apps. Shared types and Prisma live under packages.
- apps/mobile contains the original Flutter project. It still targets the old deployed API. The [v1 compatibility notes](docs/flutter-v1.md) describe what the new backend must support before cutover.
- legacy/express-api preserves the MongoDB implementation. The workspace and Docker builds exclude it.

## First release

Build campus membership and permissions, public event discovery, registration and an organizer roster. Add capacity tests and then demonstrate flash registration with Redis, Kafka and live counts. Keep AI, ML and Kubernetes outside the first release.
