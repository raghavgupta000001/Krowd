# Attendance forecast

Open **Studio → Attendance forecast** and select an upcoming published event. The estimate covers people confirmed when you load it. Select **Refresh estimate** to recalculate after registrations or early check-ins. The forecast is for staffing and supplies. Always reserve room for everyone confirmed.

## Try it locally

Use the [demo setup](development.md#try-krowd-without-google) through the build step. Start a fresh demo with the optional fixture.

```sh
node tests/local-demo.cjs --forecast-demo
```

For the planner's local writing feature too, start Ollama with [Qwen installed](assistant.md#enable-recommendations-locally) and use this launch command instead.

```sh
OLLAMA_ORIGIN=http://127.0.0.1:11434 node tests/local-demo.cjs --forecast-demo
```

Choose [Club admin](http://127.0.0.1:5190/demo), open [Studio](http://127.0.0.1:5190/studio) and select **Prototype Lab**. On a fresh fixture, expect 16 arrivals out of 20 confirmed, with one waitlisted person excluded. **Code Sprint** shows what happens before enough people register. The twelve past sessions use synthetic registration statuses in the temporary demo schema. They have no scan history. The example illustrates the calculation and provides no evidence about accuracy on real campuses.

## Which data counts

The authenticated endpoint `GET /api/v2/events/{id}/forecast` requires management access to the host club. A single event assignment is insufficient. Draft, live, past, cancelled and archived targets are unavailable. The response contains totals and model diagnostics only. No external model service is involved.

Krowd considers the last 100 completed, published, uncancelled events from the same club, including archived history. A qualifying event needs at least five confirmed participants and one recorded arrival. Each confirmed participant counts once, including each team member. Both IN and OUT mean the participant arrived. A waitlist entry never counts. The API returns `prediction: null` until five events qualify and five people are confirmed for the target.

## How to interpret the number

- The model uses five-nearest-neighbor regression. It compares category, team format, duration and confirmed headcount. A category or format mismatch adds two distance units each. Doubling or halving headcount adds one unit. Doubling or halving duration adds half a unit. Closer events have greater weight, using `1 / (1 + distance)`.
- Each example's outcome is its recorded arrivals divided by its confirmed count. Krowd estimates the turnout fraction, multiplies by the current confirmed count and rounds to a person. The displayed number stays between recorded arrivals and the number confirmed.
- To compare methods, Krowd predicts up to ten recent historical events using only events completed by each one's start. With at least three comparisons it shows mean absolute error in percentage points. If the unweighted club mean ties or beats the neighbors on these comparisons, Krowd uses that mean. With fewer comparisons the neighbor estimate is preliminary.

Historical comparisons use final rosters and guide method selection. They do not measure accuracy several days before registration closes. Excluding events without recorded arrivals can overstate turnout, and incomplete scans can understate it. For a real pilot, record the estimate and roster size at a consistent lead time and compare with completed attendance on new events before relying on it for planning.
