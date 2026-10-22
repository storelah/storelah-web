# Install on a phone

One command per phone. It always builds the latest `main`, whatever branch `data-app` is on.

**iPhone**: plug it in, unlock it, then run:

```sh
sh ~/Desktop/PERSONAL-PROJECTS/storelah-install/scripts/phone-install.sh iphone
```

**Android**:

```sh
sh ~/Desktop/PERSONAL-PROJECTS/storelah-install/scripts/phone-install.sh android
```

## What to expect

- iPhone: the first build takes ~15 min, later ones are faster. Keep the phone unlocked near the end, or unlock it
  when asked, so the app can open. When it opens, unplug. Run again every 7 days.
- Android: Expo Go can't run this app (it has its own native code), so this makes a Storelah build in Expo's cloud
  (~25 min on the free plan, mostly queue and compiling native code). The first time it asks you to log in to Expo
  and to generate an Android keystore: say yes. It ends with a QR code: scan it with the phone's camera, download the
  APK and install it (allow installs from the browser when Android asks). Run again after app updates.

## How it works

`~/Desktop/PERSONAL-PROJECTS/storelah-install` is a second copy of the project that only this command uses. Each run
resets it to `origin/main`, runs `pnpm install` and builds. Don't edit files there: the next run throws the changes
away. On a new Mac, create it once:

```sh
cd ~/Desktop/PERSONAL-PROJECTS/data-app
git fetch origin
git worktree add --detach ../storelah-install origin/main
```
