#!/bin/sh
# Build the latest main onto a phone, whatever branch the data-app checkout is on.
# Usage: sh ~/Desktop/PERSONAL-PROJECTS/storelah-install/scripts/phone-install.sh iphone|android
# Runs only from storelah-install, a worktree no one edits: every run resets it to origin/main (PHONE_INSTALL_REF to
# build another ref), then runs the copy of this script that main has. Steps: app-development/iphone-install.md.
set -eu

# Everything sits in a function so the shell has read it all before the checkout below rewrites this file.
main() {
  ROOT=$(cd "$(dirname "$0")/.." && pwd)
  case "${1:-}" in
    iphone | android) ;;
    *)
      echo "usage: sh $ROOT/scripts/phone-install.sh iphone|android" >&2
      exit 2
      ;;
  esac
  # The reset below throws away local changes, so never in a checkout someone works in.
  if [ "$(basename "$ROOT")" != storelah-install ]; then
    echo "run this from ~/Desktop/PERSONAL-PROJECTS/storelah-install, not $ROOT (see app-development/iphone-install.md)" >&2
    exit 1
  fi

  if [ -z "${PHONE_INSTALL_SYNCED:-}" ]; then
    git -C "$ROOT" fetch -q origin
    git -C "$ROOT" checkout -q --force --detach "${PHONE_INSTALL_REF:-origin/main}"
    PHONE_INSTALL_SYNCED=1 exec sh "$ROOT/scripts/phone-install.sh" "$@"
  fi

  cd "$ROOT"
  echo "building $(git log --oneline -1)"
  pnpm install
  case "$1" in
    iphone) APPLE_TEAM_ID="${APPLE_TEAM_ID:-A4RTPDCHU5}" pnpm mobile:device ;;
    android) cd apps/mobile && npx eas-cli build --platform android --profile preview ;;
  esac
}

main "$@"
