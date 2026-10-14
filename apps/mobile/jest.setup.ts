// Native modules the foundation renders through. The hand-written mocks for the rest live in __mocks__/
// (03-ARCHITECTURE.md §3); jest picks them up automatically and each one's state is cleared after every test.
import "react-native-gesture-handler/jestSetup";

jest.mock("react-native-keyboard-controller", () => require("react-native-keyboard-controller/jest"));

const MOCKED_MODULES = [
  "expo-audio",
  "expo-sqlite",
  "expo-sqlite/kv-store",
  "expo-secure-store",
  "expo-haptics",
  "expo-apple-authentication",
  "@livekit/react-native",
  "@shopify/react-native-skia",
];

afterEach(() => {
  for (const name of MOCKED_MODULES) (require(name) as { __reset?: () => void }).__reset?.();
});
