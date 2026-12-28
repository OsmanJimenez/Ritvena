#!/usr/bin/env bash
set -euo pipefail
if [ ! -c /dev/kvm ]; then
  echo "::error::Mandatory Android runtime not available (no KVM). APK compile does not prove runtime."
  exit 1
fi
sudo chmod a+rw /dev/kvm
SDK="${ANDROID_HOME:?}"
MANAGER="$SDK/cmdline-tools/19.0/bin/sdkmanager"
export ANDROID_USER_HOME="$RUNNER_TEMP/ritvena-android-user"
export ANDROID_AVD_HOME="$ANDROID_USER_HOME/avd"
mkdir -p "$ANDROID_AVD_HOME" "$RUNNER_TEMP/ritvena-runtime-screenshots"
set +o pipefail
yes | timeout 300 "$MANAGER" --sdk_root="$SDK" emulator 'system-images;android-35;default;x86_64'
set -o pipefail
echo no | timeout 120 "$SDK/cmdline-tools/19.0/bin/avdmanager" create avd --force --name ritvena_api35 --package 'system-images;android-35;default;x86_64' --device pixel_5
export PATH="$SDK/platform-tools:$PATH"
"$SDK/emulator/emulator" -avd ritvena_api35 -no-window -gpu swiftshader_indirect -no-audio -no-snapshot -no-boot-anim -memory 3072 -cores 2 -accel on > "$RUNNER_TEMP/ritvena-emulator.log" 2>&1 &
pid=$!
cleanup() {
  if [ -n "${serial:-}" ]; then
    timeout 20 adb -s "$serial" exec-out screencap -p > "$RUNNER_TEMP/ritvena-runtime-screenshots/final-screen.png" || true
    timeout 20 adb -s "$serial" logcat -d > "$RUNNER_TEMP/ritvena-logcat.log" || true
    timeout 20 adb -s "$serial" emu kill || true
  fi
  kill "$pid" 2>/dev/null || true
}
trap cleanup EXIT
timeout 240 adb wait-for-device
mapfile -t devices < <(adb devices | awk '$2=="device" { print $1 }')
[[ "${#devices[@]}" == 1 && "${devices[0]}" =~ ^emulator-[0-9]+$ ]]
serial="${devices[0]}"
adb_cmd() { adb -s "$serial" "$@"; }
[[ "$(adb_cmd shell getprop ro.kernel.qemu | tr -d '\r')" == 1 || "$(adb_cmd shell getprop ro.boot.qemu | tr -d '\r')" == 1 ]]
for i in $(seq 1 90); do
  if [ "$(timeout 10 adb -s "$serial" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ]; then break; fi
  kill -0 "$pid" || { tail -80 "$RUNNER_TEMP/ritvena-emulator.log"; exit 1; }
  sleep 4
done
test "$(adb_cmd shell getprop sys.boot_completed | tr -d '\r')" = 1
adb_cmd shell pm path android | grep -q '^package:'
adb_cmd shell input keyevent 82
adb_cmd shell svc power stayon true
adb_cmd shell settings put global window_animation_scale 0
adb_cmd shell settings put global transition_animation_scale 0
adb_cmd shell settings put global animator_duration_scale 0
# The captured fixture failure was a Quickstep launcher ANR, not a Ritvena ANR.
# Isolate only that exact emulator system package. Never stop the app under test
# or hide Android app ANRs; all instrumentation failures remain hard failures.
if adb_cmd shell pm path com.android.launcher3 | grep -q '^package:'; then
  adb_cmd shell am force-stop com.android.launcher3
  echo "Isolated disposable AOSP Quickstep launcher before app instrumentation."
fi
sleep 8
timeout 120 adb -s "$serial" install -r android/app/build/outputs/apk/debug/app-debug.apk
timeout 120 adb -s "$serial" install -r android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
if [[ "${PHOTOLAYRA_OTA_FIXTURE:-false}" == true ]]; then
  test_class=dev.osmanjimenez.ritvena.ota.RitvenaOtaIntegrationTest
else
  test_class=dev.osmanjimenez.ritvena.BundledAppTest
fi
timeout 600 adb -s "$serial" shell am instrument -w -r -e class "$test_class" dev.osmanjimenez.ritvena.test/androidx.test.runner.AndroidJUnitRunner | tr -d '\r' | tee "$RUNNER_TEMP/ritvena-instrumentation.log"
grep -Eq '^OK \(1 test\)' "$RUNNER_TEMP/ritvena-instrumentation.log"
grep -q '^INSTRUMENTATION_CODE: -1$' "$RUNNER_TEMP/ritvena-instrumentation.log"
! grep -Eq 'FAILURES!!!|INSTRUMENTATION_FAILED|Process crashed' "$RUNNER_TEMP/ritvena-instrumentation.log"
echo "Android runtime instrumentation $test_class completed on API 35." >> "$GITHUB_STEP_SUMMARY"
# Existing normal smoke still supplies and verifies real screenshot evidence.
# Fixture APK and encrypted bundles are never uploaded. Fixture logs only.
if [[ "${PHOTOLAYRA_OTA_FIXTURE:-false}" != true ]]; then
  for shot in 01-home 02-trim 03-split; do
    timeout 20 adb -s "$serial" exec-out run-as dev.osmanjimenez.ritvena cat "files/qa/$shot.png" > "$RUNNER_TEMP/ritvena-runtime-screenshots/$shot.png"
    test -s "$RUNNER_TEMP/ritvena-runtime-screenshots/$shot.png"
  done
  if adb_cmd shell run-as dev.osmanjimenez.ritvena test -s files/qa/04-dark-split.png; then
    if ! timeout 20 adb -s "$serial" exec-out run-as dev.osmanjimenez.ritvena cat files/qa/04-dark-split.png > "$RUNNER_TEMP/ritvena-runtime-screenshots/04-dark-split.png"; then
      rm -f "$RUNNER_TEMP/ritvena-runtime-screenshots/04-dark-split.png"
    fi
  fi
  python3 - "$RUNNER_TEMP/ritvena-runtime-screenshots" <<'PYTEST'
from pathlib import Path
import sys,struct
root=Path(sys.argv[1])
files=[root/f"{shot}.png" for shot in ["01-home","02-trim","03-split"]]
for p in files:
 b=p.read_bytes()
 assert b[:8]==b"\x89PNG\r\n\x1a\n",p
 w,h=struct.unpack(">II",b[16:24])
 assert min(w,h)>=320 and len(b)>1000,(p,w,h,len(b))
 print("Verified Android screenshot",p.name,w,h,len(b))
dark=root/"04-dark-split.png"
if dark.exists():
 b=dark.read_bytes()
 light=(root/"03-split.png").read_bytes()
 if len(b)>1000 and b[:8]==b"\x89PNG\r\n\x1a\n" and b!=light and b[16:24]==light[16:24]:
  print("Verified distinct optional Android dark screenshot",dark.name,len(b))
 else:
  dark.unlink()
  print("Optional dark screenshot discarded (duplicate or invalid)")
else:
 print("Optional dark screenshot unavailable; dark DOM assertion still mandatory")
PYTEST
fi
