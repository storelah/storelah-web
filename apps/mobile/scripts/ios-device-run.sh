#!/bin/sh
# Build, install and open the app on the first iPhone connected to this Mac (no App Store, no TestFlight).
# Usage: APPLE_TEAM_ID=<team id> sh scripts/ios-device-run.sh [--debug] [--rebuild]
#   (from the repo root: APPLE_TEAM_ID=<team id> pnpm mobile:device [--debug])
#   default    Release build: the JavaScript is bundled into the app, no Metro needed. Talks to production
#              (https://www.storelah.com) unless EXPO_PUBLIC_API_URL is set.
#   --debug    Debug build that loads JavaScript from Metro on this Mac (started here on port 8090, phone and Mac on the
#              same Wi-Fi). Talks to `pnpm dev` on this Mac (http://<LAN IP>:3000) unless EXPO_PUBLIC_API_URL is set
#              in the shell; it stops if an apps/mobile/.env* file sets it (see "API origin" below).
#   --rebuild  regenerate ios/ (expo prebuild) before building.
# Env: APPLE_TEAM_ID (required; Xcode > Settings > Accounts), EXPO_PUBLIC_API_URL, IOS_DEVICE_ID (a CoreDevice id from
#      `xcrun devicectl list devices` when several iPhones are connected).
# Steps and why: app-development/app-commands.md "On your iPhone".
set -eu
cd "$(dirname "$0")/.."

BUNDLE_ID=com.storelah.app
# Not ios-dev.sh's 8081: Metro inlines EXPO_PUBLIC_API_URL from its own environment, so the phone (LAN API) and the
# simulator (localhost API, which Google sign-in needs) must never share one Metro.
PORT=8090
WEB_PORT=3000
PRODUCTION_URL=https://www.storelah.com
CONFIG=Release
REBUILD=0
for arg in "$@"; do
  case "$arg" in
    --debug) CONFIG=Debug ;;
    --rebuild) REBUILD=1 ;;
    *)
      echo "unknown option: $arg (only --debug, --rebuild)" >&2
      exit 2
      ;;
  esac
done

