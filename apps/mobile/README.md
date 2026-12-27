# Krowd mobile

The Flutter app lets staff view assigned events, check the roster and scan people in and out. Organizers can export a PDF roster. Students can show their account QR from the profile. Each team member checks in individually.

## Try the live demo over USB

Follow the [laptop and phone walkthrough](../../docs/tour.md). Run `./ops/demo.sh` from the repository root and `./ops/phone.sh` in a second terminal with one authorized Android phone. **Krowd Demo** shares fictional accounts with the browser and installs separately from the regular app and offline preview.

## Edge at a real gate

Use the regular app with a staff account. Open the assigned event, tap **Offline entry**, name the gate and select **Download or refresh roster** while online. Scan the signed event pass from the student's registration page. Keep the screen open after reconnecting until pending scans reach zero. Review any conflicts before closing the gate.

See the [gate procedure](../../docs/event-day.md#edge) for offline limits, device storage and reconciliation. The downloadable preview below only simulates attendance.

## Offline Android preview

The separate `lib/preview.dart` entry point opens the same event roster screen with five fictional attendees. Tap **Try in**, choose a pass and check **Inside**. Use **Try out** and check **Exited**. Restart the app to reset. The preview simulates a scan without using a camera, account or server.

To build the preview from this directory with the Flutter and Android SDKs installed, run these commands.

```sh
flutter pub get
flutter build apk --release --target-platform android-arm64 --split-per-abi -t lib/preview.dart
```

The output is `build/app/outputs/flutter-apk/app-arm64-v8a-release.apk`. This ARM64 preview uses the development signing key and a separate application ID ending in `.preview`. Keep production signing keys outside the repository. Use the normal `lib/main.dart` entry point for real accounts, QR scanning and server-backed attendance.

## Run on an Android emulator

Use Flutter 3.44.0 as in CI. Start Docker Compose from the repository root and open an Android emulator with Google Play services.

```sh
docker compose up --build -d --wait
cd apps/mobile
flutter pub get
flutter run
```

Android debug builds use `http://10.0.2.2:3100/api/v1` to reach the development machine. Other debug targets default to `http://127.0.0.1:3100/api/v1`. On a physical phone, provide an HTTPS address reachable from the phone. Include the `/api/v1` suffix.

```sh
flutter run --dart-define=KROWD_API_BASE=https://your-host.example/api/v1 \
  --dart-define=GOOGLE_CLIENT_ID=your-web-client-id
```

Use the same Google web client ID as the API. Register the Android application ID and signing certificate with your Google project. For iOS, configure the native Google client and URL scheme. Allow camera access for scanning. Staff need an event assignment or an admin role covering the event.

Profile and release builds require an explicit HTTPS API. Before distributing the Android app, confirm the application ID and replace the development signing configuration. Verify Google login and camera scanning on a physical device. The repository does not provision a hosted backend.

## Test without Google

Run `flutter analyze` and `flutter test` from this directory for the offline checks. To include both live tests, run `flutter pub get` here and follow the [local demo setup](../../docs/development.md#try-krowd-without-google) through the build step. Leave port 5190 free. From the repository root, run the same command as CI.

```sh
node tests/local-demo.cjs --test-mobile
```

The command starts a fresh demo, runs Flutter tests and removes the temporary schema on completion. These tests use simulated Google identities, test storage and real HTTP requests to NestJS. They exercise both kinds of roster, entry, exit, export permissions and session revocation. They do not exercise native Google sign-in or the physical camera.

See the [v1 API contract](../../docs/flutter-v1.md) for scan retry behavior and status codes.
