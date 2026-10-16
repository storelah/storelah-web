// The capture detail route (app/capture/[id].tsx) sits outside the tab shell, so it repeats the session gate: any
// admitted account may look (a read-only one too), anything else goes back through the gate. Closed after a cold open
// on a deep link, it lands on Logs.
import { router, Stack } from "expo-router";
import { act, renderRouter, screen } from "expo-router/testing-library";
import { Text } from "react-native";

import CaptureDetailScreen from "../../app/capture/[id]";
import LogsLegendScreen from "../../app/capture/legend";
import type { SessionState } from "@/lib/auth/session";

let mockState: SessionState = "ready";
jest.mock("@/lib/auth/session", () => ({
  useSession: () => ({ state: mockState, error: undefined, me: undefined, refetch: () => {} }),
}));

// The sheet itself is detail.test.tsx's; here it only has to show and close.
jest.mock("@/features/logs/Detail", () => ({
  CaptureDetail: ({ captureId, onClose }: { captureId: string; onClose: () => void }) => {
    const { Text: RNText } = jest.requireActual<typeof import("react-native")>("react-native");
    return <RNText onPress={onClose}>{`detail ${captureId}`}</RNText>;
  },
}));

jest.mock("@/features/logs/Legend", () => ({
  LogsLegend: () => {
    const { Text: RNText } = jest.requireActual<typeof import("react-native")>("react-native");
    return <RNText>legend</RNText>;
  },
}));

const routes = {
  _layout: () => <Stack screenOptions={{ headerShown: false }} />,
  index: () => <Text>gate</Text>,
  logs: () => <Text>logs</Text>,
  "capture/[id]": CaptureDetailScreen,
  "capture/legend": LogsLegendScreen,
};

beforeEach(() => {
  mockState = "ready";
});

describe("capture detail route", () => {
  it.each<SessionState>(["ready", "readOnly"])("shows the entry to a %s session", (state) => {
    mockState = state;
    renderRouter(routes, { initialUrl: "/capture/cap-1" });
    expect(screen.getByText("detail cap-1")).toBeOnTheScreen();
  });

  it.each<SessionState>(["signedOut", "needsCode", "needsConsent"])(
    "sends a %s session back through the gate",
    (state) => {
      mockState = state;
      renderRouter(routes, { initialUrl: "/capture/cap-1" });
      expect(screen.getByText("gate")).toBeOnTheScreen();
    },
  );

  it("goes back to where it was opened from", async () => {
    const app = renderRouter(routes, { initialUrl: "/logs" });
    await act(() => router.push("/capture/cap-1"));
    await act(async () => screen.getByText("detail cap-1").props.onPress());
    expect(app.getPathname()).toBe("/logs");
  });

  it("lands on Logs when closed after a cold open", async () => {
    const app = renderRouter(routes, { initialUrl: "/capture/cap-1" });
    await act(async () => screen.getByText("detail cap-1").props.onPress());
    expect(app.getPathname()).toBe("/logs");
  });

  it("routes the legend to its own sheet, not to an entry called legend", () => {
    renderRouter(routes, { initialUrl: "/capture/legend" });
    expect(screen.getByText("legend")).toBeOnTheScreen();
    expect(screen.queryByText("detail legend")).toBeNull();
  });
});
