# Eigen web

Follow the [workspace setup](../../README.md) first. Vite proxies /api to NestJS. Override API_PROXY_TARGET to change the target during host development.

Sign-in uses the Google client ID returned by the server. The browser uses same-origin cookies, and the API client retries an expired session once. Protected pages wait for the server profile. The sample /preview route contains synthetic data and is compiled out of production.

The landing page and college, club and event details are public. Use /saved for bookmarks, /my-events for registration history, /invites to respond to invitations, /profile to edit your details, /studio to publish events, and /manage for college or club permissions. The API enforces access to each resource.
