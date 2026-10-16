#!/bin/sh
# One-command iOS simulator dev: boot the simulator, build the native app if needed, start Metro, open the app.
# Usage: sh scripts/ios-dev.sh [--rebuild]   (or from the repo root: pnpm mobile / pnpm mobile:rebuild)
# Env: IOS_DEVICE = simulator name or UDID (default "iPhone 18 Pro"); METRO_PORT = Metro's port (default 8081, for
# when another checkout's Metro holds it).
# Manual steps and why: app-development/app-commands.md
set -eu
cd "$(dirname "$0")/.."

. ./scripts/ios-device.sh

BUNDLE_ID=com.storelah.app
PORT=${METRO_PORT:-8081}
APP_PATH=ios/build/Build/Products/Debug-iphonesimulator/Storelah.app
LOG=ios/build/xcodebuild.log

REBUILD=0
for arg in "$@"; do
  case "$arg" in
    --rebuild) REBUILD=1 ;;
    *)
      echo "unknown option: $arg (only --rebuild)" >&2
      exit 2
      ;;
  esac
done

UDID=$(resolve_device)
echo "simulator: $DEVICE ($UDID)"

xcrun simctl boot "$UDID" 2>/dev/null || true
xcrun simctl bootstatus "$UDID" -b >/dev/null
open /Applications/Xcode.app/Contents/Applications/DeviceHub.app

metro_running() {
  [ "$(curl -s --max-time 2 "http://localhost:$PORT/status" 2>/dev/null)" = "packager-status:running" ]
}

launch_app() {
  xcrun simctl terminate "$UDID" "$BUNDLE_ID" >/dev/null 2>&1 || true
  # Skip the dev menu's one-time intro sheet so the app's own screen shows.
  xcrun simctl spawn "$UDID" defaults write "$BUNDLE_ID" EXDevMenuIsOnboardingFinished -bool true >/dev/null 2>&1 || true
  # An E2E build (EXPO_PUBLIC_E2E=1 in .env.local, driven by Maestro): no dev menu gestures. A long Maestro swipe can
  # open the dev menu over the app, and the flow's next tap then lands on Reload, which restarts the app mid-flow.
  # Nor its floating button, which sits over the header's top-right button (Apps' "+") on a fresh simulator.
  # The menu stays a Cmd+D (or "m" in Metro) away.
  if grep -qs '^EXPO_PUBLIC_E2E=1' .env.local; then
    xcrun simctl spawn "$UDID" defaults write "$BUNDLE_ID" EXDevMenuTouchGestureEnabled -bool false >/dev/null 2>&1 || true
    xcrun simctl spawn "$UDID" defaults write "$BUNDLE_ID" EXDevMenuMotionGestureEnabled -bool false >/dev/null 2>&1 || true
    xcrun simctl spawn "$UDID" defaults write "$BUNDLE_ID" EXDevMenuShowFloatingActionButton -bool false >/dev/null 2>&1 || true
  fi
  xcrun simctl launch "$UDID" "$BUNDLE_ID" --initialUrl "http://localhost:$PORT" >/dev/null
}

NEED_BUILD=$REBUILD
if [ "$NEED_BUILD" = 0 ]; then
  if ! xcrun simctl get_app_container "$UDID" "$BUNDLE_ID" >/dev/null 2>&1; then
    echo "app not installed on the simulator: building it"
    NEED_BUILD=1
  elif [ ! -d "$APP_PATH" ]; then
    echo "no local native build ($APP_PATH): building it"
    NEED_BUILD=1
  fi
fi

if [ "$NEED_BUILD" = 1 ]; then
  echo "building native app (~10 min first time, log: apps/mobile/$LOG)…"
  # Skia's postinstall copies its prebuilt libraries; an install made before it was allowed to run leaves them missing.
  if [ ! -d node_modules/@shopify/react-native-skia/libs/ios ]; then
    echo "Skia libraries missing: running its install script"
    pnpm rebuild @shopify/react-native-skia
  fi
  CI=1 npx expo prebuild --platform ios --clean --no-install
  (cd ios && pod install)
  mkdir -p ios/build
  # Signed ad hoc ("-"), not unsigned: only a signed simulator build carries its entitlements, and without them the
  # keychain refuses SecureStore ("A required entitlement is not present"), so the app can never hold a session.
  if ! xcodebuild -workspace ios/Storelah.xcworkspace -scheme Storelah -sdk iphonesimulator \
    -destination "id=$UDID" -derivedDataPath ios/build CODE_SIGNING_ALLOWED=YES CODE_SIGN_IDENTITY=- CODE_SIGNING_REQUIRED=NO build -quiet \
    >"$LOG" 2>&1; then
    tail -n 40 "$LOG" >&2
    echo "xcodebuild failed: full log in apps/mobile/$LOG" >&2
    exit 1
  fi
  xcrun simctl install "$UDID" "$APP_PATH"
  echo "installed $BUNDLE_ID"
fi

if metro_running; then
  launch_app
  echo "Metro is already running on port $PORT: relaunched the app. Stop everything with: pnpm mobile:stop"
  exit 0
fi

# Open the app once Metro answers; Metro itself stays in the foreground (r = reload, j = debugger, Ctrl+C = stop).
(
  i=0
  while [ "$i" -lt 180 ]; do
    if metro_running; then
      launch_app && echo "opened $BUNDLE_ID on $DEVICE"
      exit 0
    fi
    i=$((i + 1))
    sleep 1
  done
  echo "Metro did not answer on port $PORT within 3 min: app not opened" >&2
) &

# The simulator shares the Mac's network, so the app reaches the web app on localhost. Using Metro's LAN address
# instead breaks Google sign-in: better-auth sets its OAuth state cookie on that host, but Google returns to
# BETTER_AUTH_URL (http://localhost:3000), where the cookie is missing ("state_security_mismatch").
# An API URL set in .env.local (an E2E run's web server on the test database) is kept: Expo lets the shell's env win
# over .env files, so exporting the default here would override it.
if [ -z "${EXPO_PUBLIC_API_URL:-}" ] && ! grep -qs '^EXPO_PUBLIC_API_URL=' .env.local; then
  export EXPO_PUBLIC_API_URL=http://localhost:3000
fi
exec npx expo start --dev-client --port "$PORT"
