// An E2E build: a dev build (__DEV__) made with EXPO_PUBLIC_E2E=1 in .env.local, the one Maestro drives (.maestro/,
// 06-TESTING.md "Maestro flows"). The flag alone is inlined into any build made with the same .env.local, so a release
// build or an OTA export never counts as one. What only such a build has: the dev session link
// (lib/auth/dev-session.ts) and a typing entry on the dock (features/capture/Dock.tsx).

/** Whether this is an E2E build. */
export const E2E_BUILD = __DEV__ && process.env.EXPO_PUBLIC_E2E === "1";
