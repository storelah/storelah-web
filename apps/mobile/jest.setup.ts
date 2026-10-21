// Native modules the foundation renders through. The hand-written mocks for the rest live in __mocks__/
// (03-ARCHITECTURE.md §3); jest picks them up automatically and each one's state is cleared after every test.
import "react-native-gesture-handler/jestSetup";
import { configure } from "@testing-library/react-native";

// findBy* and waitFor wait up to 5 s instead of 1 s: a suite's first screen under the parallel gate run can take longer
// than 1 s to mount (cold module graph), which failed findByText on a page that renders correctly (testTimeout: 15 s).
configure({ asyncUtilTimeout: 5_000 });

jest.mock("react-native-keyboard-controller", () => require("react-native-keyboard-controller/jest"));
// The worklets runtime is native; both libraries ship JS-only stand-ins (animations jump to their end value).
jest.mock("react-native-worklets", () => require("react-native-worklets/src/mock"));
// The Reanimated mock leaves out useReducedMotion, useFrameCallback and LayoutAnimationConfig ("ADD ME IF NEEDED" in
// its source): motion is on in tests, a frame callback never ticks (there are no frames), and layout animation config
// just draws its children. Its scroll offset is a bare `{ value: 0 }`; here it is a shared value (`get()`), never scrolled.
jest.mock("react-native-reanimated", () => {
  const mock = require("react-native-reanimated/mock");
  const extra = {
    useScrollOffset: () => mock.useSharedValue(0),
    useReducedMotion: () => false,
    useFrameCallback: () => ({ setActive: () => {}, isActive: false, callbackId: -1 }),
    LayoutAnimationConfig: ({ children }: { children: unknown }) => children,
  };
  return { ...mock, ...extra, default: { ...mock.default, ...extra } };
});

const MOCKED_MODULES = [
  "expo-audio",
  "expo-sqlite",
  "expo-sqlite/kv-store",
  "expo-secure-store",
  "expo-haptics",
  "expo-apple-authentication",
  "@livekit/react-native",
  "livekit-client",
  "expo-speech",
  "@shopify/react-native-skia",
];

afterEach(() => {
  for (const name of MOCKED_MODULES) (require(name) as { __reset?: () => void }).__reset?.();
});
