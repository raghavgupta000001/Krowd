# Event planner

Use the [local demo](development.md#try-krowd-without-google) as **Club admin** and open **Studio → Plan an event**. Club managers, college admins and the platform owner can plan for clubs they manage. An assignment to one event does not grant access to plan another.

1. Enter a short brief such as “Pairs build a web app and present a working demo”. Use **Innovation lab** and the start time shown for **Relay Hackathon**. Set a two-hour duration and two people per team.
2. **Check plan** keeps your wording and checks the calendar and capacity. **Plan with local AI** also asks [local Qwen](assistant.md#enable-recommendations-locally) to draft a title, description and category. Only the brief goes to the model. Omit private details. If the model is unavailable the planner uses the brief directly.
3. Select **Use next slot** to move the plan past the conflicting event, or edit the original time yourself. Review every field. AI can invent details even with a short brief.
4. Select **Save draft**. Publishing requires a separate action in Studio. The normal event editor remains available through **Create event**.

The planner compares venue names after trimming surrounding spaces and ignoring case. It checks public listings on the same campus and the selected club's drafts. It skips cancellations and archived events. The next slot preserves the duration and fits within seven days. Back-to-back events are allowed. More than 500 relevant calendar entries triggers a manual check.

The result is a snapshot. Venue aliases, other clubs' drafts and bookings outside Krowd can cause conflicts. Changing the venue or time in the editor does not rerun the check. Confirm the reservation with the venue coordinator.

## API

Send an authenticated `POST /api/v2/clubs/{id}/plan` with the `X-Krowd: web` header and a JSON body like this one.

```json
{
  "brief": "Pairs build a web app and present a working demo",
  "location": "Innovation lab",
  "startsAt": "2030-03-02T08:30:00Z",
  "minutes": 120,
  "capacity": 50,
  "teamSize": 2,
  "useModel": false
}
```

Choose a future start, a duration of 15–1440 minutes and a team size of 1–100. The response contains `writer`, `draft`, `venue` and `checklist`. This endpoint has no write operations. Saving goes through the existing authenticated event creation route with `published: false`, event validation and audit logging.
