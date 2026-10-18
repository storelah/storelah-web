// `expo lint` config: eslint-config-expo (flat) plus the house rules in app-development/04-DESIGN-SYSTEM.md.
// Formatting is Prettier's job (eslint-config-prettier last).
const { defineConfig } = require("eslint/config");
const expoConfig = require("eslint-config-expo/flat");
const eslintConfigPrettier = require("eslint-config-prettier/flat");

const RESTRICTED_IMPORTS = [
  {
    name: "react-native",
    importNames: ["TouchableOpacity", "TouchableHighlight", "TouchableWithoutFeedback"],
    message: "Use Pressable.",
  },
  { name: "react-native", importNames: ["Animated"], message: "Use react-native-reanimated." },
  {
    name: "react-native-reanimated",
    importNames: ["runOnJS"],
    message: "Use scheduleOnRN from react-native-worklets.",
  },
  { name: "@storelah/shared", message: "Import a subpath (@storelah/shared/<module>), not the barrel." },
];
// Haptics go through src/ui/haptics.ts: one per action, and muted for a voice session (MOTION.md "Haptics").
const HAPTICS_IMPORT = { name: "expo-haptics", message: "Use `haptic` from src/ui/haptics.ts." };

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ["dist/**", ".expo/**", "ios/**", "android/**", "node_modules/**", "expo-env.d.ts"],
  },
  {
    files: ["app/**/*.{ts,tsx}", "src/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [...RESTRICTED_IMPORTS, HAPTICS_IMPORT],
        },
      ],
      "no-restricted-syntax": [
        "error",
        {
          selector: "Literal[value=/^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/]",
          message: "Colours come from src/ui/tokens.ts.",
        },
        {
          selector: "MemberExpression[property.name='value']",
          message: "Reanimated 4: read and write shared values with .get() / .set().",
        },
        {
          selector: "MemberExpression[object.name='Easing'][property.name=/^(in|ease)$/]",
          message: "Never ease-in on UI: use EASE_OUT / EASE_IN_OUT from src/ui/motion.ts.",
        },
        {
          selector: "JSXAttribute[name.name='estimatedItemSize']",
          message: "FlashList v2 measures items itself; estimatedItemSize is gone.",
        },
      ],
    },
  },
  {
    // The one place expo-haptics is called from.
    files: ["src/ui/haptics.ts"],
    rules: { "no-restricted-imports": ["error", { paths: RESTRICTED_IMPORTS }] },
  },
  {
    // The token file is where hex values live.
    files: ["src/ui/tokens.ts"],
    rules: { "no-restricted-syntax": "off" },
  },
  eslintConfigPrettier,
]);
