# App commands (iOS simulator)

## Quick start

From the repo root:

```bash
pnpm mobile           # boot the simulator, build the app if it isn't installed, start Metro, open the app
pnpm mobile:rebuild   # same, but always does a fresh native build first (~10 min)
pnpm mobile:stop      # stop Metro, shut the simulator, quit DeviceHub
```

`pnpm mobile` keeps Metro in the foreground: save a file and the app reloads, `r` reloads, `j` opens the debugger, `Ctrl+C` stops Metro. Run `pnpm mobile` again while Metro is up and it just reopens the app. Rebuild only after native changes (new native package, `app.config.ts`, `plugins/`). Another simulator: `IOS_DEVICE="iPhone 18 Pro Max" pnpm mobile`. Build log: `apps/mobile/ios/build/xcodebuild.log`. Scripts: `apps/mobile/scripts/ios-dev.sh`, `ios-stop.sh`.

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
