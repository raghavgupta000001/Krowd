# Share Krowd from a laptop

Use this for a supervised demo with sample data. Your laptop runs the server and needs to stay awake. The tunnel makes the site publicly reachable. Anyone with access can browse the catalog and use public endpoints. Use a test Google account for sign-in and keep real student information out of the demo.

## 1. Prepare the server

Install Docker with Compose v2.24.4 or newer, OpenSSL, curl and the [ngrok agent](https://ngrok.com/download). Run from the repository root.

```sh
./ops/share.sh up
./ops/share.sh check
```

Open [the catalog](http://127.0.0.1:5280/dashboard). This stack builds the React app, runs NestJS in production mode and starts separate PostgreSQL, Kafka and Redis containers under the Compose project `krowd-share`. Nginx serves static assets and proxies the API, including live event streams. It publishes only port 5280 on loopback. The test identity picker, sample dashboard, Swagger and Vite routes are unavailable here.

The first run generates database and signing secrets in the ignored file `.krowd/share.env`. Keep this file private and retain it alongside the share volumes. The seed command creates two sample colleges and skips existing events with the same titles. The local model is disabled for this public surface. Ask Krowd still uses catalog search.

## 2. Share over HTTPS

Sign in to ngrok and follow the [agent setup instructions](https://dashboard.ngrok.com/get-started/setup/linux) on the computer that runs Docker. Keep your token out of the repository, chat and screenshots. You can also supply it through the agent's `NGROK_AUTHTOKEN` environment variable.

```sh
./ops/share.sh tunnel
```

Open the HTTPS forwarding address printed by ngrok. On the free plan, visitors may see an ngrok warning page first. Test from a phone on a different network. The helper disables local request inspection. Keep the terminal open. Never forward the test harness on 5190, Vite on 5180, the API directly or a data service.

## 3. Enable Google login if needed

Public discovery works without Google. For sign-in, configure the exact HTTPS origin, including the scheme and excluding paths, in your Google Web OAuth client. Place the following settings in `.krowd/share.env` below the generated values and rerun `./ops/share.sh up`.

```dotenv
GOOGLE_CLIENT_ID=your-web-client-id.apps.googleusercontent.com
```

Use the HTTPS address for authenticated sessions. Production cookies require HTTPS. No organizer permissions are granted on signup. To bootstrap management, sign in with your test account, open a database session and look up that verified account's Google subject.

```sh
docker compose --env-file .krowd/share.env -p krowd-share -f docker-compose.yml -f compose.ngrok.yaml exec db psql -U krowd -d krowd
```

```sql
SELECT "googleSub" FROM "User" WHERE email = 'your-test-address@example.com';
```

Exit with `\q`. Set `KROWD_SHARE_OWNER` to that subject in the same private file, rerun `./ops/share.sh up` and refresh. If the forwarding address changes, update the Google origin. The regular Flutter app also needs its Android OAuth client and the tunnel URL with the `/api/v1` suffix. The offline preview APK does not connect to the tunnel.

## 4. Stop or troubleshoot

Press Ctrl+C in the tunnel terminal to end public access. To inspect startup or stop the local share stack, run these commands.

```sh
./ops/share.sh logs
./ops/share.sh down
```

Stopping preserves the dedicated database and broker volumes. The regular development stack is independent. If you see a gateway error after replacing the API container, wait for startup and rerun the check. For release use, validate capacity, user access, backup restoration and availability on the target infrastructure. A laptop and a single Kafka broker have no failover.