metro_running() {
  [ "$(curl -s --max-time 2 "http://localhost:$PORT/status" 2>/dev/null)" = "packager-status:running" ]
}

# A Metro already on the port keeps the API origin it was started with, and the phone would open against it.
if [ "$CONFIG" = Debug ] && metro_running; then
  echo "Metro is already running on port $PORT (an earlier \`pnpm mobile:device --debug\`): stop it with pnpm mobile:stop, then run this again" >&2
  exit 1
fi

# A development bundle reads EXPO_PUBLIC_* from Metro's environment and then from these files (@expo/metro-config's
# expo/virtual/env), and the files win, even with an empty value: the LAN origin exported below would be replaced and
# the app would fall back to localhost, which on the iPhone is the phone itself.
if [ "$CONFIG" = Debug ]; then
  for f in .env .env.development .env.local .env.development.local; do
    if [ -f "$f" ] && grep -Eq '^[[:space:]]*(export[[:space:]]+)?EXPO_PUBLIC_API_URL[[:space:]]*[=:]' "$f"; then
      echo "apps/mobile/$f sets EXPO_PUBLIC_API_URL, which overrides the iPhone's API origin in a --debug build:" >&2
      echo "comment it out there (to use another origin, set EXPO_PUBLIC_API_URL in the shell), then run this again" >&2
      exit 1
    fi
  done
fi

if [ -z "${APPLE_TEAM_ID:-}" ]; then
  cat >&2 <<'EOF'
APPLE_TEAM_ID is not set.
Xcode > Settings > Accounts: add your Apple ID, select the team and copy its Team ID (10 characters), then run:
  APPLE_TEAM_ID=<team id> pnpm mobile:device
EOF
  exit 1
fi

# --- The connected iPhone: physical (not a simulator), paired, from devicectl's JSON.
JSON="$(mktemp)"
trap 'rm -f "$JSON"' EXIT
# Prints "connected<TAB>id<TAB>udid<TAB>name" for the first connected iPhone, else "asleep<TAB>udid" for each paired
# iPhone that is reachable but has no tunnel yet.
find_device() {
  if ! xcrun devicectl list devices --json-output "$JSON" >/dev/null 2>&1; then
    echo "xcrun devicectl failed: is Xcode (15 or later) installed and selected (xcode-select -p)?" >&2
    exit 1
  fi
  node -e '
const devices = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).result?.devices ?? [];
const want = process.argv[2];
const phones = devices
  .map((d) => {
    const p = d.properties ?? {};
    const hw = p.hardware ?? d.hardwareProperties ?? {};
    const conn = { ...d.connectionProperties, ...p.connection };
    const name = p.state?.name ?? d.deviceProperties?.name ?? hw.marketingName ?? "iPhone";
    return { id: d.identifier, udid: hw.udid, name, hw, conn };
  })
  .filter((d) => d.hw.platform === "iOS" && d.hw.deviceType === "iPhone" && d.hw.reality !== "simulated" && d.udid)
  .filter((d) => (want ? d.id === want || d.udid === want : d.conn.pairingState === "paired"))
  // devicectl also lists every iPhone this Mac ever paired with; those out of reach report the tunnel "unavailable".
  .filter((d) => d.conn.tunnelState !== "unavailable");
const pick = phones.find((d) => !["disconnected", "unavailable"].includes(d.conn.state));
if (pick) console.log(["connected", pick.id, pick.udid, pick.name].join("\t"));
else for (const d of phones) console.log(["asleep", d.udid].join("\t"));
' "$JSON" "${IOS_DEVICE_ID:-}"
}
# A plugged-in, trusted iPhone often lists as "disconnected": `list devices` never opens the CoreDevice tunnel, only
# a request to the phone itself does. So ask each such phone for its details, which opens the tunnel, and look again.
FOUND=$(find_device)
for attempt in 1 2 3; do
  case "$FOUND" in connected*) break ;; esac
  [ "$attempt" = 1 ] && echo "waking the iPhone connection…"
  for udid in $(printf '%s\n' "$FOUND" | grep '^asleep' | cut -f2); do
    xcrun devicectl device info details --timeout 20 --device "$udid" >/dev/null 2>&1 || true
  done
  [ -z "$FOUND" ] && [ "$attempt" -lt 3 ] && sleep 2
  FOUND=$(find_device)
done
DEVICE=$(printf '%s\n' "$FOUND" | grep '^connected' | cut -f2- || true)
if [ -z "$DEVICE" ]; then
  cat >&2 <<'EOF'
No connected iPhone found.
Plug the iPhone in with a cable, unlock it and tap "Trust This Computer"; enable Settings > Privacy & Security >
Developer Mode (the phone restarts). If the cable only charges, try another. Check it shows up as "connected" with:
  xcrun devicectl list devices
EOF
  exit 1
fi
DEVICE_ID=$(printf '%s' "$DEVICE" | cut -f1)
DEVICE_UDID=$(printf '%s' "$DEVICE" | cut -f2)
DEVICE_NAME=$(printf '%s' "$DEVICE" | cut -f3)
echo "iPhone: $DEVICE_NAME ($DEVICE_ID), $CONFIG build"

# --- API origin, read by the JavaScript bundle (src/lib/api/config.ts). A value set in the shell wins over this default.
# Release: Expo CLI loads apps/mobile/.env* without overwriting what is exported here, so the shell or this default
# wins. Debug: the .env* files would win over Metro's environment, which is why no .env* file may set it (checked above).
if [ "$CONFIG" = Debug ]; then
  LAN_IP=$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || true)
  if [ -z "$LAN_IP" ]; then
    echo "no LAN address on en0/en1: join the same Wi-Fi as the iPhone (Metro and the API are reached over it)" >&2
    exit 1
  fi
  export EXPO_PUBLIC_API_URL="${EXPO_PUBLIC_API_URL:-http://$LAN_IP:$WEB_PORT}"
  export REACT_NATIVE_PACKAGER_HOSTNAME="$LAN_IP"
else
  export EXPO_PUBLIC_API_URL="${EXPO_PUBLIC_API_URL:-$PRODUCTION_URL}"
fi
echo "API: $EXPO_PUBLIC_API_URL"

