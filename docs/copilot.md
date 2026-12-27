# Krowd Copilot

Copilot prepares a gate plan for one upcoming event. A manager can check the venue, compare projected turnout with confirmed registrations, assign gates to existing volunteers and invite more people. Managers review the exact changes before saving.

[![Studio reviewing a gate closure for Prototype Lab with 20 confirmed guests and 16 expected arrivals](media/copilot.jpg)](media/copilot.jpg)

## Try it locally

Follow the [local account demo](development.md#try-krowd-without-google) through the build step. Use this command to start the demo with synthetic attendance history.

```sh
node tests/local-demo.cjs --forecast-demo
```

If the [Pulse stack](event-day.md) is already running, reuse its PostgreSQL, Redis and Kafka containers. Skip the default Compose startup and set `COMPOSE_PROJECT_NAME=krowd-pulse` before the demo command. To enable local Qwen, follow the [Ollama setup](assistant.md#enable-recommendations-locally). With Pulse and the model running, use this command.

```sh
COMPOSE_PROJECT_NAME=krowd-pulse OLLAMA_ORIGIN=http://127.0.0.1:11434 node tests/local-demo.cjs --forecast-demo
```

1. Open [the account chooser](http://127.0.0.1:5190/demo). Select **Club admin → Studio → Krowd Copilot → Prototype Lab**.
2. Select **What if one gate closes?** and leave two gates open in the baseline. Choose **Local AI · Qwen** if enabled and select **Prepare plan**. The sample has 20 confirmed guests and one waitlisted guest. The [forecast](forecast.md) estimates 16 arrivals. With one gate closed, the remaining entrance must be ready for all 20 confirmed guests.
3. Select **Discard review**. Switch to **Portfolio Review** to see an existing volunteer. Enter `guest@example.test` or import a CSV. Confirm the listed recipients and gate duties. Select **Approve and invite 1**.
4. Switch to **Door volunteer** and open **Check-in → Portfolio Review**. The desk shows the assigned gate. Switch to **Guest student** and accept the invitation under **Invitations**. As club admin, prepare and approve a fresh plan to assign the new volunteer.
5. To test a conflict, schedule a second listing for the same venue and time. Prepare a new plan. **Review new time in editor** opens the event editor with a suggested start and the original duration. Verify the registration window and save separately. Recheck staffing after any schedule change.

Use only fictional addresses in the demo. Ctrl+C shuts down the harness and removes its temporary data. The preview APK does not include Studio.

## What gets approved

| Step | Effect |
| --- | --- |
| Prepare | Reads authorized event data, calculates staffing, checks the venue and returns a review valid for ten minutes. No writes. |
| Discard or edit | Drops the current review. No invitations are created. |
| Approve | Saves a versioned plan and creates only the reviewed in-app volunteer invitations. Records the manager and actions in the audit log. |
| Accept | The recipient accepts through Krowd's existing invitation flow. The issuer's authority is checked again. |
| Refresh | A new preview reflects updated duties and registrations. The previous approved plan remains active until another plan is approved. |

**Gate staffing.** Set the number of open gates and your own guests-per-volunteer assumption. The desk needs at least one volunteer per gate, or the confirmed count divided by guests per volunteer rounded up, whichever is greater. This is a planning estimate. Check actual scanner speed, venue requirements and peak arrival times. Existing volunteers are assigned round-robin in stable account order. A changed roster can move volunteers between gates. Preview the assignments again after staffing changes.

**Invitations.** Paste up to 50 addresses or export one email column to a CSV up to 16 KB. An optional first row may contain `email`. The browser reads the file locally. Duplicate addresses collapse, and your own address, current event staff and pending invites are skipped. Invitations expire after seven days and appear in Krowd. They do not send external email or grant immediate access. Only accepted event volunteers count toward staffing.

**Venue checks.** The [calendar rules](planner.md) apply, excluding the event itself. A suggested time is a calendar opening. Confirm it with the venue coordinator. Approval leaves event times and capacity unchanged. Volunteers stop seeing an old gate assignment if the venue or times change.

## How the assistant works

The [controller](../apps/api/src/copilot.ts) checks club management permissions and retrieves counts, attendance history, calendar conflicts and event staff in a consistent database snapshot. This requires club management, college administration or platform owner access. An event assignment by itself does not grant permission to invite people.

The default [rules](../apps/api/src/briefing.ts) recognize staffing, full capacity, gate closure, connectivity and scheduling questions. Local Qwen can choose one of these five scenarios. It receives the question, confirmed and waiting counts, number of gates and a conflict flag. Leave personal details out of the question. The model receives no roster, invitation list or approval credentials from Krowd. Unexpected output, timeouts and an unavailable model trigger the rules fallback. The application calculates all numbers and handles every write.

The Studio API uses the existing session and `X-Krowd: web` header. Paths are relative to `/api/v2/events/{id}/copilot`.

| Request | Behaviour |
| --- | --- |
| `GET` | Read the latest approved snapshot for this event. |
| `POST` | Send `question`, `gates`, `perVolunteer`, `emails` and optional `useModel`. Review the plan, recipients and skipped addresses. |
| `POST /approve` | Submit only the returned `approval` value. Keep this signed value private because it includes the submitted addresses. |

Approval binds the manager, event, settings, scenario and reviewed facts. Under an event lock, the server rechecks permission, recalculates the plan and rejects stale reviews. Retrying the same valid approval returns the original result. Invitations, the plan and audit entries commit together. Approved plans retain volunteer names and gate assignments. The raw question and invitation addresses are excluded from the plan. API replicas must share a stable `JWT_SECRET`.

## Repeat the checks

The [test suite](development.md) covers selection, invalid model output, CSV validation, permissions, duplicate approvals, changing schedules and volunteer visibility. With the workspace built and Qwen available on the host, run the optional [five-question evaluation](../tests/copilot-eval.cjs).

```sh
node tests/copilot-eval.cjs
```

The evaluation checks tool selection on five fixed prompts with synthetic counts. It makes no database changes and does not measure accuracy on unrestricted questions.
