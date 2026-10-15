// Sign in with Apple is a paid Apple Developer Program capability: a free personal team can't sign a build whose
// entitlements ask for it. Expo applies expo-apple-authentication's config plugin automatically whenever the package
// is installed, and that plugin always writes the entitlement, so leaving it out of app.config.ts isn't enough. This
// plugin runs after it and drops the entitlement unless the build ships the button (ios.usesAppleSignIn, which
// app.config.ts sets from EXPO_PUBLIC_APPLE_SIGNIN).
const { withEntitlementsPlist } = require("expo/config-plugins");

const APPLE_SIGNIN_ENTITLEMENT = "com.apple.developer.applesignin";

module.exports = function withAppleSignInGate(config) {
  return withEntitlementsPlist(config, (cfg) => {
    if (!cfg.ios?.usesAppleSignIn) delete cfg.modResults[APPLE_SIGNIN_ENTITLEMENT];
    return cfg;
  });
};
