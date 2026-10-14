# App commands (iOS simulator)

Run from the repo root. Xcode 27: the simulator window is **DeviceHub** (`npx expo run:ios` does not work yet).

## Start

```bash
cd apps/mobile
xcrun simctl boot "iPhone 18 Pro" 2>/dev/null
open /Applications/Xcode.app/Contents/Applications/DeviceHub.app
npx expo start --dev-client
```

In a second terminal tab, open the app:

```bash
xcrun simctl launch booted com.storelah.app --initialUrl http://localhost:8081
```

Edit code and save: the app reloads. In the Metro tab, `r` reloads, `Ctrl+C` stops.

## Rebuild (only after native changes: new native package, `app.config.ts`)

```bash
cd apps/mobile
npx expo prebuild --platform ios --clean && (cd ios && pod install)
xcodebuild -workspace ios/Storelah.xcworkspace -scheme Storelah -sdk iphonesimulator -destination "name=iPhone 18 Pro" -derivedDataPath ios/build CODE_SIGNING_ALLOWED=NO build -quiet
xcrun simctl install booted ios/build/Build/Products/Debug-iphonesimulator/Storelah.app
xcrun simctl launch booted com.storelah.app --initialUrl http://localhost:8081
```

## Shut down

```bash
kill $(lsof -ti:8081) 2>/dev/null
xcrun simctl terminate booted com.storelah.app 2>/dev/null
xcrun simctl shutdown all
osascript -e 'quit app "DeviceHub"'
```
