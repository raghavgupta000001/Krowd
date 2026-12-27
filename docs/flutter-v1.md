# Mobile API compatibility

The [Flutter app](../apps/mobile/README.md) now talks to NestJS. The Express service under `legacy/express-api` is a historical reference. This setup starts with PostgreSQL and does not migrate MongoDB accounts or sessions.

All paths below are relative to `/api/v1`. Send the mobile token in `Authorization: Bearer <token>` after login. IDs are opaque strings. The mobile session lasts seven days. The app stores credentials in secure storage and checks the server address and expiry before reuse. Logout clears the local credentials even if the server cannot be reached. In that case the remote session may remain valid until expiry.

| Request | Contract |
| --- | --- |
| `POST /users/login/google` | Send `googleToken`. Read `data.token` and `data.user`, including `_id`, `name`, `email` and `qrCodeIdentifier`. |
| `POST /users/logout` | Revoke the current mobile token. |
| `GET /events/my-club-events` | Read staff assignments in `data[]`. Each event includes `_id`, `title`, `clubName`, `date`, `endsAt`, `startTime`, `endTime`, `location`, `image` and `participationType`. |
| `GET /events/{id}/edge` | Fetch a staff permit, event public key, expiry and confirmed pass digests with their status and scan versions. |
| `POST /events/{id}/edge` | Submit one queued scan. Check the returned `result` even on HTTP 200. Reuse the same request ID and payload for a retry. See the [request schema](../apps/api/src/edge.ts) and [gate procedure](event-day.md#edge). |
| `GET /events/{id}/attendees` | Read `data.type` (`INDIVIDUAL` or `TEAM`), `data.canExport` and `data.data[]`. |
| `POST /events/{id}/scan` | Send `qrCodeIdentifier` and `scanType` (`IN` or `OUT`). Success returns HTTP 200 with top-level `message`, `name`, `team`, `direction` and `scannedAt`. |

## Reading attendance

Individual rows contain `_id`, `user.name` and `status`. Team rows contain `_id`, `teamName`, `leaderName`, `teamStatus` and `members[]` with `_id`, `name` and `status`. Only confirmed participants appear. Mixed teams have a summary status of `REGISTERED`. Count people by each member's status. The app offers PDF export when `canExport` is true. The web API also checks permissions for CSV export and manual entry on the server.

## Scanning and retries

The scanner accepts the raw UUID from a personal event pass or a mobile account QR. Both require a confirmed registration in the selected event. An exit requires a prior entry. A participant may enter again after leaving.

Flutter sends a fresh UUID in `Idempotency-Key` for each scan and retries once with the same key after a timeout or transport failure. Repeating that request as the same staff member returns the original scan time. Refresh the roster for current status. A changed action with the same key returns 409.

Malformed requests and invalid transitions return 400. An expired session returns 401. Missing staff access or confirmed participation returns 403. Unknown pass codes return 404. Inactive events return 409.
