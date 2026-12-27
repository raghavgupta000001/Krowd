# Try Krowd with a laptop and an Android phone

Start with a student on the laptop and a volunteer on the phone. Both use the same temporary event database. The Android preview in [Downloads](../downloads/) is a separate simulation that works without a server.

## Start the sample events

Use Node 24 with Corepack, Docker Compose v2, Bash and curl. From the repository root run

```sh
./ops/demo.sh
```

The first launch installs dependencies, builds the apps and starts PostgreSQL, Redis and Kafka. Leave this terminal open. Open [Choose a test account](http://127.0.0.1:5190/demo) using the numeric address. Only use fictional data. Keep this server on loopback and never share it through a tunnel.

## Connect the phone

Install Flutter and Android SDK platform tools on the laptop. Check `flutter doctor` and `adb devices`. Enable USB debugging on an unlocked Android phone and approve this computer. In a second terminal at the repository root run

```sh
./ops/phone.sh
```

The script builds **Krowd Demo**, installs it separately from **Krowd Preview** and forwards port 5190 over USB. Only the debug demo uses the test account chooser. Both the phone and browser use the local API. The regular app uses [Google sign in](../apps/mobile/README.md).

## Check someone in

1. In the browser choose **Student**, find **Portfolio Review**, select **Join event** and expand **My QR pass**. This event has one seat. If another test account already took it, cancel that booking first or use the confirmed account's pass.
2. On the phone choose **Door volunteer → Portfolio Review**. Tap refresh after registering. Tap **Scan in**, allow camera access and point the camera at the pass on the laptop. Open **Inside**. Tap **Scan out**, scan the same pass and check **Exited**.
3. Without a phone, copy **Show pass code** from the student view. Open a private window as **Door volunteer → Check-in → Portfolio Review**, paste the code and select **Record entry**. The browser also accepts a QR image.
4. To test [offline entry](event-day.md#edge), download the roster while connected, then disconnect USB. Use a fresh eligible pass for offline scanning. Restore the USB connection and run `adb reverse tcp:5190 tcp:5190`. Sync pending scans before clearing app data or stopping the demo.

## Explore each role

The green banner switches accounts. Use a private window for a second simultaneous account. Ordinary tabs share the same login.

| Choose | Try | What to look for |
| --- | --- | --- |
| Student | Discover → Ask Krowd → Tech events for pairs | Open Relay Hackathon, bookmark it, and check Saved. [Catalog answers](assistant.md) work without an AI key. |
| Student and Teammate | Relay Hackathon | Create a team and copy its invitation link. Open the link as Teammate in a private window, select **Join team**, then submit the team as Student. |
| Guest student | Select **Join waitlist** on Portfolio Review while the seat is taken | Check the waitlist. To try promotion, cancel the confirmed booking before checking anyone in. |
| Club admin | Studio → event editor | Create a draft, check for venue conflicts with the [planner](planner.md), publish and check the student catalog. |
| Club admin | Studio → Attendance forecast → Prototype Lab | Compare 20 confirmed guests with the [estimate](forecast.md) based on twelve earlier events. |
| Club admin | Studio → Krowd Copilot → Prototype Lab | Select **What if one gate closes?** and **Prepare plan**. Review staffing and discard the draft. [Watch the walkthrough](media/copilot.mp4). |
| Club admin and Guest student | Copilot → Portfolio Review | Invite `guest@example.test`, approve the plan, then open Invitations as Guest student. [Detailed steps](copilot.md). |
| Platform owner | Account menu → Operations | Register in a second browser profile and watch traffic and service status refresh. |

## Finish or restart

After a USB reconnect, run `adb reverse tcp:5190 tcp:5190` and reopen Krowd Demo. If you restart the demo server, sign out under **My ID** and choose a fresh session. To finish, run `adb reverse --remove tcp:5190`, turn off USB debugging when done and press Ctrl+C in the server terminal. The temporary event schema is removed. Docker data services stay up.

For infrastructure demos, run one stack at a time. [Surge and Pulse](event-day.md) cover burst registration, tracing and Grafana. [Atlas](atlas.md) covers Kubernetes, autoscaling and rollback. Each setup uses its own data and URLs. The test account chooser is exclusive to port 5190.
