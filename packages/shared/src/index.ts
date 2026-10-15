// @storelah/shared: pure TypeScript used by both the web app (repo root) and the Expo app (apps/mobile).
// No React, Next, drizzle or Node APIs here. Import modules by subpath ("@storelah/shared/format"), not from this
// entry: it stays a marker so the workspace link can be checked without pulling every module into a bundle.

export const SHARED_PACKAGE = "@storelah/shared" as const;
