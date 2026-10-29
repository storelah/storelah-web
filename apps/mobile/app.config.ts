import type { ConfigContext, ExpoConfig } from "expo/config";

// APP_VARIANT is set per EAS profile (eas.json). Development builds may talk to a plain-http dev server on Android.
const IS_DEV_VARIANT = process.env.APP_VARIANT === "development";

// Geist weights fetched by scripts/fetch-fonts.mjs. Embedded at build time; app/_layout.tsx loads the same files at
// runtime (Expo Go) under their PostScript names, so fontFamily is the same either way.
const FONTS = ["Geist-Regular", "Geist-Medium", "Geist-SemiBold", "GeistMono-Regular", "GeistMono-Medium"].map(
  (name) => `./assets/fonts/${name}.ttf`,
);

// Sign in with Apple is a paid Apple Developer Program capability: a free personal team can't sign a build that asks
// for it. Request it only when the button ships (the same flag src/lib/auth/apple.ts reads); see
// plugins/with-apple-signin-gate.js.
const APPLE_SIGNIN = ["1", "true"].includes((process.env.EXPO_PUBLIC_APPLE_SIGNIN ?? "").trim().toLowerCase());

const MIC_PURPOSE =
  "Storelah listens only while you record an entry or talk in a voice session, so it can turn what you say into entries in your apps.";

// Foreground "when in use" only, asked the first time an entry goes into a table that keeps a place (a Run's "Where",
// an expense's "Where"): src/features/capture/location.ts. Never in the background, never for any other table.
const LOCATION_PURPOSE = "Storelah tags entries with where you were, like where you ate or ran.";

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: "Storelah",
  slug: "storelah",
  version: "0.1.0",
  scheme: "storelah",
  orientation: "portrait",
  userInterfaceStyle: "light",
  // The sphere mark from the web's src/app/icon.svg on white: opaque, as the App Store requires.
  icon: "./assets/images/icon.png",
  ios: {
    bundleIdentifier: "com.storelah.app",
    supportsTablet: false,
    usesAppleSignIn: APPLE_SIGNIN,
    infoPlist: {
      CADisableMinimumFrameDurationOnPhone: true,
      ITSAppUsesNonExemptEncryption: false,
      // A voice session (app/voice, the held sheet's mic) keeps talking with the app in the background. Dock captures
      // still end when the app leaves the foreground (features/capture).
      UIBackgroundModes: ["audio"],
      // Development builds only: expo-dev-menu's floating "Dev tools" gear defaults to the top right, just under the
      // status bar, where it lands on Notifications' own gear and reads as a second one. The menu still opens with a
      // shake or ⌃D.
      EXDevMenuShowFloatingActionButton: false,
    },
    privacyManifests: {
      NSPrivacyAccessedAPITypes: [
        {
          NSPrivacyAccessedAPIType: "NSPrivacyAccessedAPICategoryUserDefaults",
          NSPrivacyAccessedAPITypeReasons: ["CA92.1"],
        },
        {
          NSPrivacyAccessedAPIType: "NSPrivacyAccessedAPICategoryFileTimestamp",
          NSPrivacyAccessedAPITypeReasons: ["C617.1"],
        },
        {
          NSPrivacyAccessedAPIType: "NSPrivacyAccessedAPICategorySystemBootTime",
          NSPrivacyAccessedAPITypeReasons: ["35F9.1"],
        },
        {
          NSPrivacyAccessedAPIType: "NSPrivacyAccessedAPICategoryDiskSpace",
          NSPrivacyAccessedAPITypeReasons: ["E174.1"],
        },
      ],
    },
  },
  android: {
    package: "com.storelah.app",
    // The same sphere, transparent and inside the adaptive icon's safe zone, so the launcher's mask never clips it.
    adaptiveIcon: { foregroundImage: "./assets/images/adaptive-icon.png", backgroundColor: "#ffffff" },
    // The voice session's microphone foreground service (modules/voice-session): voice sessions only.
    permissions: ["android.permission.FOREGROUND_SERVICE", "android.permission.FOREGROUND_SERVICE_MICROPHONE"],
    blockedPermissions: [
      "android.permission.READ_EXTERNAL_STORAGE",
      "android.permission.WRITE_EXTERNAL_STORAGE",
      "android.permission.SYSTEM_ALERT_WINDOW",
    ],
  },
  plugins: [
    "expo-router",
    ["expo-font", { fonts: FONTS }],
    ["expo-audio", { microphonePermission: MIC_PURPOSE }],
    "expo-secure-store",
    "expo-sqlite",
    [
      "expo-location",
      {
        locationWhenInUsePermission: LOCATION_PURPOSE,
        locationAlwaysAndWhenInUsePermission: false,
        locationAlwaysPermission: false,
        motionUsagePermission: false,
        isIosBackgroundLocationEnabled: false,
        isAndroidBackgroundLocationEnabled: false,
        isAndroidForegroundServiceEnabled: false,
      },
    ],
    // Listed before expo-apple-authentication on purpose: mods registered earlier run later, so this one sees (and
    // drops, unless APPLE_SIGNIN is on) the entitlement expo-apple-authentication always writes.
    "./plugins/with-apple-signin-gate",
    "expo-apple-authentication",
    ["expo-build-properties", { android: { usesCleartextTraffic: IS_DEV_VARIANT } }],
    "@livekit/react-native-expo-plugin",
    // Android's splash theme always points at a logo drawable, so it gets a transparent one (plain white, like iOS).
    [
      "expo-splash-screen",
      {
        backgroundColor: "#ffffff",
        resizeMode: "contain",
        android: { image: "./assets/images/splash-android.png" },
      },
    ],
    // iOS 27 requires the UIScene life cycle; the SDK 57 template doesn't adopt it yet.
    "./plugins/with-scene-lifecycle",
  ],
  experiments: {
    typedRoutes: true,
  },
  // EAS project @itsnotlijie/storelah (cloud builds: app-development/iphone-install.md "Android").
  owner: "itsnotlijie",
  extra: {
    ...config.extra,
    eas: { projectId: "0bb5440c-4c3a-4a52-9ab7-dd64bdae44f8" },
  },
});
