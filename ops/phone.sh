#!/usr/bin/env bash
# Install the isolated Flutter demo and forward its local API over USB.
set -euo pipefail
cd "$(dirname "$0")/../apps/mobile"
base=http://127.0.0.1:5190
if ! curl -fsS --max-time 5 "$base/demo" | grep -q 'Choose a test account'; then
  echo 'Start ./ops/demo.sh in another terminal first.' >&2
  exit 1
fi
if ! adb get-state 2>/dev/null | grep -qx device; then
  adb devices -l
  echo 'Connect one unlocked Android phone and allow USB debugging. For multiple devices set ANDROID_SERIAL.' >&2
  exit 1
fi
flutter pub get
flutter build apk --debug --no-pub -t lib/demo.dart \
  --dart-define=KROWD_DEMO=true --dart-define=KROWD_API_BASE="$base/api/v1"
adb reverse tcp:5190 tcp:5190
adb install -r build/app/outputs/flutter-apk/app-debug.apk
adb shell am start -n io.github.raghavgupta000001.krowd.demo/io.github.raghavgupta000001.krowd.MainActivity
