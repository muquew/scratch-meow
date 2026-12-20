#!/usr/bin/env bash
# Install the debug APK on the running emulator, launch it, wait until the game reports it is ready
# (relaunching once if the emulator was still busy), then check the screen shows the game's UI.
set -u
APK=android/app/build/outputs/apk/debug/app-debug.apk
PKG=com.guaguamiao.app
adb install -r "$APK"
ready=no
for attempt in 1 2 3; do
  adb logcat -c
  adb shell am force-stop "$PKG"
  adb shell am start -W -n "$PKG/.MainActivity"
  for _ in $(seq 1 30); do
    if adb logcat -d -s Capacitor/Console:* | grep -q "guaguamiao\] ready"; then ready=yes; break; fi
    sleep 2
  done
  [ "$ready" = yes ] && break
  echo "launch attempt $attempt: no ready signal after 60 s"
done
# a slow emulator can paint the first screen well after the page has rendered: poll the screen
for _ in $(seq 1 30); do
  adb exec-out screencap -p > android.png
  python scripts/ci/check-screenshot.py android.png android --quiet && break
  sleep 2
done
sleep 1 # let the dialog's entrance animation finish
adb exec-out screencap -p > android.png
adb logcat -d -s Capacitor/Console:* | tail -n 20
adb logcat -d | grep -E "AndroidRuntime|FATAL" | tail -n 20 || true
[ "$ready" = yes ] || echo "android: the game never reported ready"
python scripts/ci/check-screenshot.py android.png android
