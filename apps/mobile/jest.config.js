/** @type {import('jest').Config} */
module.exports = {
  preset: "jest-expo",
  setupFilesAfterEnv: ["<rootDir>/jest.setup.ts"],
  // A suite's first render pays for loading its whole module graph (Skia, Reanimated, the renderer). With every suite
  // running in parallel (the gate) that has taken over the 5 s default, so a test gets 15 s; the async queries' own
  // wait is raised to match in jest.setup.ts.
  testTimeout: 15_000,
  testPathIgnorePatterns: ["/node_modules/", "/dist/", "/ios/", "/android/"],
  moduleNameMapper: {
    "^@/(.*)$": "<rootDir>/src/$1",
    "^@storelah/shared$": "<rootDir>/../../packages/shared/src/index.ts",
    "^@storelah/shared/(.*)$": "<rootDir>/../../packages/shared/src/$1",
  },
  // pnpm keeps packages under node_modules/.pnpm/<name>@<version>/node_modules/<name>, so the allow-list has to let
  // the .pnpm segment through as well as the React Native / Expo packages that ship untranspiled source, and the AI
  // SDK's ESM-only packages (the build chat).
  transformIgnorePatterns: [
    "node_modules/(?!(\\.pnpm|(jest-)?react-native|@react-native(-community)?|expo(nent)?|@expo(nent)?/.*|@expo-google-fonts/.*|react-navigation|@react-navigation/.*|@sentry/react-native|native-base|react-native-svg|@storelah|@shopify|@livekit|livekit-client|@hugeicons|victory-native|@better-auth|better-auth|@siteed|standard-navigation|ai/|@ai-sdk/.*|@workflow/.*|eventsource-parser))",
  ],
};
