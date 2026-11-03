// The Notifications tab screen (app/(tabs)/notifications/index.tsx) on its black: the list runs under the floating bar,
// so its rows fade into the black as they come down to the bar (TabBarEdge), and the list pads its end past that fade.
import { FlashList } from "@shopify/flash-list";
import { render, screen } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import NotificationsScreen from "../../app/(tabs)/notifications/index";
import { DOCK_HEIGHT } from "@/features/shell/FloatingTabBar";
import { HOME } from "@/ui/tokens";

jest.mock("@/lib/auth/session", () => ({
  useSession: () => ({ state: "ready", error: undefined, me: undefined, refetch: jest.fn() }),
}));
jest.mock("expo-router", () => ({
  useRouter: () => ({ push: jest.fn() }),
  useFocusEffect: jest.fn(),
  useLocalSearchParams: () => ({}),
}));
jest.mock("@/lib/api/queries/captures", () => ({
  isNotice: () => false,
  serverNow: () => undefined,
  useFeed: () => ({ data: undefined, isPending: true, isError: false, refetch: jest.fn(), dataUpdatedAt: 0 }),
}));
jest.mock("@/features/logs/watch", () => ({ useWatchCaptures: jest.fn() }));

const METRICS = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, bottom: 34, left: 0, right: 0 } };

it("fades its rows into the black at the bar and pads the list's end past the fade", () => {
  render(
    <SafeAreaProvider initialMetrics={METRICS}>
      <NotificationsScreen />
    </SafeAreaProvider>,
  );
  const edge = screen.getByTestId("tab-bar-edge");
  const fade = StyleSheet.flatten(edge.props.style);
  expect(fade.experimental_backgroundImage).toBe(HOME.edge);
  // The dock up to its badge (69), its gap to the screen's edge over the home indicator (16), breathing room (8), and
  // the fade above it (24).
  expect(fade.height).toBe(DOCK_HEIGHT + 16 + 8 + 24);
  const list = screen.UNSAFE_getByType(FlashList);
  expect(StyleSheet.flatten(list.props.contentContainerStyle).paddingBottom).toBe(fade.height);
  expect(list.props.scrollIndicatorInsets).toEqual({ bottom: fade.height });
});
