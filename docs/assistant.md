# Ask Krowd

For an upcoming event you manage, use [Krowd Copilot](copilot.md) in Studio to check venue conflicts and prepare gate staffing. Ask Krowd on Discover handles public catalog questions.

Open **Ask Krowd** on Discover to search across public college events. Try “Tech events for pairs”, “What’s open now?” or “Find a concert”. Open a result and ask “Where is it?” to check that event's venue. You can use both pages without signing in.

## How answers work

Discover ranks PostgreSQL full-text matches across titles, categories, descriptions, venues, clubs and campuses. Title matches get extra weight. A short activity dictionary connects words such as “concert” to music. If ranked search finds nothing, Discover also tries a substring search.

Ask Krowd recognizes English phrases about team size, registration and dates such as today, tomorrow and this weekend. It retrieves up to three matching public events. Drafts, archived events, cancellations and events that have ended are excluded. “Open now” refers to the registration window. An open event may have a waitlist. Seat counts can change before you register.

**Get a local AI pick** asks Qwen to select one of those matches using your optional preference. The model sees your question and preference, numbered titles, campuses, brief description excerpts and team rules. Keep personal details out of both text fields. The API sends no account records, participant lists or pass codes.

Qwen returns a source number and two fact keys. The API validates the selection, checks the listings again and fills in the facts and link from the database. A withdrawn selection can produce a request to search again. The assistant cannot register anyone, modify listings or verify prices.

## Enable recommendations locally

Follow the [demo setup](development.md#try-krowd-without-google) through the build step. With Ollama running on the host, download the model once and start the demo.

```sh
ollama pull qwen2.5:3b
OLLAMA_ORIGIN=http://127.0.0.1:11434 node tests/local-demo.cjs
```

Open [Discover](http://127.0.0.1:5190/dashboard), ask “Tech events” and select **Get a local AI pick**. Look for **Local AI · Qwen**. No cloud API key is needed.

Leave `OLLAMA_ORIGIN` unset for catalog-only operation. For the Compose API, use `http://host.docker.internal:11434` only if the host service is privately reachable from the container. The container's own loopback address cannot reach the host. On Linux with Ollama listening only on host loopback, use the host demo above. Keep the model service private.

Each API process allows one inference at a time. A busy model, invalid response or timeout falls back to catalog answers. The timeout is 60 seconds. After a request or parsing error, the API waits 30 seconds before trying the model again. If recommendations keep falling back, check `ollama list`, the configured origin and connectivity from the API process.

## Verify the API

With the demo running, try a public question through the web proxy.

```sh
curl -fsS http://127.0.0.1:5190/api/v2/assistant \
  -H 'X-Krowd: web' -H 'Content-Type: application/json' \
  -d '{"question":"Tech events for pairs","offset":330}'
```

To exercise local inference, send a preference with the request.

```sh
curl -fsS http://127.0.0.1:5190/api/v2/assistant \
  -H 'X-Krowd: web' -H 'Content-Type: application/json' \
  -d '{"question":"Tech events","useModel":true,"preference":"I like building prototypes"}'
```

`POST /api/v2/assistant` requires a question of 2–240 characters. The optional preference accepts up to 100 characters. Use `campus` (UUID), `category`, `from` (inclusive) and `until` (exclusive) to narrow discovery. Timestamps use UTC ISO strings. The local date offset is minutes east of UTC and defaults to 330. For an event follow-up, supply its UUID as `eventId` with a question such as “Can I join alone?”.

The response includes `mode` (`catalog` or `local`), `message` and `sources`. Each source includes the event ID, title, campus, start time and two facts. Open `/events/{id}` for the listing. An empty array indicates no available answer. When present, `canRefine` indicates whether local inference is configured.

The [test commands](development.md#verify-changes) cover retrieval, question parsing, model failures and changes during inference. CI also runs `./tests/smoke.sh` through the Compose web proxy without downloading a model.
