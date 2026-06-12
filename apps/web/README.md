# Eigen web

Follow the [workspace setup](../../README.md) first. The Vite server proxies /api to the NestJS server so browser requests stay on the same origin. Override API_PROXY_TARGET when using another API port.

The local /preview route contains synthetic data. The production build excludes this route. To test the earlier Google sign-in against your own legacy backend, set VITE_LEGACY_API_URL in apps/web/.env.local to its origin and restart Vite. The old service must allow the browser origin. This is optional and separate from the new PostgreSQL service.
