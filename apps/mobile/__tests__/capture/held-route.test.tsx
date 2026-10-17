// The held route (app/held/[id].tsx) holds the dock's one-sheet slot for as long as it is up, whatever it shows. The
// dock takes the slot just before it pushes the route (useHeldAutoOpen), so however the route ends (closed, swiped
// away while the session loads, or sent back through the gate because the session cannot settle an entry) the slot
// must be freed, or no later held capture would open by itself.
import { router, Stack } from "expo-router";
import { act, renderRouter, screen } from "expo-router/testing-library";
import { Text } from "react-native";

import HeldScreen from "../../app/held/[id]";
import { heldHref, useHeldSheetStore } from "@/features/capture/held/auto-open";
import type { SessionState } from "@/lib/auth/session";

// The session is a tiny external store, so a test can move it like an answer from /api/me would.
let mockState: SessionState = "ready";
const mockListeners = new Set<() => void>();
jest.mock("@/lib/auth/session", () => {
  const { useSyncExternalStore } = jest.requireActual<typeof import("react")>("react");
  const subscribe = (listener: () => void) => {
    mockListeners.add(listener);
    return () => mockListeners.delete(listener);
  };
  return {
    useSession: () => ({
      state: useSyncExternalStore(subscribe, () => mockState),
      error: undefined,
      me: undefined,
      refetch: () => {},
    }),
  };
});
const answer = (state: SessionState) =>
  act(() => {
    mockState = state;
    for (const listener of mockListeners) listener();
  });

// The sheet itself is held.test.tsx's; here it only has to show.
jest.mock("@/features/capture/held/HeldSheet", () => ({
  HeldSheet: ({ captureId }: { captureId: string }) => {
    const { Text: RNText } = jest.requireActual<typeof import("react-native")>("react-native");
    return <RNText>{`held sheet ${captureId}`}</RNText>;
  },
}));

const routes = {
  _layout: () => <Stack screenOptions={{ headerShown: false }} />,
  index: () => <Text>gate</Text>,
  notifications: () => <Text>notifications</Text>,
  "held/[id]": HeldScreen,
};

/** What useHeldAutoOpen does for a held card: takes the slot, then pushes the route. */
const autoOpen = (captureId: string, key: string) =>
  act(() => {
    useHeldSheetStore.getState().setOpen(captureId);
    router.push(heldHref(captureId, key));
  });

const slot = () => useHeldSheetStore.getState().open;

beforeEach(() => {
  mockState = "ready";
  mockListeners.clear();
  useHeldSheetStore.setState({ offered: [], open: null });
});

describe("held route: the one-sheet slot", () => {
  it("is held while the sheet is up and freed when it closes", async () => {
    const app = renderRouter(routes, { initialUrl: "/notifications" });
    await autoOpen("cap-1", "k1");
    expect(app.getPathname()).toBe("/held/cap-1");
    expect(app.getSearchParams()).toEqual({ id: "cap-1", key: "k1" });
    expect(screen.getByText("held sheet cap-1")).toBeOnTheScreen();
    expect(slot()).toBe("cap-1");

    await act(() => router.back());
    expect(app.getPathname()).toBe("/notifications");
    expect(slot()).toBeNull();
  });

  it("is freed when a session that cannot settle the entry is sent back through the gate", async () => {
    mockState = "readOnly";
    const app = renderRouter(routes, { initialUrl: "/notifications" });
    await autoOpen("cap-1", "k1");
    expect(app.getPathname()).toBe("/");
    expect(screen.getByText("gate")).toBeOnTheScreen();
    expect(screen.queryByText("held sheet cap-1")).toBeNull();
    expect(slot()).toBeNull();
  });

  it("is freed when the sheet is swiped away while the session still loads", async () => {
    mockState = "loading";
    const app = renderRouter(routes, { initialUrl: "/notifications" });
    await autoOpen("cap-1", "k1");
    expect(screen.getByLabelText("Loading")).toBeOnTheScreen();
    expect(slot()).toBe("cap-1");

    await act(() => router.back());
    expect(app.getPathname()).toBe("/notifications");
    expect(slot()).toBeNull();
  });

  it("stays held when the session answers and the sheet shows", async () => {
    mockState = "loading";
    renderRouter(routes, { initialUrl: "/notifications" });
    await autoOpen("cap-1", "k1");
    await answer("ready");
    expect(screen.getByText("held sheet cap-1")).toBeOnTheScreen();
    expect(slot()).toBe("cap-1");
  });
});
