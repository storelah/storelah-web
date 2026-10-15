#!/bin/sh
# G-MOBILE (app-development/06-TESTING.md): types, lint, tests, pins, bundling. Needs no Xcode or Android SDK.
# Usage: sh scripts/gates.sh   (from apps/mobile, or `pnpm -F @storelah/mobile gates`)
set -eu
cd "$(dirname "$0")/.."

export CI=1

OUT="$(mktemp -d)"
trap 'rm -rf "$OUT"' EXIT

step() { printf '\n== %s\n' "$1"; }

step "typecheck"
pnpm exec tsc --noEmit

step "lint"
pnpm exec expo lint

step "format"
pnpm exec prettier --check .

step "jest"
pnpm exec jest --ci

step "expo install --check (advisory)"
# Advisory: upstream Expo patch releases fail this with no code change here; version bumps are made deliberately.
pnpm exec expo install --check </dev/null || echo "WARNING: expo install --check reports version drift (advisory, not failing the gate)"

step "expo-doctor (advisory)"
pnpm dlx expo-doctor </dev/null || echo "expo-doctor reported issues (advisory, not failing the gate)"

step "export ios"
pnpm exec expo export --platform ios --output-dir "$OUT/ios" </dev/null
test -d "$OUT/ios/_expo/static/js"

step "export android"
pnpm exec expo export --platform android --output-dir "$OUT/android" </dev/null
test -d "$OUT/android/_expo/static/js"

printf '\nG-MOBILE green\n'
