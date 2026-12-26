#!/usr/bin/env bash
set -euo pipefail
if [ ! -c /dev/kvm ]; then
  echo "::notice::Runtime Android not executed: KVM unavailable. APK compile does not prove runtime."
  echo 'Android runtime: NOT executed (no KVM).' >> "$GITHUB_STEP_SUMMARY"
  exit 0
fi
sudo chmod a+rw /dev/kvm
SDK="${ANDROID_HOME:?}"
MANAGER="$SDK/cmdline-tools/19.0/bin/sdkmanager"
export ANDROID_USER_HOME="$RUNNER_TEMP/ritvena-android-user"
export ANDROID_AVD_HOME="$ANDROID_USER_HOME/avd"
mkdir -p "$ANDROID_AVD_HOME"
set +o pipefail
yes | "$MANAGER" --sdk_root="$SDK" emulator 'system-images;android-35;default;x86_64'
set -o pipefail
echo no | "$SDK/cmdline-tools/19.0/bin/avdmanager" create avd --force --name ritvena_api35 --package 'system-images;android-35;default;x86_64' --device pixel_5
export PATH="$SDK/platform-tools:$PATH"
"$SDK/emulator/emulator" -avd ritvena_api35 -no-window -gpu swiftshader_indirect -no-audio -no-snapshot -no-boot-anim -memory 3072 -cores 2 -accel on > "$RUNNER_TEMP/ritvena-emulator.log" 2>&1 &
pid=$!
trap 'adb emu kill || true; kill "$pid" || true' EXIT
timeout 240 adb wait-for-device
for i in $(seq 1 90); do
  if [ "$(adb shell getprop sys.boot_completed | tr -d "\r")" = 1 ]; then break; fi
  kill -0 "$pid" || { tail -80 "$RUNNER_TEMP/ritvena-emulator.log"; exit 1; }
  sleep 4
done
test "$(adb shell getprop sys.boot_completed | tr -d "\r")" = 1
adb shell input keyevent 82 || true
adb shell svc power stayon true
# Install explicitly so Gradle does not uninstall the tested package before evidence is collected.
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
adb install -r android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
adb shell am instrument -w -r dev.osmanjimenez.ritvena.test/androidx.test.runner.AndroidJUnitRunner | tee "$RUNNER_TEMP/ritvena-instrumentation.log"
grep -Eq 'OK \(1 test\)' "$RUNNER_TEMP/ritvena-instrumentation.log"
! grep -Eq 'FAILURES!!!|INSTRUMENTATION_FAILED|Process crashed' "$RUNNER_TEMP/ritvena-instrumentation.log"
echo 'Android runtime instrumentation completed on API 35.' >> "$GITHUB_STEP_SUMMARY"
mkdir -p "$RUNNER_TEMP/ritvena-runtime-screenshots"
for shot in 01-home 02-trim 03-split 04-dark-split; do
  adb exec-out run-as dev.osmanjimenez.ritvena cat "files/qa/$shot.png" > "$RUNNER_TEMP/ritvena-runtime-screenshots/$shot.png"
  test -s "$RUNNER_TEMP/ritvena-runtime-screenshots/$shot.png"
done

python3 - "$RUNNER_TEMP/ritvena-runtime-screenshots" <<'PYTEST'
from pathlib import Path
import sys,struct
root=Path(sys.argv[1])
files=list(root.glob("*.png"))
assert len(files)==4,files
for p in files:
 b=p.read_bytes()
 assert b[:8]==b"\x89PNG\r\n\x1a\n",p
 w,h=struct.unpack(">II",b[16:24])
 assert min(w,h)>=320 and len(b)>1000,(p,w,h,len(b))
 print("Verified Android screenshot",p.name,w,h,len(b))
PYTEST
