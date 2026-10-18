# 08 · Next-day runbook

## Morning first

1. Read `~/.storelah-mobile-loop/report.md` (also posted on PR-6 or the last open PR): PR URLs, clean streaks, parked tasks, paused lanes.
2. On any PR whose lane ended with a clean streak of 1, run one confirming review: in that PR's worktree (`~/wt/Mn`) `~/.claude/skills/fix-review-loop/scripts/review.sh rerun`.
3. Answer open questions in `09-RISKS-AND-DECISIONS.md`.
4. Optional: `git worktree remove` the stale `.claude/worktrees` (about 14 GB), then `git worktree prune`.

## Backend for local testing

```sh
# Postgres + MinIO per docs/setup/local-dev.md (dev DB on 5434)
# .env: BETTER_AUTH_URL=http://localhost:3000, MOBILE_DEV_ORIGINS per .env.example
pnpm dev
pnpm smoke:mobile     # against the test DB on 5499 only
```

## Path A: iOS simulator

Xcode 27, the iPhone 18 Pro (iOS 27) simulator, Maestro 2.11 (`~/.maestro/bin/maestro`) and `openjdk@17` are installed. Commands: `app-commands.md` (canonical). Never `npx expo run:ios`: it takes the simulator for a device and asks for signing.

1. `cd apps/mobile && cp .env.example .env.local` (`EXPO_PUBLIC_API_URL` stays commented out: a development bundle then talks to `http://localhost:3000`, the host `BETTER_AUTH_URL` names, so Google sign-in keeps its state cookie).
2. Build and install: the Rebuild block of `app-commands.md` (prebuild + `pod install`, `xcodebuild … CODE_SIGN_IDENTITY=-` (signed ad hoc, so SecureStore gets its keychain entitlement), `xcrun simctl install booted …/Storelah.app`).
3. Start: the Start block (Metro `npx expo start --dev-client --port 8081`, DeviceHub, `xcrun simctl launch booted com.storelah.app --initialUrl http://localhost:8081`).
4. Deep links (`storelah://dev/session?cookie=…`): `simctl openurl` stops at an "Open in Storelah?" alert it cannot tap; use `--initialUrl` or the Maestro flow.
5. Sign in with Google → enter invite code → accept consent → record one clip.
6. Copy the WAV: `xcrun simctl get_app_container booted com.storelah.app data` → `Documents/outbox/` → `agent/tests/fixtures/ios-sim.wav`; run `pnpm agent:test`. A 415 means R2 (recorder header): apply the PCM16 16 kHz re-encode fallback.
7. `JAVA_HOME=/opt/homebrew/opt/openjdk@17 ~/.maestro/bin/maestro test -e SESSION_URL="$(pnpm tsx --tsconfig tsconfig.json scripts/mobile-e2e-seed.ts)" apps/mobile/.maestro`.
8. Feel-check `apps/mobile/MOTION.md` later on a device with a release build.

## Path B: physical iPhone

- Google refuses private-IP redirect URIs. Either:
  - HTTPS tunnel: `cloudflared tunnel --url http://localhost:3000`; put that host in `BETTER_AUTH_URL`, `EXPO_PUBLIC_API_URL` and the Google Cloud console redirect list; or
  - dev session link: `pnpm tsx scripts/dev-session.ts` prints `storelah://dev/session?cookie=…` (dev client with `EXPO_PUBLIC_E2E=1` only).
- Dev client needs a signed build: Xcode with your Apple developer team, or Path D (`eas build --profile development --platform ios`, device profile) and install via the EAS link.
- Expo Go: unverified, best-effort. Embedded fonts, Skia, LiveKit and other native modules may be missing; voice is hidden there.

## Path C: Android emulator

1. Android Studio + JDK 17 + an emulator.
2. `adb reverse tcp:3000 tcp:3000` and `adb reverse tcp:8081 tcp:8081`.
3. `npx expo run:android`.
4. Voice capture appears only after T38b's WAV fixture passes; until then use "Aa" text capture.

## Path D: EAS

```sh
eas login
cd apps/mobile && eas init
eas build --profile development --platform ios   # ios.simulator: true → simulator .app
```

Install the simulator `.app` with `xcrun simctl install booted <path>/Storelah.app` (window: DeviceHub). Device builds need an Apple developer account (Q3).

## Merge order

PR-1 → PR-2 → … → PR-6 on GitHub, in milestone order. Every PR targets `main`; a child's diff includes its parent's commits until the parent merges, then GitHub shows fewer commits (merge `main` into it first if GitHub shows a conflict). Check `gh pr view <n> --json baseRefName` is `main` before merging; a stray base is fixed with `gh api -X PATCH repos/storelah/storelah-web/pulls/<n> -f base=main` (`gh pr edit --base` fails with a Projects-classic GraphQL error).

## Submission checklist (also in `apps/mobile/README.md`, T49)

- Apple developer account, bundle id `com.storelah.app`, icons.
- Sign in with Apple live (`APPLE_CLIENT_ID`, `APPLE_CLIENT_SECRET`; regenerate with `scripts/apple-secret.ts` before 6 months).
- Privacy policy URL (`/privacy`).
- App Privacy labels: Audio Data, User Content, linked to identity.
- `ITSAppUsesNonExemptEncryption:false`; privacy manifests.
- Review access: reviewer login (`REVIEWER_LOGIN=on`, T13b) or `PRERELEASE_GATE=off` for the review build, or the code in Review Notes.
- In-app account deletion present (Settings → Delete account).
- Play Data safety form.
