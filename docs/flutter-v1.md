# Mobile API compatibility

The Flutter client still targets the deployed Express service. Keep that deployment on the old revision until the replacement passes these checks. The archived service now lives in legacy/express-api. Phase 1 supports the authentication, individual event roster, attendee and scan routes below. Team support and the mobile deployment cutover remain future work. The mobile bearer token lasts seven days. POST /users/logout with the bearer token to invalidate it on the new backend.

Paths below are relative to /api/v1. JSON responses use a data envelope and a message string. Authenticate event requests with Authorization Bearer and the token returned at login. IDs are opaque strings, including fields named _id.

| Request | Expected response |
| --- | --- |
| POST /users/login/google with googleToken | 200 with data.token and data.user containing _id, name, email, roles[], clubMemberships[] and qrCodeIdentifier |
| GET /events/my-club-events | 200 with data[] containing _id, title, clubName, date, startTime, endTime, location, image and participationType |
| GET /events/{eventId}/attendees | 200 with data.type (INDIVIDUAL or TEAM) and data.data[] |
| POST /events/{eventId}/scan with qrCodeIdentifier and scanType (IN or OUT) | 200 or 201 with message. Errors use 400 for duplicate, 403 for unauthorized participation and 404 for unknown passes. |

Individual rows contain _id, user.name and status. Team rows contain _id, teamName, leaderName, teamStatus and members[] with _id, name and status. The client also parses legacy flat attendee lists.

Before cutover, test both event types and scan directions with an authorized volunteer. Verify that other organizations cannot read the roster or submit scans. Keep tokens out of logs. Use a fresh PostgreSQL database and leave the old MongoDB data untouched.
