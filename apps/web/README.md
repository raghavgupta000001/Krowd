# Eigen web

Follow the [workspace setup](../../README.md) first. Vite proxies /api to NestJS. Override API_PROXY_TARGET to change the target during host development.

Sign-in uses the Google client ID returned by the server. The browser uses same-origin cookies, and the API client retries an expired session once. Protected pages wait for the server profile. The sample /preview route contains synthetic data and is compiled out of production.

Use /dashboard to switch colleges or join an event, /invites to respond to invitations, /profile to edit your details and /manage for authorized college or club operations. Event duty access is enforced by the API.
