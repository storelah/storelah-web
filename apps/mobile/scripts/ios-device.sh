# Sourced by ios-dev.sh and ios-stop.sh. Resolves IOS_DEVICE (name or UDID) to one simulator UDID.
# Several simulators can share a name: prefer a booted one, else the first available one.
DEVICE=${IOS_DEVICE:-iPhone 18 Pro}

resolve_device() {
  lines=$(xcrun simctl list devices available | grep -F "    $DEVICE (" || true)
  if [ -z "$lines" ]; then
    lines=$(xcrun simctl list devices available | grep -F "($DEVICE)" || true)
  fi
  line=$(printf '%s\n' "$lines" | grep -F "(Booted)" | head -n 1)
  [ -n "$line" ] || line=$(printf '%s\n' "$lines" | head -n 1)
  udid=$(printf '%s\n' "$line" | grep -oE '[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}' | head -n 1)
  if [ -z "$udid" ]; then
    echo "no available simulator named \"$DEVICE\" (set IOS_DEVICE; see: xcrun simctl list devices available)" >&2
    return 1
  fi
  printf '%s\n' "$udid"
}
