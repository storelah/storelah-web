# Install on iPhone

Plug in the iPhone, unlock it, then run:

```sh
cd ~/Desktop/PERSONAL-PROJECTS/data-app
git pull
pnpm install
APPLE_TEAM_ID=A4RTPDCHU5 pnpm mobile:device
```

When the app opens, unplug. Run again every 7 days.

# Android

Expo Go can't run this app (it has its own native code), so install a Storelah build instead. Run:

```sh
cd ~/Desktop/PERSONAL-PROJECTS/data-app
git pull
pnpm install
cd apps/mobile
npx eas-cli build --platform android --profile preview
```

The first time, log in with your Expo account and say yes when it asks to create the project. The build runs in
Expo's cloud (~15 min) and ends with a QR code: scan it with the phone's camera, download the APK and install it
(allow installs from the browser when Android asks). Run again after app updates; the app keeps working until then.
