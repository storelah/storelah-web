# Install on a phone

Phone builds come from `~/Desktop/PERSONAL-PROJECTS/storelah-install`, a copy of the project that is always the latest
`main`. The `data-app` folder is left alone, so it doesn't matter which branch it is on or what is unfinished there.
Don't edit files in `storelah-install`: every run resets it to `main`.

## Get the latest main

Run this first, every time:

```sh
cd ~/Desktop/PERSONAL-PROJECTS/data-app
git fetch origin
[ -d ../storelah-install ] || git worktree add --detach ../storelah-install origin/main
cd ../storelah-install
git checkout --force --detach origin/main
pnpm install
```

## iPhone

Plug in the iPhone, unlock it, then run:

```sh
APPLE_TEAM_ID=A4RTPDCHU5 pnpm mobile:device
```

The first build in `storelah-install` takes ~15 min, later ones are faster. Keep the phone unlocked near the end, or
unlock it when asked, so the app can open. When it opens, unplug. Run again every 7 days.

## Android

Expo Go can't run this app (it has its own native code), so install a Storelah build instead:

```sh
cd apps/mobile
npx eas-cli build --platform android --profile preview
```

It asks you to log in to Expo the first time only, and to generate an Android keystore: say yes. The build runs in
Expo's cloud (~25 min on the free plan, mostly queue and compiling native code) and ends with a QR code: scan it
with the phone's camera, download the APK and install it (allow installs from the browser when Android asks). Run
again after app updates; the app keeps working until then.
