# App commands (iOS simulator and iPhone)

## Quick start

From the repo root:

```bash
pnpm mobile           # boot the simulator, build the app if it isn't installed, start Metro, open the app
pnpm mobile:rebuild   # same, but always does a fresh native build first (~10 min)
pnpm mobile:stop      # stop Metro (simulator's and iPhone's), shut the simulator, quit DeviceHub
```

`pnpm mobile` keeps Metro in the foreground: save a file and the app reloads, `r` reloads, `j` opens the debugger, `Ctrl+C` stops Metro. Run `pnpm mobile` again while Metro is up and it just reopens the app. Rebuild only after native changes (new native package, `app.config.ts`, `plugins/`). Another simulator: `IOS_DEVICE="iPhone 18 Pro Max" pnpm mobile`. Build log: `apps/mobile/ios/build/xcodebuild.log`. Scripts: `apps/mobile/scripts/ios-dev.sh`, `ios-stop.sh`.

## On your iPhone

Installs a signed build straight from the Mac (no App Store or TestFlight):

1. Once: Xcode > Settings > Accounts, add your Apple ID and note the team's Team ID (10 characters). A free Apple ID (its Personal Team) works; free-team builds expire after 7 days, so run the command again then.
2. Plug the iPhone in, unlock it and tap Trust This Computer; enable Settings > Privacy & Security > Developer Mode (it restarts).
3. `APPLE_TEAM_ID=<team id> pnpm mobile:device`: builds Release (JavaScript bundled, no Metro), installs it and opens it. It talks to production (`https://www.storelah.com`) unless `EXPO_PUBLIC_API_URL` is set in the shell.
4. First launch only: on the phone, Settings > General > VPN & Device Management, trust your developer certificate, then open Storelah.
5. Against your local backend: run `pnpm dev`, then `APPLE_TEAM_ID=<team id> pnpm mobile:device --debug` (Debug build, Metro on this Mac on port 8090, API `http://<Mac LAN IP>:3000`; phone and Mac on the same Wi-Fi). It runs its own Metro, separate from `pnpm mobile`'s on 8081, because each Metro inlines the API origin it was started with; if a device Metro is already up it stops and asks you to run `pnpm mobile:stop` first. It also stops if an `apps/mobile/.env*` file sets `EXPO_PUBLIC_API_URL` (even empty): in a development bundle those files win over the shell, so the phone would call `localhost`, itself; comment the key out there and pass another origin in the shell instead.
6. Sign-in: `storelah://` is always a trusted origin. Google redirects to `BETTER_AUTH_URL`, which a phone can't reach on `localhost`, so on `--debug` use a reachable URL there (or sign in against production); if the server rejects the dev build's origin, add it to `MOBILE_DEV_ORIGINS`.

Sign in with Apple is off by default, so a free personal team can sign the build. Set `EXPO_PUBLIC_APPLE_SIGNIN=1` only with a paid Apple Developer team: it adds the Sign in with Apple capability (which a free team can't sign) along with the button; after changing it (or if `ios/` was generated before this flag existed), build with `--rebuild` so `ios/` picks it up. Several iPhones: `IOS_DEVICE_ID=<id from xcrun devicectl list devices>`. `--rebuild` regenerates `ios/`. If a new `EXPO_PUBLIC_API_URL` doesn't take, clear Metro's cache (`rm -rf $TMPDIR/metro-*`) and build again. Build log: `apps/mobile/ios/build-device/xcodebuild.log`. Script: `apps/mobile/scripts/ios-device-run.sh`.

## What it does (manual commands)

Canonical copy: the gates (`06-TESTING.md` G-SIM) and the runbook point here. Run from the repo root (`/Users/lijie/Desktop/PERSONAL-PROJECTS/data-app`). Xcode 27, iPhone 18 Pro (iOS 27): the simulator window is **DeviceHub**, not Simulator.app. `npx expo run:ios` does not work (it takes the simulator for a physical device and asks for code signing): build with `xcodebuild` as below.

### Start

```bash
cd apps/mobile
xcrun simctl boot "iPhone 18 Pro" 2>/dev/null
open /Applications/Xcode.app/Contents/Applications/DeviceHub.app
npx expo start --dev-client --port 8081
```

In a second terminal tab, open the app:

```bash
xcrun simctl launch booted com.storelah.app --initialUrl http://localhost:8081
```

Edit code and save: the app reloads. In the Metro tab, `r` reloads, `Ctrl+C` stops.

Deep links: `xcrun simctl openurl booted storelah://…` shows an "Open in Storelah?" alert that `simctl` cannot tap; pass the URL with `--initialUrl` on `simctl launch` instead.

### Rebuild (only after native changes: new native package, `app.config.ts`, `plugins/`)

```bash
cd apps/mobile
CI=1 npx expo prebuild --platform ios --clean --no-install && (cd ios && pod install)
xcodebuild -workspace ios/Storelah.xcworkspace -scheme Storelah -sdk iphonesimulator -destination "name=iPhone 18 Pro" -derivedDataPath ios/build CODE_SIGNING_ALLOWED=YES CODE_SIGN_IDENTITY=- CODE_SIGNING_REQUIRED=NO build -quiet
xcrun simctl install booted ios/build/Build/Products/Debug-iphonesimulator/Storelah.app
xcrun simctl launch booted com.storelah.app --initialUrl http://localhost:8081
```

The build is signed ad hoc (`CODE_SIGN_IDENTITY=-`), not unsigned: an unsigned simulator build carries no entitlements, the keychain then refuses SecureStore ("A required entitlement is not present") and the app shows "Can't reach Storelah" forever.

### Shut down

```bash
kill $(lsof -ti:8081) 2>/dev/null
xcrun simctl terminate booted com.storelah.app 2>/dev/null
xcrun simctl shutdown all
osascript -e 'quit app "DeviceHub"'
```
