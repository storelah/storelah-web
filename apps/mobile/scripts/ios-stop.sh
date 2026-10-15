#!/bin/sh
# Stop what ios-dev.sh started: Metro on 8081, the app, the simulator, the DeviceHub window.
# Usage: sh scripts/ios-stop.sh   (or from the repo root: pnpm mobile:stop)
set -eu
cd "$(dirname "$0")/.."

. ./scripts/ios-device.sh

PIDS=$(lsof -ti tcp:8081 -sTCP:LISTEN 2>/dev/null || true)
if [ -n "$PIDS" ]; then
  # shellcheck disable=SC2086 # one PID per word
  kill $PIDS 2>/dev/null || true
  echo "stopped Metro (port 8081)"
fi

if UDID=$(resolve_device 2>/dev/null); then
  xcrun simctl terminate "$UDID" com.storelah.app >/dev/null 2>&1 || true
  xcrun simctl shutdown "$UDID" >/dev/null 2>&1 || true
  echo "shut down $DEVICE ($UDID)"
fi

osascript -e 'quit app "DeviceHub"' >/dev/null 2>&1 || true
echo "done"
