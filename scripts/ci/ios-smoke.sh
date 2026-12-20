#!/usr/bin/env bash
# Boot an iPhone simulator, install the unsigned simulator build, launch it, wait until the game
# reports it is ready (relaunching if the simulator was still busy booting), then check the screen.
set -u
UDID=$(xcrun simctl list devices available --json | python -c '
import json, sys
d = json.load(sys.stdin)["devices"]
print(next(x["udid"] for r in sorted(d, reverse=True) if "iOS" in r for x in d[r] if x["name"].startswith("iPhone")))')
echo "simulator $UDID"
xcrun simctl boot "$UDID"
xcrun simctl bootstatus "$UDID" -b
APP=$(find build/ios/Build/Products/Debug-iphonesimulator -maxdepth 1 -name '*.app' | head -n 1)
BUNDLE=com.guaguamiao.app
xcrun simctl install "$UDID" "$APP"
ready=no
for attempt in 1 2 3; do
  xcrun simctl terminate "$UDID" "$BUNDLE" 2>/dev/null || true
  xcrun simctl launch --console-pty "$UDID" "$BUNDLE" > ios-console.log 2>&1 &
  for _ in $(seq 1 30); do
    if grep -aq "guaguamiao\] ready" ios-console.log; then ready=yes; break; fi
    sleep 2
  done
  [ "$ready" = yes ] && break
  echo "launch attempt $attempt: no ready signal after 60 s"
done
# a slow emulator can paint the first screen well after the page has rendered: poll the screen
for _ in $(seq 1 30); do
  xcrun simctl io "$UDID" screenshot ios.png
  python scripts/ci/check-screenshot.py ios.png ios --quiet && break
  sleep 2
done
sleep 1 # let the dialog's entrance animation finish
xcrun simctl io "$UDID" screenshot ios.png
grep -a "guaguamiao" ios-console.log | tail -n 5 || true
[ "$ready" = yes ] || echo "ios: the game never reported ready"
python scripts/ci/check-screenshot.py ios.png ios
