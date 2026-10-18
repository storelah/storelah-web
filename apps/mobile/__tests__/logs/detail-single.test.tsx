// One entry sheet at a time (src/features/shell/RootStack.tsx). A Notifications row pushes capture/[id] on every tap, so
// quick taps (the same row again, or another row while the first sheet is still opening) stacked one sheet per tap.
// The route is singular: a second push brings the open sheet forward on the new entry, and closing it goes straight
// back to Notifications. The real root stack and the real route run here.
import { router } from "expo-router";
import { act, renderRouter, screen } from "expo-router/testing-library";
import { useEffect } from "react";
import { Text } from "react-native";

import CaptureDetailScreen from "../../app/capture/[id]";

import { RootStack } from "@/features/shell/RootStack";

jest.mock("@/lib/auth/session", () => ({
  useSession: () => ({ state: "ready", error: undefined, me: undefined, refetch: () => {} }),
}));
// The sheet itself is detail.test.tsx's; here it only has to show which entry it is on, and close.
jest.mock("@/features/logs/Detail", () => ({
  CaptureDetail: ({ captureId, onClose }: { captureId: string; onClose: () => void }) => {
    const { Text: RNText } = jest.requireActual<typeof import("react-native")>("react-native");
    return <RNText onPress={onClose}>{`detail ${captureId}`}</RNText>;
  },
}));
// expo-router/testing-library swaps in Reanimated's bare mock, without the useReducedMotion the stack's motion reads.
// eslint-disable-next-line @typescript-eslint/no-require-imports
Object.assign(require("react-native-reanimated"), { useReducedMotion: () => false });

/** How many entry sheets are mounted, counted by the real route's mount and unmount. */
let mounted = 0;
function CountedDetail() {
  useEffect(() => {
    mounted += 1;
    return () => {
      mounted -= 1;
    };
  }, []);
  return <CaptureDetailScreen />;
}

const routes = {
  _layout: RootStack,
  index: () => <Text>gate</Text>,
  notifications: () => <Text>notifications</Text>,
  "capture/[id]": CountedDetail,
};

beforeEach(() => {
  mounted = 0;
});

describe("entry sheet", () => {
  it("opens once however often its row is tapped, and swaps to another row's entry in place", async () => {
    const app = renderRouter(routes, { initialUrl: "/notifications" });
    await act(() => router.push("/capture/cap-1"));
    await act(() => router.push("/capture/cap-1"));
    await act(() => router.push("/capture/cap-1"));
    expect(mounted).toBe(1);
    expect(screen.getByText("detail cap-1")).toBeOnTheScreen();

    await act(() => router.push("/capture/cap-2"));
    expect(mounted).toBe(1);
    expect(screen.getByText("detail cap-2")).toBeOnTheScreen();
    expect(screen.queryByText("detail cap-1")).toBeNull();

    // One close, and the list is back: no second sheet underneath.
    await act(async () => screen.getByText("detail cap-2").props.onPress());
    expect(app.getPathname()).toBe("/notifications");
    expect(mounted).toBe(0);
  });
});