# --- Native project (generated, not committed).
if [ ! -d node_modules/@shopify/react-native-skia/libs/ios ]; then
  echo "Skia libraries missing: running its install script"
  pnpm rebuild @shopify/react-native-skia
fi
if [ "$REBUILD" = 1 ] || [ ! -d ios/Storelah.xcworkspace ]; then
  echo "generating ios/ (expo prebuild + pod install)…"
  CI=1 npx expo prebuild --platform ios --no-install
  (cd ios && pod install)
fi

# --- Build, signed automatically with the team's development certificate and profile.
DERIVED=ios/build-device
LOG=$DERIVED/xcodebuild.log
APP_PATH=$DERIVED/Build/Products/$CONFIG-iphoneos/Storelah.app
mkdir -p "$DERIVED"
echo "building ($CONFIG, ~10 min first time, log: apps/mobile/$LOG)…"
if ! xcodebuild -workspace ios/Storelah.xcworkspace -scheme Storelah -configuration "$CONFIG" \
  -destination "id=$DEVICE_UDID" -derivedDataPath "$DERIVED" \
  -allowProvisioningUpdates DEVELOPMENT_TEAM="$APPLE_TEAM_ID" CODE_SIGN_STYLE=Automatic \
  build >"$LOG" 2>&1; then
  grep -E "error:|requires a provisioning profile|Signing for" "$LOG" | tail -n 20 >&2 || tail -n 40 "$LOG" >&2
  echo "xcodebuild failed: full log in apps/mobile/$LOG" >&2
  echo "Signing errors: open Xcode > Settings > Accounts once with that Apple ID, and check APPLE_TEAM_ID." >&2
  exit 1
fi

# --- Install and open.
xcrun devicectl device install app --device "$DEVICE_ID" "$APP_PATH"
# Its own file: in a --debug run this is called after the main shell removed $JSON and exec'd Metro.
phone_locked() {
  lock_json="$(mktemp)"
  xcrun devicectl device info lockState --timeout 20 --device "$DEVICE_ID" --json-output "$lock_json" >/dev/null 2>&1 &&
    locked=$(node -e 'process.stdout.write(String(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).result?.passcodeRequired))' "$lock_json") ||
    locked=unknown
  rm -f "$lock_json"
  [ "$locked" = true ]
}
# iOS refuses to open an app on a locked phone, and it usually locks itself during the build: wait up to 3 min.
launch() {
  i=0
  while phone_locked && [ "$i" -lt 90 ]; do
    [ "$i" = 0 ] && echo "unlock $DEVICE_NAME to open Storelah…"
    i=$((i + 1))
    sleep 2
  done
  if ! ERR=$(xcrun devicectl device process launch --terminate-existing --device "$DEVICE_ID" "$@" "$BUNDLE_ID" 2>&1 >/dev/null); then
    if printf '%s' "$ERR" | grep -q Locked; then
      echo "installed, but the iPhone stayed locked: unlock it and open Storelah from the Home Screen." >&2
    else
      printf '%s\n' "$ERR" | grep -E "ERROR|Reason" >&2 || true
      echo "installed, but could not open it: on the iPhone trust the developer in Settings > General >" >&2
      echo "VPN & Device Management, then open Storelah from the Home Screen." >&2
    fi
    return 1
  fi
  echo "opened $BUNDLE_ID on $DEVICE_NAME"
}

if [ "$CONFIG" = Release ]; then
  launch || exit 1
  exit 0
fi

# Debug: the app loads its JavaScript from Metro on this Mac; the dev launcher opens this server's URL.
METRO_URL="http://$LAN_IP:$PORT"
DEV_URL="storelah://expo-development-client/?url=$(node -e 'process.stdout.write(encodeURIComponent(process.argv[1]))' "$METRO_URL")"
(
  i=0
  while [ "$i" -lt 180 ]; do
    if metro_running; then
      launch --payload-url "$DEV_URL" || true
      exit 0
    fi
    i=$((i + 1))
    sleep 1
  done
  echo "Metro did not answer on port $PORT within 3 min: open Storelah on the iPhone yourself" >&2
) &
echo "starting Metro on $METRO_URL (keep \`pnpm dev\` running for the API; Ctrl+C stops Metro)"
rm -f "$JSON"
exec npx expo start --dev-client --host lan --port "$PORT"
